import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { createGMBot } from '../server/gm-bot.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
test('GM renews its bounded action session at its current location', async () => {
  const world = new World({ storagePath: ':memory:' });
  const positions = [], actors = [];
  let calls = 0;
  const runner = {
    async run() {
      if (++calls === 1) throw Object.assign(new Error('session exhausted'), { code: 'SESSION_TURN_LIMIT' });
      return { status: 'completed' };
    },
    cancel() {},
  };
  const bot = createGMBot({ token: 'test', world, runner, publish() {}, presence() {}, peers: () => [], random: () => 0,
    createActor(name, position) {
      positions.push(position);
      const actor = { peer: { id: String(positions.length), name, ...(position || { x: 19, y: 7 }) }, closed: false };
      actors.push(actor);
      return actor;
    },
    removeActor(actor) { actor.closed = true; },
  });
  try {
    for (let i = 0; i < 40 && positions.length < 2; i++) await wait(100);
    assert.equal(positions.length, 2);
    assert.deepEqual(positions[1], { x: 19, y: 7 });
    assert.equal(bot.state().name, 'bot-0001');
    assert.deepEqual(bot.state().cursor, { x: 19, y: 7 });
  } finally { await bot.close(); world.close(); }
});
