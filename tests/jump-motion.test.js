import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpPose, JUMP_DURATION } from '../public/jump-motion.js';

test('jump rises with gravity, stretches, absorbs landing and returns to rest', () => {
  const start = jumpPose(0), launch = jumpPose(58), apex = jumpPose(211), landing = jumpPose(422), end = jumpPose(JUMP_DURATION);
  assert.equal(start.rise, 0);
  assert.ok(launch.height > 1 && launch.width < 1);
  assert.ok(apex.rise > 1.7 && apex.rise < 1.9);
  assert.ok(jumpPose(100).rise - start.rise > apex.rise - jumpPose(100).rise, 'upward speed decreases near the apex');
  assert.ok(jumpPose(330).rise - jumpPose(410).rise > apex.rise - jumpPose(330).rise, 'downward speed increases near landing');
  assert.ok(landing.height < 0.8 && landing.width > 1.15);
  assert.ok(Math.abs(end.rise) < 1e-9 && Math.abs(end.width - 1) < 1e-9 && Math.abs(end.height - 1) < 1e-9);
});
