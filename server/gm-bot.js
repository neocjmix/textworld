import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readBody } from './agent-http.js';
import { createGMConfigStore, validateGMConfig } from './gm-config.js';
import { occupiedCell } from '../shared/world.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const problem = (message, status = 400) => Object.assign(new Error(message), { status });

export function createGMBot({ token, createActor, removeActor, runner, world, publish, presence, peers, random = Math.random }) {
  const store = createGMConfigStore(world.db);
  let current = store.current(), actor, resumePosition, timer, active = false, mode = 'auto', closed = false;
  let last = '머무르는 중', failedAuth = 0, lockedUntil = 0, generation = 0, specialAt = 0, applying = false;
  let state = null, stateUntil = 0, direction = 0, eventDue = new Map(), cooldowns = new Map();
  const vectors = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const between = ([min, max]) => Math.floor(min + random() * (max - min + 1));
  const choice = list => list[Math.floor(random() * list.length)];
  const schedule = ms => { clearTimeout(timer); if (!closed) timer = setTimeout(tick, ms); };
  function resetRhythm() {
    state = null; stateUntil = 0;
    eventDue = new Map(current.config.events.map(event => [event.action, Date.now() + between(event.intervalMs)]));
  }
  resetRhythm();
  const turn = async actions => {
    const result = await runner.run(actor, { id: randomUUID(), actions });
    if (result.error) throw Object.assign(new Error(result.error.message), result.error);
    return result.status === 'completed';
  };
  const status = () => ({ online: !!actor && !actor.closed, mode, busy: active, activity: last,
    cursor: actor && { x: actor.peer.x, y: actor.peer.y }, world: { width: world.width, height: world.height },
    name: current.config.identity.name, identity: current.config.identity.id, revision: current.revision,
    actions: Object.entries(current.config.actions).map(([id, action]) => ({ id, label: action.label })) });
  function retireActor() {
    if (!actor) return;
    resumePosition = { x: actor.peer.x, y: actor.peer.y };
    removeActor(actor);
    actor = null;
  }
  function install(next) {
    current = next;
    resetRhythm();
    if (actor && !actor.closed) { actor.peer.name = current.config.identity.name; presence(actor); }
  }
  function available(action, config, now) {
    return now - (cooldowns.get(action) || 0) >= config.actions[action].cooldownMs;
  }
  function conditionMatches(condition) {
    if (condition === 'always') return true;
    if (condition === 'empty' || condition === 'text') {
      const occupied = occupiedCell(world.getCell(actor.peer.x, actor.peer.y));
      return condition === 'empty' ? !occupied : occupied;
    }
    return peers(actor).some(peer => peer.id !== actor.peer.id && Math.hypot(
      Math.min(Math.abs(peer.x - actor.peer.x), world.width - Math.abs(peer.x - actor.peer.x)),
      Math.min(Math.abs(peer.y - actor.peer.y), world.height - Math.abs(peer.y - actor.peer.y))) <= current.config.rhythm.nearbyCells);
  }
  async function special(kind, config, run) {
    if (Date.now() - specialAt < config.rhythm.specialCooldownMs) throw problem('특수 행동의 간격이 아직 지나지 않았습니다.', 429);
    specialAt = Date.now();
    if (kind === 'picture') {
      const peer = actor.peer;
      world.persistAuthor(peer.id);
      const result = world.applyWrite({ author: peer.id, id: randomUUID(), epoch: world.epoch, x: peer.x, y: peer.y,
        text: choice(config.pictures), lineStartX: peer.x });
      peer.x = result.cursor.x; peer.y = result.cursor.y;
      actor.writing.reset(peer); publish(result, actor);
      return;
    }
    const animation = config.animation;
    for (const frame of animation.frames) {
      if (run !== generation || closed) break;
      const peer = actor.peer, epoch = world.epoch;
      world.persistAuthor(peer.id);
      const body = world.applyWrite({ author: peer.id, id: randomUUID(), epoch, x: peer.x, y: peer.y,
        text: frame, lineStartX: peer.x });
      publish(body, actor);
      await wait(animation.frameMs);
      if (world.epoch === epoch) {
        const removed = world.conditionalDelete({ id: randomUUID(), epoch, candidates: body.cells });
        if (removed.cells.length) publish(removed, actor);
      }
      if (run !== generation || closed) break;
      const vacant = !occupiedCell(world.getCell(peer.x, peer.y));
      const actions = [...(vacant ? [{ type: 'type', text: animation.trail }] : []),
        { type: 'move', dx: animation.advance, dy: 0 }];
      if (!await turn(actions)) break;
    }
  }
  async function execute(id, config = current.config, { preview = false } = {}) {
    if (active) throw problem('행동 중입니다.', 409);
    const action = config.actions[id];
    if (!action) throw problem('행동을 찾을 수 없습니다.', 404);
    if (!preview && !available(id, config, Date.now())) return;
    active = true;
    const run = generation;
    cooldowns.set(id, Date.now());
    last = action.label;
    try {
      // Each invocation owns its immutable config snapshot. Apply switches only
      // after the current invocation finishes or is cancelled.
      let batch = [];
      const flush = async () => {
        if (!batch.length) return true;
        const actions = batch; batch = [];
        return await turn(actions);
      };
      for (const step of action.sequence) {
        if (run !== generation || closed) break;
        if (step.type === 'special') {
          if (!await flush()) break;
          await special(step.name, config, run);
        } else if (step.type === 'turn') {
          direction = (direction + choice([1, 1, 2, 3])) % 4;
        } else if (step.type === 'move') {
          const [x, y] = vectors[direction];
          batch.push({ type: 'move', dx: step.rotate ? step.dx * x - step.dy * y : step.dx,
            dy: step.rotate ? step.dx * y + step.dy * x : step.dy });
        } else if (step.type === 'wait') batch.push({ type: 'wait', ms: between(step.ms) });
        else if (step.type === 'choose') batch.push({ type: 'type', text: choice(config.phrases[step.list]) });
        else batch.push(step);
      }
      if (run === generation && !closed) await flush();
    } finally { active = false; }
  }
  function selectState(config) {
    const total = config.states.reduce((sum, item) => sum + item.weight, 0);
    let roll = random() * total;
    for (const item of config.states) {
      roll -= item.weight;
      if (roll < 0) return item;
    }
    return config.states.at(-1);
  }
  async function tick() {
    if (closed) return;
    let delay = between(current.config.rhythm.idlePollMs);
    try {
      if (!actor || actor.closed) {
        actor = createActor(current.config.identity.name, resumePosition);
        resumePosition = undefined;
      }
      if (mode === 'auto' && !active && !applying) {
        const config = current.config, now = Date.now();
        const event = config.events.find(item => now >= eventDue.get(item.action));
        if (event) {
          eventDue.set(event.action, now + between(event.intervalMs));
          if (available(event.action, config, now) && conditionMatches(event.condition)) await execute(event.action, config);
        } else {
          if (!state || now >= stateUntil) {
            state = selectState(config);
            stateUntil = now + between(state.durationMs);
          }
          const candidates = state.actions.filter(id => available(id, config, now));
          if (candidates.length) await execute(choice(candidates), config);
          delay = between(config.rhythm.stepPauseMs);
        }
      }
    } catch (error) {
      last = error.status === 429 ? '잠시 쉬는 중' : '다시 연결하는 중';
      if (error.code === 'SESSION_TURN_LIMIT') retireActor();
      console.error('GM activity:', error.message);
    }
    schedule(delay);
  }
  schedule(1500);

  function authenticate(header) {
    const actual = Buffer.from(header || ''), expected = Buffer.from('Bearer ' + token);
    if (token && actual.length === expected.length && timingSafeEqual(actual, expected)) {
      failedAuth = 0;
      return 0;
    }
    if (Date.now() < lockedUntil) return 429;
    if (++failedAuth >= 10) { failedAuth = 0; lockedUntil = Date.now() + 60_000; }
    return 404;
  }
  const inspect = () => ({ ...status(), config: current.config, versions: store.versions() });
  async function executeCommand(body) {
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['command', 'text', 'dx', 'dy', 'config', 'revision', 'version', 'action'].includes(key))) throw problem('잘못된 명령입니다.');
      const { command } = body;
      if (command === 'validate') { validateGMConfig(body.config); return { valid: true }; }
      if (command === 'apply' || command === 'rollback') {
        if (!Number.isSafeInteger(body.revision)) throw problem('기준 버전이 필요합니다.');
        if (applying) throw problem('다른 설정 적용이 진행 중입니다.', 409);
        if (command === 'apply') validateGMConfig(body.config);
        applying = true;
        try {
          while (active && !closed) await wait(25);
          if (closed) throw problem('서버가 종료 중입니다.', 503);
          const next = command === 'apply' ? store.save(body.config, body.revision) : store.rollback(body.version, body.revision);
          install(next);
          return inspect();
        } finally { applying = false; }
      }
      if (applying && command !== 'cancel') throw problem('설정을 적용하고 있습니다.', 409);
      if (command === 'auto' || command === 'manual') {
        if (mode !== command && active) { generation++; runner.cancel(actor); }
        mode = command;
        return status();
      }
      if (command === 'cancel') { generation++; if (actor) runner.cancel(actor); return status(); }
      if (!actor || actor.closed) throw problem('접속 중입니다.', 503);
      if (mode !== 'manual') throw problem('먼저 직접 조종 모드로 전환하세요.', 409);
      if (command === 'type' || command === 'move' || command === 'jump') {
        if (active) throw problem('행동 중입니다.', 409);
        let action;
        if (command === 'type' && typeof body.text === 'string' && body.text.length > 0 && body.text.length <= 100) action = { type: 'type', text: body.text };
        else if (command === 'move' && Number.isInteger(body.dx) && Number.isInteger(body.dy) && Math.abs(body.dx) <= 20 && Math.abs(body.dy) <= 20) action = { type: 'move', dx: body.dx, dy: body.dy };
        else if (command === 'jump') action = { type: 'jump' };
        else throw problem('입력 범위를 확인하세요.');
        active = true; last = '직접 조종 중';
        try { await turn([action]); } finally { active = false; }
      } else if (command === 'preview') {
        await execute(body.action, current.config, { preview: true });
      } else {
        const aliases = { wander: 'step', say: 'mutter', greet: 'encounter', art: 'drawing', echo: 'mark' };
        await execute(aliases[command] || command, current.config, { preview: true });
      }
      return status();
    } catch (error) {
      if (error.code === 'SESSION_TURN_LIMIT') { retireActor(); schedule(0); }
      throw error;
    }
  }

  return {
    state: status, inspect, authenticate, command: executeCommand,
    async handle(req, res, json) {
      const denied = authenticate(req.headers.authorization);
      if (denied) return json(res, denied, { error: denied === 429 ? '잠시 후 다시 시도하세요.' : 'Not found' });
      if (req.method === 'GET') return json(res, 200, req.url.includes('state=1') ? status() : inspect());
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const origin = req.headers.origin;
      if (origin && origin !== `https://${req.headers.host}` && origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected' });
      try {
        const body = await readBody(req);
        return json(res, 200, await executeCommand(body));
      } catch (error) {
        return json(res, error.status || 500, { error: error.message });
      }
    },
    async close() { closed = true; generation++; clearTimeout(timer); if (actor) { runner.cancel(actor); while (active) await wait(10); removeActor(actor); } },
  };
}
