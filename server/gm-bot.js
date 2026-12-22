import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readBody } from './agent-http.js';
import { createGMConfigStore, validateGMConfig } from './gm-config.js';
import { abortableDelay } from './agent-turns.js';
import { createSprite, createTrail, frameAt, chargeEffect } from './gm-sprite.js';
import { decoration, occupiedPatch } from './ambient-space.js';
import { Invitations, givesRoom } from './invitations.js';
import { occupiedCell, graphemes, writePlan, gpsToCell, wrap } from '../shared/world.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const problem = (message, status = 400) => Object.assign(new Error(message), { status });
// 대한민국(제주 포함) 위경도 상자. 세계 크기가 바뀌어도 매번 셀로 다시 계산한다.
export const KOREA = Object.freeze({ south: 33.0, north: 38.7, west: 124.5, east: 131.0 });
/** A GPS box as a cell rectangle of the current world. */
export function territoryCells(box, world) {
  const nw = gpsToCell(box.north, box.west, world), se = gpsToCell(box.south, box.east, world);
  return { x0: nw.x, x1: se.x, y0: nw.y, y1: se.y };
}
/** The GPS box is the home; its cells grow with the world. Activity grows with
 *  the box's linear size (not its area), so a larger home keeps a similar gap
 *  between stickers without turning the resident into a flood. Never slower
 *  than at the 1024×512 floor. */
