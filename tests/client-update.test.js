import test from 'node:test';
import assert from 'node:assert/strict';
import { createClientUpdate, updateStatus } from '../public/client-update.js';

const memory = () => { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k), map }; };
const harness = (overrides = {}) => {
  const world = { safe: true, idle: false, hidden: false, clock: 0, reloads: [], states: [], storage: memory(), ...overrides };
  const update = createClientUpdate({ build: 'old', wire: 3, storage: world.storage, now: () => world.clock,
    isSafe: () => world.safe, isIdle: () => world.idle, hidden: () => world.hidden,
    reload: target => world.reloads.push(target), onState: state => world.states.push(state), ...overrides.options });
  return { world, update };
};

test('the status compares the page build and wire with what the server serves', () => {
  assert.equal(updateStatus({ build: 'a', wire: 3 }, { build: 'a', wire: 3 }), 'none');
  assert.equal(updateStatus({ build: 'a', wire: 3 }, { build: 'b', wire: 3 }), 'available');
  assert.equal(updateStatus({ build: 'a', wire: 3 }, { build: 'b', wire: 4 }), 'required');
  assert.equal(updateStatus({ build: null, wire: 3 }, { build: 'b', wire: 3 }), 'none', 'an unbuilt dev page never chases builds');
  assert.equal(updateStatus({ build: 'a', wire: 3 }, { build: null, wire: 3 }), 'none');
});

test('an available update waits for a hidden page or an idle, safe moment', () => {
  const { world, update } = harness();
  update.observe({ build: 'new', wire: 3 });
  assert.equal(update.state, 'available');
  assert.deepEqual(world.reloads, [], 'never while someone is using the map');
  world.idle = true; world.safe = false; update.attempt();
  assert.deepEqual(world.reloads, [], 'never during composition or unconfirmed input');
  world.idle = false; world.safe = true; world.hidden = true; update.attempt();
  assert.deepEqual(world.reloads, ['new'], 'leaving the app is the moment');
});

test('a required update reloads as soon as it is safe, and the button forces it', () => {
  const { world, update } = harness({ safe: false });
  update.observe({ build: 'new', wire: 4 });
  assert.equal(update.state, 'required');
  assert.deepEqual(world.reloads, []);
  update.attempt({ force: true });
  assert.deepEqual(world.reloads, ['new']);
  const other = harness({ safe: false });
  other.update.required();
  other.world.safe = true; other.update.attempt();
  assert.deepEqual(other.world.reloads, [null], 'a refused wire version reloads the page even without a build id');
});

test('a reload that keeps landing on the old build stops instead of looping', () => {
  const storage = memory();
  for (let visit = 0; visit < 2; visit++) {
    const { world, update } = harness({ storage, hidden: true });
    update.observe({ build: 'new', wire: 3 });
    assert.deepEqual(world.reloads, ['new'], `visit ${visit} tries once`);
  }
  const { world, update } = harness({ storage, hidden: true });
  update.observe({ build: 'new', wire: 3 });
  assert.deepEqual(world.reloads, [], 'the third stale landing gives up');
  assert.equal(update.state, 'stuck');
  update.attempt({ force: true });
  assert.deepEqual(world.reloads, ['new'], 'the person can still ask');
  const later = harness({ storage, hidden: true, clock: 11 * 60_000 });
  later.update.observe({ build: 'new', wire: 3 });
  assert.deepEqual(later.world.reloads, ['new'], 'an old record no longer blocks');
});

test('landing on the target build clears the record', () => {
  const storage = memory();
  storage.setItem('textworld-update', JSON.stringify({ target: 'old', tries: 2, at: 0 }));
  harness({ storage });
  assert.equal(storage.getItem('textworld-update'), null);
});
