import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { createGMBot, KOREA, territoryCells } from '../server/gm-bot.js';
import { wrap } from '../shared/world.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const inside = (p, r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

test('Korea box maps to a small rectangle of the 1024x512 world', () => {
  const r = territoryCells(KOREA, { width: 1024, height: 512 });
  assert.deepEqual(r, { x0: 866, x1: 884, y0: 95, y1: 116 });
});

test('GM starts inside its territory and walks back when it strays', async () => {
  const world = new World({ storagePath: ':memory:' });
  const r = territoryCells(KOREA, world);
  const created = [], moves = [];
  let actor;
  const runner = {
    async run(who, { actions }) {
      for (const action of actions) if (action.type === 'move') {
        who.peer.x = wrap(who.peer.x + action.dx, world.width);
        who.peer.y = wrap(who.peer.y + action.dy, world.height);
        moves.push({ ...who.peer });
      }
      return { status: 'completed' };
    },
    cancel() {},
  };
  const bot = createGMBot({ token: 'test', world, runner, publish() {}, presence() {}, peers: () => [], territory: KOREA,
    createActor(name, position) {
      created.push(position);
      actor = { peer: { id: 'gm', name, ...position }, closed: false };
      return actor;
    },
    removeActor(a) { a.closed = true; },
  });
  try {
    for (let i = 0; i < 40 && !actor; i++) await wait(100);
    assert.ok(inside(created[0], r), `spawn ${JSON.stringify(created[0])}`);
    actor.peer.x = 10; actor.peer.y = 400;
    for (let i = 0; i < 80 && !inside(actor.peer, r); i++) await wait(100);
    assert.ok(inside(actor.peer, r), `after return ${JSON.stringify(actor.peer)}`);
    assert.ok(moves.length >= 1);
    assert.equal(bot.state().territory.inside, true);
  } finally { await bot.close(); world.close(); }
});
