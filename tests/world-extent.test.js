import test from 'node:test';
import assert from 'node:assert/strict';
import { World, WORLD_EXTENT } from '../server/world.js';
import { DENSITY } from '../server/density.js';

test('the world can grow to the production density ceiling', () => {
  assert.ok(WORLD_EXTENT.maxWidth >= DENSITY.maxWidth && WORLD_EXTENT.maxHeight >= DENSITY.maxHeight);
  const world = new World({ width: 1024, height: 512 });
  try {
    world.resize(DENSITY.maxWidth, DENSITY.maxHeight, []);
    assert.deepEqual([world.width, world.height], [DENSITY.maxWidth, DENSITY.maxHeight]);
    assert.throws(() => world.resize(WORLD_EXTENT.maxWidth * 2, 512, []), /실험 범위/);
  } finally { world.close(); }
});
