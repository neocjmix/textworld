import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readBody } from './agent-http.js';

const sayings = ['여기에는 바람이 지나갔어요.', '작은 점 하나가 길을 잃었대요.', '오늘도 글자들이 천천히 자라요.', '쉿, 이건 구름의 비밀이에요.', '반짝이는 생각을 주웠어요.'];
const greetings = ['안녕! 여기서 만났네요 ✨', '반가워요. 잠깐 쉬어 갈래요?', '안녕하세요, 작은 여행자님.'];
const marks = ['✦', '·  ·  ✧', '♡', '( •ᴗ• )', '☾'];
const art = ['  /\_/\\\n ( o.o )\n  > ^ <', '  .  *  .\n *  /\\  *\n   /__\\\n  (____)'];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A single in-process participant. Only the fixed special-effect registry can
// reach privileged drawing. The public participant API never receives it.
export function createGMBot({ token, createActor, removeActor, runner, world, publish, peers, random = Math.random }) {
  let actor, timer, active = false, mode = 'auto', closed = false, last = '쉬는 중', lastGreeting = 0, specialAt = 0;
  let failedAuth = 0, lockedUntil = 0;
  let generation = 0;
  const greeted = new Map();
  const schedule = ms => { clearTimeout(timer); if (!closed) timer = setTimeout(tick, ms); };
  const choice = list => list[Math.floor(random() * list.length)];
  const turn = async actions => {
    const result = await runner.run(actor, { id: randomUUID(), actions });
    if (result.error) throw Object.assign(new Error(result.error.message), result.error);
    return result;
  };
  const state = () => ({ online: !!actor && !actor.closed, mode, busy: active, activity: last,
    cursor: actor && { x: actor.peer.x, y: actor.peer.y }, world: { width: world.width, height: world.height }, name: '달콩' });
  async function special(kind) {
    if (Date.now() - specialAt < 30_000) throw Object.assign(new Error('특수 행동은 30초 간격으로 실행합니다.'), { status: 429 });
    specialAt = Date.now();
    if (kind === 'art') {
      const text = choice(art), peer = actor.peer;
      world.persistAuthor(peer.id);
      const result = world.applyWrite({ author: peer.id, id: randomUUID(), epoch: world.epoch, x: peer.x, y: peer.y, text, lineStartX: peer.x });
      peer.x = result.cursor.x; peer.y = result.cursor.y;
      actor.writing.reset(peer); publish(result, actor);
    } else if (kind === 'creature') {
      const run = generation;
      for (let frame = 0; frame < 4 && run === generation && !closed; frame++) {
        const peer = actor.peer, epoch = world.epoch;
        world.persistAuthor(peer.id);
        const body = world.applyWrite({ author: peer.id, id: randomUUID(), epoch, x: peer.x, y: peer.y,
          text: frame % 2 ? '(o.o)' : '(o˙o)', lineStartX: peer.x });
        publish(body, actor);
        await wait(500);
        if (world.epoch === epoch) {
          const removed = world.conditionalDelete({ id: randomUUID(), epoch, candidates: body.cells });
          if (removed.cells.length) publish(removed, actor);
        }
        if (run !== generation || closed) break;
        const vacant = !world.getCell(actor.peer.x, actor.peer.y)?.text;
        await turn([...(vacant ? [{ type: 'type', text: '✧' }] : []),
          { type: 'move', dx: vacant ? 5 : 6, dy: frame === 1 ? 1 : 0 }]);
      }
    }
  }
  async function execute(command) {
    if (active) throw Object.assign(new Error('달콩이 행동 중입니다.'), { status: 409 });
    active = true;
    try {
      if (command === 'art' || command === 'creature') { last = command === 'art' ? '그림을 그리는 중' : '별꼬리를 남기는 중'; await special(command); }
      else if (command === 'wander') { last = '산책 중'; await turn([{ type: 'move', dx: Math.floor(random() * 13) - 6, dy: Math.floor(random() * 7) - 3 }]); }
      else if (command === 'say') { last = '혼잣말 중'; await turn([{ type: 'type', text: choice(sayings) }]); }
      else if (command === 'mark') { last = '작은 흔적을 남기는 중'; await turn([{ type: 'type', text: choice(marks) }]); }
      else if (command === 'greet') { last = '인사 중'; await turn([{ type: 'type', text: choice(greetings) }]); }
      else throw Object.assign(new Error('알 수 없는 행동입니다.'), { status: 400 });
    } finally { active = false; }
  }
  async function tick() {
    if (closed) return;
    try {
      if (!actor || actor.closed) actor = createActor();
      if (mode === 'auto' && !active) {
        const now = Date.now();
        const near = peers(actor).find(p => p.id !== actor.peer.id && Math.hypot(
          Math.min(Math.abs(p.x-actor.peer.x), world.width-Math.abs(p.x-actor.peer.x)),
          Math.min(Math.abs(p.y-actor.peer.y), world.height-Math.abs(p.y-actor.peer.y))) <= 8 && now - (greeted.get(p.id) || 0) > 180_000);
        if (near && now - lastGreeting > 60_000) {
          greeted.set(near.id, now); lastGreeting = now;
          if (greeted.size > 300) greeted.delete(greeted.keys().next().value);
          await execute('greet');
        } else {
          const roll = random();
          const canPerformSpecial = now - specialAt > 600_000;
          await execute(canPerformSpecial && roll < .025 ? 'art' : canPerformSpecial && roll < .05 ? 'creature'
            : roll < .55 ? 'wander' : roll < .8 ? 'say' : 'mark');
        }
      }
    } catch (error) {
      last = error.status === 429 ? '잠시 쉬는 중' : '다시 연결하는 중';
      if (error.code === 'SESSION_TURN_LIMIT' && actor) { removeActor(actor); actor = null; }
    }
    schedule(25_000 + random() * 35_000);
  }
  schedule(1500);
  return {
    state,
    async handle(req, res, json) {
      const actual = Buffer.from(req.headers.authorization || ''), expected = Buffer.from('Bearer ' + token);
      if (!token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        if (Date.now() < lockedUntil) return json(res, 429, { error: '잠시 후 다시 시도하세요.' });
        if (++failedAuth >= 10) { failedAuth = 0; lockedUntil = Date.now() + 60_000; }
        return json(res, 404, { error: 'Not found' });
      }
      failedAuth = 0;
      if (req.method === 'GET') return json(res, 200, state());
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      const origin = req.headers.origin;
      if (origin && origin !== `https://${req.headers.host}` && origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Origin rejected' });
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['command','text','dx','dy'].includes(k))) return json(res, 400, { error: 'Bad command' });
      const { command } = body;
      if (command === 'auto' || command === 'manual') { mode = command; return json(res, 200, state()); }
      if (command === 'cancel') { generation++; if (actor) runner.cancel(actor); return json(res, 200, state()); }
      if (!actor || actor.closed) return json(res, 503, { error: '달콩이 접속 중입니다.' });
      if (mode !== 'manual') return json(res, 409, { error: '먼저 직접 조종 모드로 전환하세요.' });
      try {
        if (command === 'type' || command === 'move') {
          if (active) return json(res, 409, { error: '달콩이 행동 중입니다.' });
          let action;
          if (command === 'type' && typeof body.text === 'string' && body.text.length > 0 && body.text.length <= 100) action = { type: 'type', text: body.text };
          else if (command === 'move' && Number.isInteger(body.dx) && Number.isInteger(body.dy) && Math.abs(body.dx) <= 20 && Math.abs(body.dy) <= 20) action = { type: 'move', dx: body.dx, dy: body.dy };
          else return json(res, 400, { error: '입력 범위를 확인하세요.' });
          active = true; last = '직접 조종 중';
          try { await turn([action]); } finally { active = false; }
        } else await execute(command);
        return json(res, 200, state());
      } catch (error) { return json(res, error.status || 500, { error: error.message }); }
    },
    async close() { closed = true; generation++; clearTimeout(timer); if (actor) { runner.cancel(actor); while (active) await wait(10); removeActor(actor); } },
  };
}
