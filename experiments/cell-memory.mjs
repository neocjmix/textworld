// Heap bytes per world cell, after writing and after a restart (cells read back
// from SQLite). Run: node --expose-gc experiments/cell-memory.mjs [cells] [dir]
import { mkdirSync, rmSync } from 'node:fs';
import { World } from '../server/world.js';
const N = Number(process.argv[2] || 100000), dir = process.argv[3] || '/tmp/textworld-cell-memory';
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const storagePath = dir + '/world.sqlite', size = { width: 4096, height: 2048 };
const heap = () => { for (let i = 0; i < 4; i++) globalThis.gc(); return process.memoryUsage().heapUsed; };
const lines = ['오늘 여기 처음 와봤어요', 'hello from the corner', '우리 집 앞에 나무 한 그루', 'coffee is ready ☕', '길 따라 걸어요'];
let world = new World({ ...size, storagePath, now: () => 1_766_000_000_000, flushMs: 0 });
world.densityController.decide = () => ({ changed: false });
const before = heap();
let written = 0, n = 0;
for (let a = 0; written < N; a++) {
  const author = 'public:' + a.toString(36).padStart(12, '0'); world.registerAuthor(author, a % 12);
  for (let k = 0; k < 20 && written < N; k++, n++) {
    const text = lines[n % lines.length], x = (n * 37) % 4000, y = Math.floor(n * 37 / 4000) % 2048;
    const r = world.applyWrite({ author, id: 'w' + n, epoch: world.epoch, x, y, text });
    written += r.cells.length;
  }
}
world.flush?.(); world.pendingOperations.clear();
const cells = world.cells.size, afterWrite = heap();
console.log(JSON.stringify({ path: 'write', cells, bytesPerCell: Math.round((afterWrite - before) / cells) }));
world.close(); world = null;
const base = heap();
world = new World({ ...size, storagePath, now: () => 1_766_000_000_000 });
const afterLoad = heap();
console.log(JSON.stringify({ path: 'load', cells: world.cells.size, bytesPerCell: Math.round((afterLoad - base) / world.cells.size) }));
world.close();
// The whole server as it restarts: the world plus weathering's own glyph table.
const { createTextworld } = await import('../server/index.js');
const base2 = heap();
const app = createTextworld({ storagePath, now: () => 1_766_000_000_000 });
const cells2 = app.world.cells.size, afterApp = heap();
console.log(JSON.stringify({ path: 'server', cells: cells2, bytesPerCell: Math.round((afterApp - base2) / cells2) }));
await app.close?.();
process.exit(0);
