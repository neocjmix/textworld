import { agentTestToken, testAuthorization } from './test-agent-key.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { summarizePresence, NEIGHBOURHOOD } from '../server/overview.js';
import { createTextworld } from '../server/index.js';
import { connect } from './ws-client.js';

test('presence counts people, the busiest neighbourhood and glyphs, not places', t => {
  const world = new World({ width: 1024, height: 512 }); t.after(() => world.close());
  world.applyWrite({ author: 'a', id: 'w', epoch: 1, x: 0, y: 0, text: '나무 ab' });
  const near = [{ x: 1, y: 1 }, { x: NEIGHBOURHOOD.cols - 1, y: 2 }, { x: 500, y: 300 }];
  const summary = summarizePresence(world, near);
  assert.deepEqual(summary, { people: 3, crowd: 2, glyphs: 5 }, 'wide glyphs count once; the space counts');
  assert.deepEqual(Object.keys(summary).sort(), ['crowd', 'glyphs', 'people']);
});

test('/api/presence counts browsers on the map and leaves agents out', async t => {
  const app = createTextworld({ agentTestToken, storagePath: ':memory:' });
  t.after(() => app.close());
  const { port } = await app.listen(0, '127.0.0.1');
  const url = 'http://127.0.0.1:' + port;
  const read = async () => (await fetch(url + '/api/presence')).json();
  assert.equal((await read()).people, 0);
  const clients = [connect('ws://127.0.0.1:' + port + '/ws'), connect('ws://127.0.0.1:' + port + '/ws')];
  await Promise.all(clients.map(client => client.next(m => m.type === 'snapshot')));
  const agent = await fetch(url + '/api/agents/v2/sessions', {
    method: 'POST', headers: { ...testAuthorization, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(agent.status, 201);
  await new Promise(resolve => setTimeout(resolve, 2100));   // past the summary cache
  assert.equal((await read()).people, 2);
  assert.equal((await fetch(url + '/api/presence', { method: 'POST' })).status, 405);
  for (const client of clients) client.close?.();
});

test('the desktop notice shows company only from three people up', async () => {
  const { presenceLines } = await import('../public/desktop-gate.js');
  assert.equal(presenceLines({ people: 2, crowd: 2, glyphs: 50 }), null);
  assert.equal(presenceLines(), null);
  assert.deepEqual(presenceLines({ people: 7, crowd: 3, glyphs: 10924 }),
    { now: '지금 7명이 지도 위에 있어요', more: '그중 3명은 한 동네에 모여 있어요 · 남아 있는 글자 10,924자' });
  assert.deepEqual(presenceLines({ people: 3, crowd: 3, glyphs: 0 }), { now: '지금 3명이 지도 위에 있어요', more: '모두 한 동네에 모여 있어요' });
  assert.equal(presenceLines({ people: 4, crowd: 1, glyphs: 0 }).more, '');
});
