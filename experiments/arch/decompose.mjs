// Decompose the current server's per-action cost into authority (state +
// SQLite), per-recipient observation and per-recipient encoding. Local only.
import { World } from '../../server/world.js';
import { Observer } from '../../server/visibility.js';
import { encodeCompactView } from '../../server/encode-view.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const N = Number(process.argv[2] || 1000);
const dir = mkdtempSync(join(tmpdir(), 'tw-decomp-'));
const world = new World({ width: 512, height: 256, storagePath: join(dir, 'w.sqlite') });
const time = f => { const s = performance.now(); f(); return performance.now() - s; };
const q = (a, p) => { const v = [...a].sort((x, y) => x - y); return +v[Math.ceil(v.length * p) - 1].toFixed(4); };

// 1. Authority write cost (file SQLite WAL synchronous=FULL, as in production)
const writeMs = [];
for (let i = 0; i < 400; i++) writeMs.push(time(() => world.applyWrite({ author: 'a' + (i % 20), id: 'w' + i, epoch: world.epoch,
  x: 240 + (i % 33), y: 120 + (i % 17), text: '가' })));

// 2. N observers in a 33x17 plaza, 3/4 with 52x40 view, 1/4 with 150x50.
const peers = Array.from({ length: N }, (_, i) => ({ id: 'p' + String(i).padStart(5, '0'), name: 'p' + i, color: i % 12, x: 240 + (i % 33), y: 120 + (i % 17) }));
const observers = peers.map((peer, i) => new Observer({ world, peer, view: i % 4 ? { cols: 52, rows: 40 } : { cols: 150, rows: 50 } }));
const snapMs = time(() => { for (const o of observers) o.read(peers); });
const worldMeta = Object.freeze({ width: world.width, height: world.height, epoch: world.epoch, textLayout: 2 });
const perWrite = [], perMove = [], perEncode = [];
for (let i = 0; i < 40; i++) {
  const result = world.applyWrite({ author: 'p00001', id: 'x' + i, epoch: world.epoch, x: 241 + (i % 30), y: 121 + (i % 15), text: '나' });
  let deltas = [];
  perWrite.push(time(() => { for (const o of observers) { const d = o.change({ cells: result.cells, peer: peers[1] }, () => peers); if (d) deltas.push(d); } }) / N);
  perEncode.push(time(() => { for (const d of deltas) encodeCompactView({ world: worldMeta, observation: d }); }) / N);
  peers[2].x = 240 + ((i * 7) % 33);
  perMove.push(time(() => { for (const o of observers) o.change({ cells: [], peer: peers[2] }, () => peers); }) / N);
}
const out = { N, authorityWriteMs: { p50: q(writeMs, .5), p95: q(writeMs, .95) }, initialReadAllMs: +snapMs.toFixed(1),
  perRecipientUs: { writeObserve: q(perWrite, .5) * 1000, moveObserve: q(perMove, .5) * 1000, encode: q(perEncode, .5) * 1000 } };
out.perActionFanoutMs = { write: +(out.perRecipientUs.writeObserve * N / 1000 + out.perRecipientUs.encode * N / 1000).toFixed(2), move: +(out.perRecipientUs.moveObserve * N / 1000).toFixed(2) };
console.log(JSON.stringify(out, null, 1));
