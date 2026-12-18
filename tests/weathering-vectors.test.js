// Parity bridge: the product policy (server/weathering) is an independent
// implementation. It must reproduce the reference simulator's per-event
// expectations for world laws 3.1 (experiments/world-laws-v3.1, commit
// 9915587, data/vectors.json), compared through the normalized live hash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Weathering, ageOf } from '../server/weathering/policy.js';

const vectors = JSON.parse(readFileSync(new URL('./fixtures/weathering-vectors-3.1.json', import.meta.url), 'utf8'));
const liveHash = policy => createHash('sha256').update(JSON.stringify([...policy.glyphs]
  .sort((a, b) => a.y - b.y || a.x - b.x)
  .map(g => [g.x, g.y, g.width, g.text, g.author, g.version, g.source, g.r, g.h, g.d, ageOf(g)]))).digest('hex');

function run(policy, [type, ...args]) {
  if (type === 'commit') {
    const [author, cells, options = {}] = args;
    return policy.commit(author, cells, options);
  }
  if (type === 'heart') return policy.heart(...args);
  if (type === 'careRun') return !!policy.careRun(...args);
  if (type === 'tick') return undefined; // event weathering ignores wall time
  throw new Error('Unknown event ' + type);
}

test('profile matches the reference profile', () => {
  const policy = new Weathering({ width: 1024, height: 512 });
  for (const key of Object.keys(policy.profile)) assert.equal(policy.profile[key], vectors.profile[key], key);
});

for (const scenario of vectors.cases) {
  test('reference vectors: ' + scenario.name, () => {
    const policy = new Weathering({ ...vectors.world, profile: { ...vectors.profile, ...scenario.options } });
    scenario.events.forEach(({ event, expected }, index) => {
      const result = run(policy, event);
      const where = `${scenario.name} #${index} ${event[0]}`;
      assert.equal(policy.seq, expected.seq, where + ' seq');
      assert.equal(policy.ink, expected.ink, where + ' ink');
      assert.equal(policy.automatic, expected.automatic, where + ' automatic');
      assert.deepEqual((result?.gone ?? []).map(g => [g.x, g.y, g.version]).sort((a, b) => a[1] - b[1] || a[0] - b[0]), expected.deleted, where + ' deleted');
      assert.equal(policy.forager.bites, expected.bites, where + ' bites');
      assert.equal(policy.forager.warnings, expected.warnings, where + ' warnings');
      assert.equal(!!result?.blocked, expected.blocked, where + ' blocked');
      assert.equal(!!result?.ignored, expected.ignored, where + ' ignored');
      if ('accepted' in expected) assert.equal(result, expected.accepted, where + ' accepted');
      assert.equal(liveHash(policy), expected.liveHash, where + ' live state');
    });
  });
}