export const PACE_REFERENCE = Object.freeze({ width: 1024, height: 512 });
export function territoryPace(box, world) {
  const size = r => (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  return Math.max(1, Math.sqrt(size(territoryCells(box, world)) / size(territoryCells(box, PACE_REFERENCE))));
}
const shortest = (delta, size) => ((delta % size) + size + size / 2) % size - size / 2;

export function createGMBot({ token, createActor, removeActor, runner, world, publish, presence, peers, random = Math.random, territory = null, visitors, onInvitation }) {
  const spacing = !!territory && process.env.TEXTWORLD_AMBIENT_SPACE !== 'off';
  const invitations = visitors && territory && process.env.TEXTWORLD_INVITATIONS !== 'off' ? new Invitations(world,random) : null;
  const store = createGMConfigStore(world.db);
  // Older releases kept the operator's mode in memory. Seed it once on upgrade.
  world.db.prepare("INSERT OR IGNORE INTO meta(key,value) VALUES ('gm_mode',?)")
    .run(process.env.TEXTWORLD_GM_INITIAL_MODE === 'manual' ? 'manual' : 'auto');
  let mode = world.db.prepare("SELECT value FROM meta WHERE key='gm_mode'").get().value;
  let current = store.current(), actor, resumePosition, timer, active = false, closed = false;
  let last = '머무르는 중', failedAuth = 0, lockedUntil = 0, generation = 0, applying = false;
  let sprite, organism, controller, observation = null, observing = false;
  let state = null, stateUntil = 0, direction = 0, eventDue = new Map(), cooldowns = new Map();
  const vectors = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const between = ([min, max]) => Math.floor(min + random() * (max - min + 1));
  const choice = list => list[Math.floor(random() * list.length)];
  const schedule = ms => { clearTimeout(timer); if (!closed) timer = setTimeout(tick, ms); };
  const interval = event => between(event.intervalMs) / (territory ? territoryPace(territory, world) : 1);
  function resetRhythm() {
    state = null; stateUntil = 0;
    eventDue = new Map(current.config.events.map(event => [event.action, Date.now() + interval(event)]));
  }
  resetRhythm();
  const area = () => territory && territoryCells(territory, world);
  const within = (point, r) => wrap(point.x - r.x0, world.width) <= wrap(r.x1 - r.x0, world.width)
    && point.y >= r.y0 && point.y <= r.y1;
  const homePoint = r => ({ x: wrap(r.x0 + between([0, wrap(r.x1 - r.x0, world.width)]), world.width), y: between([r.y0, r.y1]) });
  // A stray step is walked back. A far displacement (a world resize moves the
  // GPS box but not the resident) uses the same absolute relocation as the
  // browser GPS button, which charges a whole movement burst.
  async function returnHome() {
    const r = area();
    if (!r || within(actor.peer, r)) return false;
    const target = homePoint(r);
    const dx = shortest(target.x - actor.peer.x, world.width), dy = shortest(target.y - actor.peer.y, world.height);
    const span = Math.max(wrap(r.x1 - r.x0, world.width), r.y1 - r.y0) + 1;
    if (Math.hypot(dx, dy) > 2 * span && actor.policy) {
      last = 'GPS 위치로 이동';
      actor.policy.acceptMove({ ...target, epoch: world.epoch });
      presence(actor);
      return true;
    }
    last = '동네로 돌아가는 중';
    await turn([{ type: 'move', dx, dy }]);
    return true;
  }
  const turn = async actions => {
    const result = await runner.run(actor, { id: randomUUID(), actions });
    if (result.error) throw Object.assign(new Error(result.error.message), result.error);
    return result.status === 'completed';
  };
  const status = () => ({ online: !!actor && !actor.closed, mode, busy: active, activity: last,
    cursor: actor && { x: actor.peer.x, y: actor.peer.y }, world: { width: world.width, height: world.height },
    territory: territory && { ...territory, cells: area(), pace: territoryPace(territory, world), inside: !!actor && within(actor.peer, area()) },
    name: current.config.identity.name, identity: current.config.identity.id, revision: current.revision,
    creature:organism && {...organism}, observation: observation && {...observation}, creatures:Object.keys(current.config.creatures),
    events:current.config.events.map(e=>({action:e.action,condition:e.condition,matches:!!actor && conditionMatches(e.condition),dueAt:eventDue.get(e.action)})),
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
  async function picture(config, signal) {
    const chars = graphemes(choice(config.pictures)),
      deadline = performance.now() + 25000;
    let origin = actor.peer.x,
      epoch = world.epoch;
    for (let i = 0; i < chars.length; i += 24) {
      const text = chars.slice(i, i + 24).join('');
      while (!signal.aborted) {
        if (performance.now() >= deadline) throw problem('월드 예산 부족으로 그림을 중단했습니다.', 429);
        if (epoch !== world.epoch) {
          epoch = world.epoch;
          origin = actor.peer.x;
        }
        const peer = actor.peer,
          args = {
            author: peer.id,
            id: randomUUID(),
            epoch: world.epoch,
            x: peer.x,
            y: peer.y,
            text,
            lineStartX: origin
          };
        const plan = writePlan(text, peer.x, peer.y, world, { lineStartX: origin });
        try {
          chargeEffect(actor, Math.max(1, plan.cells.length), plan.cells);
        } catch (error) {
          if (error.status !== 429) throw error;
          await abortableDelay(Math.max(100, error.retryAfterMs || 250), signal);
          continue;
        }
        world.persistAuthor(peer.id);
        const result = world.applyWrite(args);
        Object.assign(peer, result.cursor);
        actor.writing.reset(peer);
        publish(result, actor);
        break;
      }
    }
  }
  async function creature(id, design, signal, limit = Infinity) {
    const start = performance.now(),
      life = Math.min(limit, design.lifeMs);
    const trail = createTrail(design.trail, random);
    let pathIndex = 0,
      visible = false,
      nextMove = design.moveMs,
      heading = 'east',
      nextFrame = 0;
    sprite = createSprite(world, actor, publish, design);
    organism = { id, endsAt: Date.now() + life, visibleCells: 0 };
    try {
      while (!signal.aborted) {
        const t = performance.now() - start;
        if (t >= life) break;
        let mark;
        if (t >= nextMove) {
          const [dx, dy] = design.path[pathIndex % design.path.length];
          pathIndex++;
          const epoch = world.epoch;
          if (dx || dy) {
            if (!(await turn([{ type: 'move', dx, dy }])) || signal.aborted) break;
            heading = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : dy > 0 ? 'south' : 'north';
            const text = trail?.onMove();
            if (text != null && epoch === world.epoch) mark = sprite.trailBehind(actor.peer, dx, dy, text);
          }
          nextMove = t + design.moveMs;
        }
        try {
          const result = sprite.paint(frameAt(design, t, heading), actor.peer, design.spaces, mark);
          if (result.trailPlaced) trail.placed();
          organism.visibleCells = result.visibleCells;
          visible ||= organism.visibleCells > 0;
        } catch (error) {
          if (error.status !== 429) throw error;
          // Keep the visible body until an affordable frame; never replay a backlog.
          await abortableDelay(Math.min(life - t, Math.max(100, error.retryAfterMs || 250)), signal);
          continue;
        }
        nextFrame = (1 + Math.floor(t / design.frameMs)) * design.frameMs;
        await abortableDelay(Math.max(1, start + Math.min(nextFrame, nextMove, life) - performance.now()), signal);
      }
      if (!visible && !signal.aborted) throw problem('표시할 본체 문자가 없거나 입력 예산이 부족했습니다.', 429);
    } finally {
      try {
        if (signal.aborted || design.ending === 'erase' || life < design.lifeMs) sprite.paint(null, actor.peer);
      } finally {
        sprite = null;
        organism = null;
      }
    }
  }
  async function execute(id, config = current.config, { sample = false, design } = {}) {
    if (active) throw problem('행동 중입니다.', 409);
    const action = design
      ? { label: config.creatures[design]?.label, sequence: [{ type: 'special', name: 'creature', design }] }
      : Object.hasOwn(config.actions, id) && config.actions[id];
    if (!action) throw problem('행동을 찾을 수 없습니다.', 404);
    if (!action.label) throw problem('생명체 도안을 찾을 수 없습니다.', 404);
    active = true;
    const run = generation;
    controller = new AbortController();
    const signal = controller.signal;
    if (id && !sample) cooldowns.set(id, Date.now());
    last = action.label;
    try {
      // Each invocation owns its immutable config snapshot. Apply switches only
      // after the current invocation finishes or is cancelled.
      let batch = [];
      const flush = async () => {
        if (!batch.length) return true;
        const actions = batch;
        batch = [];
        return await turn(actions);
      };
      for (const step of action.sequence) {
        if (run !== generation || closed) break;
        if (step.type === 'special') {
          if (!(await flush())) break;
          if (step.name === 'picture') await picture(config, signal);
          else await creature(step.design, config.creatures[step.design], signal, sample ? 3200 : Infinity);
        } else if (step.type === 'turn') {
          direction = (direction + choice([1, 1, 2, 3])) % 4;
        } else if (step.type === 'move') {
          const [x, y] = vectors[direction];
          batch.push({
            type: 'move',
            dx: step.rotate ? step.dx * x - step.dy * y : step.dx,
            dy: step.rotate ? step.dx * y + step.dy * x : step.dy
          });
        } else if (step.type === 'wait')
          batch.push({ type: 'wait', ms: sample ? Math.min(250, between(step.ms)) : between(step.ms) });
        else if (step.type === 'choose') batch.push({ type: 'type', text: choice(config.phrases[step.list]) });
        else batch.push(step);
      }
      if (run === generation && !closed) await flush();
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      active = false;
      controller = null;
    }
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
        const r = area();
        actor = createActor(current.config.identity.name, resumePosition ?? (r ? homePoint(r) : undefined));
        resumePosition = undefined;
      }
      if (mode === 'auto' && !active && !applying && !observing && !(await returnHome())) {
        const config = current.config, now = Date.now();
        const readers = (invitations || spacing) && visitors ? visitors() : [];
        const offer = invitations?.choose(readers,area());
        if (offer && invitations.leave(actor,offer,publish,presence)) {
          last = '한 줄을 남기고 기다리는 중';
          onInvitation?.();
          schedule(3200);
          return;
        }
        let crowded;
        const clear = id => {
          const action=config.actions[id];
          if (givesRoom(action,actor.peer,readers)) return false;
          if (!spacing || !decoration(action)) return true;
          return !(crowded ??= occupiedPatch(world,actor.peer));
        };
        const event = config.events.filter(item => now >= eventDue.get(item.action) && conditionMatches(item.condition))
          .sort((a,b)=>eventDue.get(a.action)-eventDue.get(b.action))[0];
        if (event) {
          eventDue.set(event.action, now + interval(event));
          if (clear(event.action)) await execute(event.action, config);
          else last = crowded ? '여백을 남기는 중' : '가까운 사람에게 자리를 내주는 중';
        } else {
          if (!state || now >= stateUntil) {
            state = selectState(config);
            stateUntil = now + between(state.durationMs);
          }
          const candidates = state.actions.filter(id => available(id, config, now) && clear(id));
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

  function interrupt() {
    generation++;
    controller?.abort(new Error('중단'));
    if (actor) runner.cancel(actor);
  }
  function startObservation(body) {
    if (observing || applying || closed) throw problem('진행 중인 행동을 먼저 중단하세요.', 409);
    if (!actor || actor.closed) throw problem('접속 중입니다.', 503);
    const ids = body.action ? [body.action] : Object.keys(current.config.actions);
    if (!ids.length || ids.some((id) => !Object.hasOwn(current.config.actions, id)))
      throw problem('등록된 행동이 필요합니다.');
    const count = body.action ? (body.count ?? 1) : 1,
      gap = body.gapMs ?? 700;
    if (!Number.isInteger(count) || count < 1 || count > 60 || !Number.isInteger(gap) || gap < 250 || gap > 5000)
      throw problem('반복은 1~60회, 간격은 250~5000ms입니다.');
    const playlist = Array.from({ length: count }, () => ids).flat(),
      total = playlist.length;
    const slot = Math.floor((175000 - (total - 1) * gap) / total);
    if (slot < 1200) throw problem('3분 안에 관찰할 수 있도록 간격이나 반복 수를 줄이세요.');
    const session = (observation = {
      state: 'running',
      total,
      completed: 0,
      sampled: 0,
      current: null,
      startedAt: Date.now(),
      error: null
    });
    const end = performance.now() + 180000;
    observing = true;
    if (active) interrupt();
    const play = async () => {
      try {
        while (active && session.state === 'running' && !closed) await wait(20);
        for (const id of playlist) {
          if (session.state !== 'running' || closed) break;
          session.current = id;
          const budget = Math.min(slot, end - performance.now());
          if (budget <= 0) throw problem('관찰 시간 만료');
          let clipped = false;
          const timer = setTimeout(() => {
            clipped = true;
            interrupt();
          }, budget);
          try {
            await execute(id, current.config, { sample: true });
          } finally {
            clearTimeout(timer);
          }
          if (session.state !== 'running') break;
          session.completed++;
          if (clipped) session.sampled++;
          if (session.completed < total) {
            const until = performance.now() + gap;
            while (session.state === 'running' && performance.now() < until)
              await wait(Math.min(100, until - performance.now()));
          }
        }
        if (session.state === 'running') session.state = 'finished';
      } catch (error) {
        session.state = 'blocked';
        session.error = error.message;
      } finally {
        session.current = null;
        observing = false;
      }
    };
    void play();
    return status();
  }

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
        || Object.keys(body).some(key => !['command', 'text', 'dx', 'dy', 'config', 'revision', 'version', 'action','design','count','gapMs'].includes(key))) throw problem('잘못된 명령입니다.');
      const { command } = body;
      if (command === 'validate') { validateGMConfig(body.config); return { valid: true }; }
      if (command === 'apply' || command === 'rollback') {
        if (!Number.isSafeInteger(body.revision)) throw problem('기준 버전이 필요합니다.');
        if (observing) throw problem('관찰을 중단한 뒤 설정을 적용하세요.',409);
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
      if (command === 'observe') {
        if (body.action !== undefined && typeof body.action!=='string' || body.count!==undefined && !body.action) throw problem('반복할 행동을 지정하세요.');
        return startObservation(body);
      }
      if (command === 'auto' || command === 'manual') {
        if (mode !== command) world.db.prepare("UPDATE meta SET value=? WHERE key='gm_mode'").run(command);
        if(observing) observation.state='cancelled';
        if ((mode !== command || observing) && active) interrupt();
        mode = command;
        return status();
      }
      if (command === 'cancel') { if(observing) observation.state='cancelled'; interrupt(); return status(); }
      if (observing) throw problem('관찰이 진행 중입니다.',409);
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
        if (!!body.design === !!body.action) throw problem('행동 또는 생명체 하나를 선택하세요.');
        if (body.design && !Object.hasOwn(current.config.creatures,body.design)) throw problem('없는 생명체 도안입니다.',404);
        if(body.design) {
          if(active)throw problem('행동 중입니다.',409);
          void execute(undefined,current.config,{design:body.design}).catch(error=>{last=error.message;});
        } else await execute(body.action,current.config);
      } else {
        const aliases = { wander: 'step', say: 'mutter', greet: 'encounter', art: 'drawing', echo: 'mark' };
        await execute(aliases[command] || command, current.config);
      }
      return status();
    } catch (error) {
      if (error.code === 'SESSION_TURN_LIMIT') { retireActor(); schedule(0); }
      throw error;
    }
  }

  return {
    remap: resize => { sprite?.remap(resize); invitations?.remap(resize); }, state: status, inspect, authenticate, command: executeCommand,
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
    async close() { closed = true; if(observing) observation.state='cancelled'; interrupt(); clearTimeout(timer); if (actor) { runner.cancel(actor); while (active) await wait(10); removeActor(actor); } },
  };
}
