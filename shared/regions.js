// Region frames: the world is divided into fixed chunks. Every chunk that
// changed during a tick produces ONE frame that is shared, byte for byte, by
// every subscriber. Frames carry current state (not events), so applying a
// frame twice, or over a snapshot that already contains it, is harmless.
import { freshness } from './freshness.js';

export const REGION_VERSION = 1;
export const REGION = Object.freeze({ cols: 32, rows: 16, tickMs: 50 });
// Marks (recently erased cells) stay visible while their age band is one of these.
const MARK_BANDS = new Set(['now', 'recent', 'minutes']);
export const markVisible = band => MARK_BANDS.has(band);

const wrap = (n, size) => ((n % size) + size) % size;
export const chunkColumns = (width, cols = REGION.cols) => Math.ceil(width / cols);
export const chunkRowsOf = (height, rows = REGION.rows) => Math.ceil(height / rows);
export function chunkOf(x, y, width, geometry = REGION) {
  return Math.floor(y / geometry.rows) * chunkColumns(width, geometry.cols) + Math.floor(x / geometry.cols);
}
function axis(start, length, size, step) {
  const out = new Set();
  let position = wrap(start, size), left = Math.min(length, size);
  while (left > 0) {
    const index = Math.floor(position / step), next = Math.min(size, (index + 1) * step);
    out.add(index);
    left -= next - position;
    position = next === size ? 0 : next;
  }
  return out;
}
/** Chunks covering a wrapping rectangle. */
export function chunksIn(rect, width, height, geometry = REGION) {
  const result = new Set(), columns = chunkColumns(width, geometry.cols);
  const xs = axis(rect.x, rect.cols, width, geometry.cols);
  for (const row of axis(rect.y, rect.rows, height, geometry.rows)) for (const column of xs) result.add(row * columns + column);
  return result;
}

// Frame: ["r", epoch, chunk, seq, full, tick, now, cells, peers, gone, jumps]
// cell row: [x, y, text, width, leadX, version, palette, ageSeconds]
// peer row: [handle, x, y] or, when announced, [handle, x, y, id, name, color]
// gone / jumps: handles
export const FRAME = Object.freeze({ epoch: 1, chunk: 2, seq: 3, full: 4, tick: 5, now: 6, cells: 7, peers: 8, gone: 9, jumps: 10 });

/**
 * Client-side composition. Holds the subscribed chunks and derives the maps a
 * renderer needs. Freshness is computed locally from the shared time marker.
 */
export class RegionStore {
  constructor({ geometry = REGION, clock = () => Date.now() } = {}) {
    this.geometry = geometry; this.clock = clock;
    this.reset(null);
  }
  reset(world) {
    this.world = world;
    this.chunks = new Map();      // chunk -> { seq, cells:Set<key>, peers:Set<id> }
    this.cells = new Map();       // key -> cell
    this.marks = new Map();       // key -> version
    this.versions = new Map();    // version -> { stamp, palette }
    this.peers = new Map();       // id -> raw peer row object
    this.peerChunk = new Map();   // id -> chunk
    this.labels = new Map();      // handle -> { id, name, color }
    this.last = { changed: [], gone: [], jumps: [] };
    this.offset = 0;              // server clock - local clock
    this.tick = 0;
    this.gaps = 0;
  }
  serverNow() { return this.clock() + this.offset; }
  key(x, y) { return x + ',' + y; }
  chunkOfCell(x, y) { return chunkOf(x, y, this.world.width, this.geometry); }
  /** The server's current subscription; drop everything outside it. */
  subscribe(list) {
    const keep = new Set(list);
    for (const [index, chunk] of this.chunks) if (!keep.has(index)) this.drop(index, chunk);
    for (const index of keep) if (!this.chunks.has(index)) this.chunks.set(index, { seq: -1, cells: new Set(), peers: new Set() });
  }
  drop(index, chunk = this.chunks.get(index)) {
    if (!chunk) return;
    for (const key of chunk.cells) { this.cells.delete(key); this.marks.delete(key); }
    for (const id of chunk.peers) if (this.peerChunk.get(id) === index) { this.peers.delete(id); this.peerChunk.delete(id); }
    this.chunks.delete(index);
  }
  /** Returns 'ok', 'stale' (ignored) or 'gap' (caller should resync). */
  apply(frame) {
    const [, epoch, index, seq, full, tick, now, cells, peers, gone] = frame;
    if (!this.world || epoch !== this.world.epoch) return 'stale';
    let chunk = this.chunks.get(index);
    if (!chunk) return 'stale'; // not subscribed (any longer)
    if (!full && chunk.seq >= 0 && seq !== chunk.seq + 1) {
      if (seq <= chunk.seq) return 'stale';
      this.gaps++;
      return 'gap';
    }
    if (!full && chunk.seq < 0) return 'gap';
    if (full) {
      if (chunk.seq >= 0 && seq < chunk.seq) return 'stale';
      this.drop(index, chunk);
      chunk = { seq, cells: new Set(), peers: new Set() };
      this.chunks.set(index, chunk);
    }
    chunk.seq = seq;
    this.tick = Math.max(this.tick, tick);
    // Clock offset: the earliest-arriving estimate is the least delayed one.
    const estimate = now - this.clock();
    if (!this.offsetSet || estimate > this.offset) { this.offset = estimate; this.offsetSet = true; }
    const serverNow = this.serverNow();
    const last = this.last = { changed: [], gone: [], jumps: [] };
    for (const [x, y, text, width, leadX, version, palette, age] of cells) {
      const stamp = age === null ? null : now - age * 1000;
      const key = this.key(x, y);
      chunk.cells.add(key);
      this.versions.set(version, { stamp, palette });
      if (text || width === 0) {
        this.cells.set(key, { x, y, text, width, leadX, version });
        this.marks.delete(key);
      } else {
        this.cells.delete(key);
        if (markVisible(freshness(stamp, serverNow))) this.marks.set(key, version); else this.marks.delete(key);
      }
    }
    for (const handle of gone) {
      const id = this.labels.get(handle)?.id;
      if (id !== undefined && this.peerChunk.get(id) === index) { this.peers.delete(id); this.peerChunk.delete(id); last.gone.push(id); }
    }
    for (const [handle, x, y, ...label] of peers) {
      if (label.length) this.labels.set(handle, { id: label[0], name: label[1], color: label[2] });
      const known = this.labels.get(handle);
      if (!known) continue; // an announcement always precedes moves for a subscriber
      const { id, name, color } = known;
      this.peers.set(id, { id, name, color, x, y });
      last.changed.push(id);
      this.peerChunk.set(id, index);
      chunk.peers.add(id);
    }
    for (const handle of frame[10] || []) { const id = this.labels.get(handle)?.id; if (id !== undefined) last.jumps.push(id); }
    return 'ok';
  }
  band(stamp) { return freshness(stamp, this.serverNow()); }
  /** Age bands per visible version. Marks past their band are removed. */
  bands() {
    const now = this.serverNow(), bands = {}, palettes = {};
    const used = new Set();
    for (const cell of this.cells.values()) used.add(cell.version);
    for (const [key, version] of this.marks) {
      const info = this.versions.get(version);
      if (!info || !markVisible(freshness(info.stamp, now))) this.marks.delete(key); else used.add(version);
    }
    for (const version of this.versions.keys()) if (!used.has(version)) this.versions.delete(version);
    for (const [version, { stamp, palette }] of this.versions) { bands[version] = freshness(stamp, now); palettes[version] = palette; }
    return { bands, palettes };
  }
}
