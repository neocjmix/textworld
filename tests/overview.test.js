import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { summarizeWorld, createOverview, OVERVIEW } from '../server/overview.js';
import { createTextworld } from '../server/index.js';

const bytes = value => Buffer.from(value, 'base64');

test('overview summary has a fixed size and carries no text', t => {
  const world = new World({ width: 256, height: 128, now: () => 1000 }); t.after(() => world.close());
  world.applyWrite({ author: 'a', id: 'w1', epoch: 1, x: 0, y: 0, text: 'secret words' });
  const summary = summarizeWorld(world, [{ x: 1, y: 1, color: 3 }, { x: 0, y: 0, color: 3 }, { x: 255, y: 127, color: 5 }], 2000);
  assert.equal(summary.cols, OVERVIEW.cols); assert.equal(summary.rows, OVERVIEW.rows);
  assert.equal(bytes(summary.ink).length, OVERVIEW.cols * OVERVIEW.rows);
  assert.ok(!JSON.stringify(summary).includes('secret'));
  const ink = bytes(summary.ink), fresh = bytes(summary.fresh);
  assert.ok(ink[0] > 0 && ink[1] > 0 && ink[2] > 0, 'the sentence spans the first bins');
  assert.equal(ink[OVERVIEW.cols], 0);
  assert.equal(fresh[0], 255);
  assert.deepEqual(summary.cursors, [[0, 0, 2, 3], [OVERVIEW.cols - 1, OVERVIEW.rows - 1, 1, 5]]);
  // A world sixteen times larger still yields the same number of bins.
  const large = new World({ width: 1024, height: 512 }); t.after(() => large.close());
  assert.equal(bytes(summarizeWorld(large, []).ink).length, OVERVIEW.cols * OVERVIEW.rows);
});

test('old writing is ink but not fresh; the body is cached briefly', t => {
  let now = 0;
  const world = new World({ width: 128, height: 64, now: () => now }); t.after(() => world.close());
  world.applyWrite({ author: 'a', id: 'w1', epoch: 1, x: 10, y: 10, text: 'x' });
  now = OVERVIEW.freshMs + 1;
  const overview = createOverview({ world, peers: () => [], now: () => now });
  const first = JSON.parse(overview.body());
  const k = 10 * OVERVIEW.cols + 10;
  assert.ok(bytes(first.ink)[k] > 0); assert.equal(bytes(first.fresh)[k], 0);
  world.applyWrite({ author: 'a', id: 'w2', epoch: 1, x: 20, y: 20, text: 'y' });
  assert.equal(overview.body(), JSON.stringify(first));
  now += OVERVIEW.ttlMs;
  assert.ok(bytes(JSON.parse(overview.body()).ink)[20 * OVERVIEW.cols + 20] > 0);
});

test('GET /api/overview serves the summary', async t => {
  const app = createTextworld({ storagePath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const response = await fetch(`http://127.0.0.1:${port}/api/overview`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.version, 1);
  assert.equal(bytes(body.ink).length, body.cols * body.rows);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/overview`, { method: 'POST' })).status, 405);
});

test('each inked bin reports its top writing colours with ink shares', t => {
  const world = new World({ width: 128, height: 64 }); t.after(() => world.close());
  world.registerAuthor('red', 1); world.registerAuthor('blue', 7);
  world.applyWrite({ author: 'red', id: 'r', epoch: 1, x: 0, y: 0, text: 'r' });
  world.applyWrite({ author: 'blue', id: 'b', epoch: 1, x: 2, y: 2, text: 'bbb' });
  const summary = summarizeWorld(world, []);
  // 128 × 64 world: one cell per bin column, so the bins are separate.
  assert.deepEqual(summary.colors.find(([k]) => k === 0), [0, 1, 255]);
  assert.deepEqual(summary.colors.find(([k]) => k === 2 * OVERVIEW.cols + 2), [2 * OVERVIEW.cols + 2, 7, 255]);
  const mixed = new World({ width: 256, height: 128 }); t.after(() => mixed.close());
  mixed.registerAuthor('red', 1); mixed.registerAuthor('blue', 7);
  mixed.applyWrite({ author: 'blue', id: 'b', epoch: 1, x: 0, y: 0, text: 'bb' });
  mixed.applyWrite({ author: 'red', id: 'r', epoch: 1, x: 0, y: 1, text: 'r' });
  assert.deepEqual(summarizeWorld(mixed, []).colors[0], [0, 7, 170, 1, 85]);
});
