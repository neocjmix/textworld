// Authority write cost by durability policy. Same World code; only PRAGMA synchronous differs.
import { World } from '../../server/world.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const q = (a, p) => { const v = [...a].sort((x, y) => x - y); return +v[Math.ceil(v.length * p) - 1].toFixed(3); };
const out = {};
for (const mode of ['FULL', 'NORMAL', 'OFF', 'memory']) {
  const path = mode === 'memory' ? ':memory:' : join(mkdtempSync(join(tmpdir(), 'tw-dur-')), 'w.sqlite');
  const world = new World({ width: 512, height: 256, storagePath: path });
  if (mode !== 'memory') world.db.exec(`PRAGMA synchronous=${mode}`);
  const t = [];
  for (let i = 0; i < 3000; i++) { const s = performance.now();
    world.applyWrite({ author: 'a' + (i % 20), id: 'w' + i, epoch: world.epoch, x: (i * 7) % 512, y: (i * 3) % 256, text: i % 2 ? '가' : 'a' });
    t.push(performance.now() - s); }
  out[mode] = { p50: q(t, .5), p95: q(t, .95), p99: q(t, .99), writesPerCoreSecond: Math.round(1000 / (t.reduce((a, b) => a + b) / t.length)) };
  world.close();
}
console.log(JSON.stringify(out, null, 1));
