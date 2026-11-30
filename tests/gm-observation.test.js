import test from 'node:test';
import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
test('live observation plays every action deterministically, repeats only the selected action and interrupts safely', async (t) => {
  const gmToken = 'observation-test';
  const app = createTextworld({ storagePath: ':memory:', gmToken });
  t.after(() => app.close());
  const { port } = await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${port}/api/gm`;
  const request = async (body) => {
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + gmToken, 'content-type': 'application/json' },
      body: body && JSON.stringify(body)
    });
    const state = await r.json();
    assert.ok(r.ok, JSON.stringify(state));
    return state;
  };
  async function until(condition, timeout = 45000) {
    const end = Date.now() + timeout;
    do {
      const state = await request();
      if (condition(state)) return state;
      await sleep(100);
    } while (Date.now() < end);
    assert.fail('GM condition timed out');
  }
  await request({ command: 'manual' });
  const initial = await until((s) => s.online);
  assert.equal(initial.config.version, 2);
  const started = await request({ command: 'observe', gapMs: 250 });
  assert.equal(started.observation.total, Object.keys(initial.config.actions).length);
  const end = await until((s) => s.observation?.state !== 'running');
  assert.equal(end.observation.error, null);
  assert.equal(end.observation.completed, started.observation.total);
  assert.equal(end.observation.sampled, 0);
  assert.equal(end.mode, 'manual');
  assert.ok(Date.now() - end.observation.startedAt < 180000);
  await request({ command: 'observe', action: 'step', count: 3, gapMs: 250 });
  const repeats = await until((s) => s.observation.state === 'finished');
  assert.equal(repeats.observation.completed, 3);
  const begin = await request({ command: 'preview', design: 'glider' });
  assert.ok(begin.busy);
  const body = await until((s) => s.creature?.visibleCells > 0);
  assert.ok(body.creature.endsAt > Date.now() + 25000);
  await request({ command: 'cancel' });
  await until((s) => !s.busy);
});
