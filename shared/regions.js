// Region frames: the world is divided into fixed chunks. Every chunk that
// changed during a tick produces ONE frame that is shared, byte for byte, by
// every subscriber. Frames carry current state (not events), so applying a
// frame twice, or over a snapshot that already contains it, is harmless.
import { freshness, markVisibleAt, expiryStage } from './freshness.js';

export const REGION = Object.freeze({ cols: 32, rows: 16, tickMs: 50 });
// Marks (recently erased cells) have their own short life (shared/freshness.js).
export { markVisibleAt };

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

// Frame: ["r", epoch, chunk, seq, full, tick, now, cells, peers, gone, jumps, hearts]
// cell row: [x, y, text, width, leadX, version, palette, ageSeconds, stage]
// stage (wire 4): 0-5 display step of an event-weathered glyph, null when it fades by age.
// peer row: [handle, x, y] or, when announced, [handle, x, y, id, name, color]
// gone / jumps / hearts: handles (hearts: a heart spread from that cursor this tick)
export const FRAME = Object.freeze({ epoch: 1, chunk: 2, seq: 3, full: 4, tick: 5, now: 6, cells: 7, peers: 8, gone: 9, jumps: 10, hearts: 11 });

/**
 * Client-side composition. Holds the subscribed chunks and derives the maps a
 * renderer needs. Freshness is computed locally from the shared time marker.
 */
