import test from 'node:test';
import assert from 'node:assert/strict';
import { createGMRepertoire, drawGMBehavior } from '../server/gm-behavior.js';

test('a crowd cannot displace the silent walking share and special cooldowns return to walking', () => {
  const counts = {};
  for (let i = 0; i < 1000; i++) {
    const roll = (i + 0.5) / 1000;
    const command = drawGMBehavior(roll, true);
    counts[command] = (counts[command] || 0) + 1;
    assert.equal(drawGMBehavior(roll, false), ['art', 'creature'].includes(command) ? 'wander' : command);
  }
  assert.deepEqual(counts, { wander: 800, encounter: 80, say: 60, mark: 30, echo: 20, art: 5, creature: 5 });
});

test('all four walks have visible waypoints with pauses and never write or immediately repeat', () => {
  const shapes = new Set();
  for (const roll of [0.12, 0.37, 0.62, 0.87]) {
    const repertoire = createGMRepertoire(() => roll);
    const walk = repertoire.walk();
    shapes.add(walk.activity);
    assert.notEqual(repertoire.walk().activity, walk.activity);
    assert.ok(walk.actions.length >= 5 && walk.actions.length <= 16);
    for (const [i, action] of walk.actions.entries()) {
      if (i % 2 === 0) {
        assert.equal(action.type, 'move');
        assert.ok(Math.hypot(action.dx, action.dy) >= 1);
      } else {
        assert.equal(action.type, 'wait');
        assert.ok(action.ms >= 350);
      }
    }
    if (walk.activity.includes('궤도')) {
      const moves = walk.actions.filter(a => a.type === 'move');
      assert.equal(moves.reduce((sum, a) => sum + a.dx, 0), 0);
      assert.equal(moves.reduce((sum, a) => sum + a.dy, 0), 0);
    }
  }
  assert.equal(shapes.size, 4);
});
