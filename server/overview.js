import { inkArea } from './density.js';

// Whole-world summary for the torus overview. Its size is fixed and independent
// of the world's extent: every client receives the same coarse grid, never text.
export const OVERVIEW = Object.freeze({ cols: 128, rows: 64, ttlMs: 2000, freshMs: 45000 });

const base64 = bytes => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

export function summarizeWorld(world, peers, now = Date.now()) {
  const { cols, rows, freshMs } = OVERVIEW;
  const width = world.width, height = world.height;
  const ink = new Float64Array(cols * rows), fresh = new Float64Array(cols * rows), palettes = new Map();
  const bin = (x, y) => Math.min(rows - 1, Math.floor(y * rows / height)) * cols + Math.min(cols - 1, Math.floor(x * cols / width));
  for (const cell of world.cells.values()) {
    const area = inkArea(cell);
    if (!area) continue;
    const k = bin(cell.x, cell.y);
    ink[k] += area;
    const shares = palettes.get(k) || new Map(), palette = world.authorColorAt(cell.author, cell.version);
    shares.set(palette, (shares.get(palette) || 0) + area);
    palettes.set(k, shares);
    if (now - (cell.updatedAt ?? 0) < freshMs) fresh[k] += area;
  }
  const binArea = Math.max(1, width * height / (cols * rows));
  const inkBytes = new Uint8Array(cols * rows), freshBytes = new Uint8Array(cols * rows);
  for (let k = 0; k < ink.length; k++) {
    if (!ink[k]) continue;
    // A square root keeps a single sentence visible beside a crowded square.
    inkBytes[k] = Math.max(1, Math.round(255 * Math.sqrt(Math.min(1, ink[k] / binArea))));
    freshBytes[k] = Math.round(255 * fresh[k] / ink[k]);
  }
  // Cursors are reported per bin only: count plus the most frequent palette.
  const cursorBins = new Map();
  for (const peer of peers) {
    if (!Number.isFinite(peer?.x) || !Number.isFinite(peer?.y)) continue;
    const k = bin(peer.x, peer.y);
    const entry = cursorBins.get(k) || { count: 0, palettes: new Map() };
    entry.count++;
    entry.palettes.set(peer.color, (entry.palettes.get(peer.color) || 0) + 1);
    cursorBins.set(k, entry);
  }
  const cursors = [...cursorBins].sort(([a], [b]) => a - b).map(([k, entry]) => {
    const palette = [...entry.palettes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    return [k % cols, Math.floor(k / cols), entry.count, palette];
  });
  // Up to three writing colours per bin with their share of its ink (0–255).
  const colors = [...palettes].sort(([a], [b]) => a - b).map(([k, shares]) => {
    const top = [...shares].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3);
    return [k, ...top.flatMap(([palette, amount]) => [palette, Math.round(255 * amount / ink[k])])];
  });
  return { version: 1, epoch: world.epoch, width, height, cols, rows,
    ink: base64(inkBytes), fresh: base64(freshBytes), colors, cursors };
}

export function createOverview({ world, peers, now = Date.now, ttlMs = OVERVIEW.ttlMs }) {
  let cached = null;
  return {
    body() {
      const time = now();
      if (!cached || cached.epoch !== world.epoch || time - cached.at >= ttlMs) {
        cached = { at: time, epoch: world.epoch, body: JSON.stringify(summarizeWorld(world, peers(), time)) };
      }
      return cached.body;
    },
  };
}

// What the desktop notice shows a first visitor: how many people are on the
// map now, how many share the busiest neighbourhood (a 64×32 patch, about two
// phone screens), roughly where that is (their middle, to 8 cells; only when
// two or more are there) so a newcomer can start beside them, and how many
// glyphs the map holds. No names, no single person's place.
export const NEIGHBOURHOOD = Object.freeze({ cols: 64, rows: 32 });
export function summarizePresence(world, peers) {
  const bins = new Map();
  let people = 0, crowd = 0, busiest = null;
  for (const peer of peers) {
    people++;
    if (!Number.isFinite(peer?.x) || !Number.isFinite(peer?.y)) continue;
    const k = Math.floor(peer.x / NEIGHBOURHOOD.cols) + ':' + Math.floor(peer.y / NEIGHBOURHOOD.rows);
    const bin = bins.get(k) || { count: 0, x: 0, y: 0 };
    bin.count++; bin.x += peer.x; bin.y += peer.y;
    bins.set(k, bin);
    if (bin.count > crowd) { crowd = bin.count; busiest = bin; }
  }
  const snap = value => Math.round(value / 8) * 8;
  const gather = crowd >= 2 ? [snap(busiest.x / crowd) % world.width, snap(busiest.y / crowd) % world.height] : null;
  let glyphs = 0;
  for (const cell of world.cells.values()) if (cell.leadX === undefined || cell.leadX === null || cell.leadX === cell.x) glyphs++;
  return { people, crowd, glyphs, gather };
}

export function createPresence({ world, peers, now = Date.now, ttlMs = OVERVIEW.ttlMs }) {
  let cached = null;
  return {
    body() {
      const time = now();
      if (!cached || time - cached.at >= ttlMs) cached = { at: time, body: JSON.stringify(summarizePresence(world, peers())) };
      return cached.body;
    },
  };
}