export class RegionStore {
  constructor({ geometry = REGION, clock = () => Date.now() } = {}) {
    this.geometry = geometry; this.clock = clock;
    this.reset(null);
  }
  reset(world, { now, backstopMs } = {}) {
    this.world = world;
    this.backstopMs = backstopMs;
    this.chunks = new Map();      // chunk -> { seq, cells:Set<key>, peers:Set<id> }
    this.cells = new Map();       // key -> cell
    this.marks = new Map();       // key -> version
    this.versions = new Map();    // version -> { stamp, palette, clockStage }
    this.peers = new Map();       // id -> raw peer row object
    this.peerChunk = new Map();   // id -> chunk
    this.labels = new Map();      // handle -> { id, name, color }
    this.last = { changed: [], gone: [], jumps: [], hearts: [] };
    // A snapshot may contain only cached frames from hours ago. Its header
    // is current, so seed the clock from it before accepting frame estimates.
    this.offsetSet = Number.isFinite(now);
    this.offset = this.offsetSet ? now - this.clock() : 0;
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
    const last = this.last = { changed: [], gone: [], jumps: [], hearts: [] };
    for (const [x, y, text, width, leadX, version, palette, age, stage = null] of cells) {
      const stamp = age === null ? null : now - age * 1000;
      const key = this.key(x, y);
      chunk.cells.add(key);
      this.versions.set(version, { stamp, palette, clockStage: expiryStage(stamp, serverNow, this.backstopMs) });
      if (text || width === 0) {
        this.cells.set(key, { x, y, text, width, leadX, version, stage });
        this.marks.delete(key);
      } else {
        this.cells.delete(key);
        if (markVisibleAt(stamp, serverNow)) this.marks.set(key, version); else this.marks.delete(key);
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
    for (const handle of frame[11] || []) { const id = this.labels.get(handle)?.id; if (id !== undefined) last.hearts.push(id); }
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
      if (!info || !markVisibleAt(info.stamp, now)) this.marks.delete(key); else used.add(version);
    }
    for (const version of this.versions.keys()) if (!used.has(version)) this.versions.delete(version);
    let stageChanged = false;
    for (const [version, info] of this.versions) {
      bands[version] = freshness(info.stamp, now);
      palettes[version] = info.palette;
      const stage = expiryStage(info.stamp, now, this.backstopMs);
      if (stage !== info.clockStage) { info.clockStage = stage; stageChanged = true; }
    }
    return { bands, palettes, stageChanged };
  }
}

// ---- Binary representation (region wire version 2; stage flag since wire 4) --
// Same information as the JSON frame; positions are chunk-local, consistent
// two-cell tails are implied by their head, ages and versions are varints.
const FRAME_KIND = 0x52, SNAPSHOT_KIND = 0x53, BATCH_KIND = 0x42;
const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
class Writer {
  constructor() { this.bytes = new Uint8Array(256); this.length = 0; }
  ensure(n) { if (this.length + n > this.bytes.length) { const next = new Uint8Array(Math.max(this.bytes.length * 2, this.length + n)); next.set(this.bytes.subarray(0, this.length)); this.bytes = next; } }
  u8(v) { this.ensure(1); this.bytes[this.length++] = v; }
  varint(v) { this.ensure(10); while (v >= 0x80) { this.bytes[this.length++] = (v % 0x80) | 0x80; v = Math.floor(v / 0x80); } this.bytes[this.length++] = v; }
  f64(v) { this.ensure(8); new DataView(this.bytes.buffer).setFloat64(this.length, v); this.length += 8; }
  str(s) { const b = encoder.encode(s); this.varint(b.length); this.ensure(b.length); this.bytes.set(b, this.length); this.length += b.length; }
  raw(b) { this.ensure(b.length); this.bytes.set(b, this.length); this.length += b.length; }
  done() { return this.bytes.subarray(0, this.length); }
}
class Reader {
  constructor(bytes) { this.bytes = bytes; this.offset = 0; this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  u8() { return this.bytes[this.offset++]; }
  varint() { let v = 0, scale = 1, b; do { b = this.bytes[this.offset++]; v += (b & 0x7f) * scale; scale *= 0x80; } while (b & 0x80); return v; }
  f64() { const v = this.view.getFloat64(this.offset); this.offset += 8; return v; }
  str() { const n = this.varint(); const s = decoder.decode(this.bytes.subarray(this.offset, this.offset + n)); this.offset += n; return s; }
  raw(n) { const b = this.bytes.subarray(this.offset, this.offset + n); this.offset += n; return b; }
}
/** frame: the JSON frame array; width: world width (to locate the chunk origin). */
export function encodeFrame(frame, width, geometry = REGION) {
  const [, epoch, index, seq, full, tick, now, cells, peers, gone, jumps = [], hearts = []] = frame;
  const columns = chunkColumns(width, geometry.cols);
  const ox = (index % columns) * geometry.cols, oy = Math.floor(index / columns) * geometry.rows;
  const w = new Writer();
  w.u8(FRAME_KIND); w.varint(epoch); w.varint(index); w.varint(seq); w.u8(full); w.varint(tick); w.f64(now);
  const heads = new Map();
  for (const row of cells) if (row[3] === 2) heads.set(row[0] + ',' + row[1], row);
  const implied = new Set();
  const kept = cells.filter(([x, y, text, cw, leadX, version]) => {
    if (cw !== 0) return true;
    const head = heads.get(leadX + ',' + y);
    if (head && head[5] === version && x === (leadX + 1) % width) { implied.add(head); return false; } // implied by its head
    return true;
  });
  w.varint(kept.length);
  for (const row of kept) {
    const [x, y, text, cw, leadX, version, palette, age, stage = null] = row;
    w.varint((y - oy) * geometry.cols + (x - ox));
    // flags: width(2) | leadX present | palette present | age present | tail implied | stage present
    const tail = implied.has(row);
    w.u8(cw | (leadX === null ? 0 : 4) | (palette === null ? 0 : 8) | (age === null ? 0 : 16) | (tail ? 32 : 0) | (stage === null ? 0 : 64));
    w.str(text);
    if (leadX !== null) w.varint(leadX);
    w.varint(version);
    if (palette !== null) w.u8(palette);
    if (age !== null) w.varint(age);
    if (stage !== null) w.u8(stage);
  }
  w.varint(peers.length);
  for (const [handle, x, y, ...label] of peers) {
    w.varint(handle); w.varint((y - oy) * geometry.cols + (x - ox)); w.u8(label.length ? 1 : 0);
    if (label.length) { w.str(label[0]); w.str(label[1]); w.u8(label[2]); }
  }
  w.varint(gone.length); for (const h of gone) w.varint(h);
  w.varint(jumps.length); for (const h of jumps) w.varint(h);
  w.varint(hearts.length); for (const h of hearts) w.varint(h);
  return w.done();
}
export function decodeFrame(bytes, width, geometry = REGION, reader = new Reader(bytes)) {
  const r = reader;
  if (r.u8() !== FRAME_KIND) throw new Error('Not a region frame');
  const epoch = r.varint(), index = r.varint(), seq = r.varint(), full = r.u8(), tick = r.varint(), now = r.f64();
  const columns = chunkColumns(width, geometry.cols);
  const ox = (index % columns) * geometry.cols, oy = Math.floor(index / columns) * geometry.rows;
  const cells = [];
  for (let n = r.varint(); n > 0; n--) {
    const local = r.varint(), x = ox + local % geometry.cols, y = oy + Math.floor(local / geometry.cols);
    const flags = r.u8(), text = r.str();
    const leadX = flags & 4 ? r.varint() : null, version = r.varint();
    const palette = flags & 8 ? r.u8() : null, age = flags & 16 ? r.varint() : null, stage = flags & 64 ? r.u8() : null;
    const cw = flags & 3;
    cells.push([x, y, text, cw, leadX, version, palette, age, stage]);
    if (flags & 32) cells.push([(x + 1) % width, y, '', 0, x, version, palette, age, stage]);
  }
  const peers = [];
  for (let n = r.varint(); n > 0; n--) {
    const handle = r.varint(), local = r.varint(), x = ox + local % geometry.cols, y = oy + Math.floor(local / geometry.cols);
    peers.push(r.u8() ? [handle, x, y, r.str(), r.str(), r.u8()] : [handle, x, y]);
  }
  const gone = []; for (let n = r.varint(); n > 0; n--) gone.push(r.varint());
  const jumps = []; for (let n = r.varint(); n > 0; n--) jumps.push(r.varint());
  const hearts = []; if (r.offset < bytes.length) for (let n = r.varint(); n > 0; n--) hearts.push(r.varint());
  return ['r', epoch, index, seq, full, tick, now, cells, peers, gone, jumps, hearts];
}
/** A snapshot: JSON head plus the full frames of every subscribed chunk, atomically. */
export function encodeSnapshot(head, frames) {
  const w = new Writer();
  w.u8(SNAPSHOT_KIND); w.str(JSON.stringify(head)); w.varint(frames.length);
  for (const f of frames) { w.varint(f.length); w.raw(f); }
  return w.done();
}
function varintBytes(v) { const w = new Writer(); w.varint(v); return w.done(); }
/** A frame with its length prefix, ready to be shared inside batches. */
export function prefixFrame(frame) {
  const prefix = varintBytes(frame.length), out = new Uint8Array(prefix.length + frame.length);
  out.set(prefix); out.set(frame, prefix.length);
  return out;
}
/** One message carrying several prefixed frames (a socket's share of one tick). */
export function encodeBatch(prefixed) {
  const head = varintBytes(prefixed.length);
  let length = 1 + head.length;
  for (const p of prefixed) length += p.length;
  const out = new Uint8Array(length);
  out[0] = BATCH_KIND; out.set(head, 1);
  let offset = 1 + head.length;
  for (const p of prefixed) { out.set(p, offset); offset += p.length; }
  return out;
}
export function decodeBinary(bytes, width) {
  if (bytes[0] === FRAME_KIND) return { frames: [decodeFrame(bytes, width)] };
  if (bytes[0] === BATCH_KIND) {
    const r = new Reader(bytes); r.u8();
    const frames = [];
    for (let n = r.varint(); n > 0; n--) frames.push(decodeFrame(r.raw(r.varint()), width));
    return { frames };
  }
  const r = new Reader(bytes);
  if (r.u8() !== SNAPSHOT_KIND) throw new Error('Unknown binary message');
  const head = JSON.parse(r.str()), frames = [];
  for (let n = r.varint(); n > 0; n--) frames.push(decodeFrame(r.raw(r.varint()), head.world.width));
  head.regions.frames = frames;
  return { snapshot: head };
}
