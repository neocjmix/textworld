// Shared region frames. Cost per accepted action is O(changed cells) on the
// authority; fan-out cost per tick is O(subscribers x dirty chunks), paid as
// pointer copies of one shared Buffer, independent of how many actions arrived.
// No per-recipient observation, freshness or colour state is computed here.
import { REGION, chunkOf, chunksIn, markVisibleAt, encodeFrame, encodeBatch, prefixFrame } from '../shared/regions.js';
import { occupiedCell } from '../shared/world.js';

export class RegionHub {
  constructor({ world, rectangleOf, write, members = () => [], record = () => {}, geometry = REGION, tickMs = REGION.tickMs, timers = true }) {
    this.members = members;
    this.world = world; this.rectangleOf = rectangleOf; this.write = write; this.record = record;
    this.geometry = geometry; this.tickMs = tickMs;
    this.subs = new Map();        // socket -> { socket, actor, chunks:Set }
    this.tickNo = 0;
    this.handles = new Map();     // peer id -> small integer, stable for the session
    this.meta = new Map();        // peer id -> "name|color" last announced
    this.nextHandle = 1;
    this.resetEpoch();
    if (timers) { this.timer = setInterval(() => this.tick(), tickMs); this.timer.unref?.(); }
  }
  close() { clearInterval(this.timer); }
  resetEpoch() {
    this.epoch = this.world.epoch;
    for (const sub of this.subs?.values() ?? []) sub.chunks = new Set();
    this.chunks = new Map();      // index -> { seq, cells:Set<key>, members:Map<id,peer>, dirtyPeers:Set<id>, gone:Set<id>, subs:Set<sub>, snapshot }
    this.dirty = new Set();
    this.peerChunk = new Map();
  }
  /** After a topology change every chunk and cursor is re-addressed. */
  ensureEpoch() {
    if (this.epoch === this.world.epoch) return false;
    this.resetEpoch();
    for (const peer of this.members()) this.peer(peer);
    return true;
  }
  chunk(index) {
    let chunk = this.chunks.get(index);
    if (!chunk) this.chunks.set(index, chunk = { index, seq: 0, cells: new Map(), members: new Map(),
      dirtyPeers: new Set(), announce: new Set(), gone: new Set(), jumps: new Set(), hearts: new Set(), subs: new Set(), snapshot: null });
    return chunk;
  }
  indexOf(x, y) { return chunkOf(x, y, this.world.width, this.geometry); }
  /** The tick in which currently pending changes become visible. */
  nextTick() { return this.tickNo + 1; }

  cells(cells) {
    for (const cell of cells) {
      const chunk = this.chunk(this.indexOf(cell.x, cell.y));
      chunk.cells.set(cell.x + ',' + cell.y, cell);
      chunk.snapshot = null;
      this.dirty.add(chunk);
    }
  }
  handle(id) {
    let handle = this.handles.get(id);
    if (!handle) this.handles.set(id, handle = this.nextHandle++);
    return handle;
  }
  peer(peer, removed = false) {
    const before = this.peerChunk.get(peer.id);
    const label = peer.name + '|' + peer.color;
    const relabel = this.meta.get(peer.id) !== label;
    if (removed) { this.meta.delete(peer.id); } else this.meta.set(peer.id, label);
    const after = removed ? undefined : this.indexOf(peer.x, peer.y);
    if (before !== undefined && before !== after) {
      const old = this.chunk(before);
      old.members.delete(peer.id); old.dirtyPeers.delete(peer.id); old.announce.delete(peer.id); old.gone.add(this.handle(peer.id));
      old.snapshot = null; this.dirty.add(old);
    }
    if (after === undefined) { this.peerChunk.delete(peer.id); this.handles.delete(peer.id); return; }
    const chunk = this.chunk(after);
    this.peerChunk.set(peer.id, after);
    if (before !== after || relabel) chunk.announce.add(peer.id);
    chunk.members.set(peer.id, peer); chunk.dirtyPeers.add(peer.id); chunk.gone.delete(this.handle(peer.id));
    chunk.snapshot = null; this.dirty.add(chunk);
  }

  heart(peer) {
    const index = this.peerChunk.get(peer.id);
    if (index === undefined) return;
    const chunk = this.chunk(index);
    chunk.hearts.add(this.handle(peer.id)); this.dirty.add(chunk);
  }
  jump(peer) {
    const index = this.peerChunk.get(peer.id);
    if (index === undefined) return;
    const chunk = this.chunk(index);
    chunk.jumps.add(this.handle(peer.id)); this.dirty.add(chunk);
  }
  cellRow(cell, now) {
    const source = this.world.getCell(cell.x, cell.y) ?? { x: cell.x, y: cell.y, text: '', width: 1, leadX: null, version: 0, updatedAt: now };
    const palette = source.version ? this.world.authorColorAt(source.author, source.version) : null;
    // Age in whole seconds relative to the frame's clock; the shared marker is 5 s coarse anyway.
    const age = Number.isFinite(source.updatedAt) ? Math.max(0, Math.round((now - source.updatedAt) / 1000)) : null;
    // World laws 3.1: event-weathered glyphs carry a display stage instead of fading by age.
    const stage = this.world.weathering?.stage(source) ?? null;
    return [source.x, source.y, source.text, source.width ?? 1, source.leadX ?? null, source.version, palette ?? null, age, stage];
  }
  // Moves carry only [handle, x, y]; identity and label travel when a cursor
  // enters a chunk, changes its label, or appears in a snapshot.
  peerRow(peer, announce) {
    const handle = this.handle(peer.id);
    return announce ? [handle, peer.x, peer.y, peer.id, peer.name, peer.color] : [handle, peer.x, peer.y];
  }

  /** Full state of one chunk, cached until the chunk changes. */
  snapshot(index) {
    const chunk = this.chunk(index);
    if (chunk.snapshot) { this.record('regions.snapshot_reused'); return chunk.snapshot; }
    const { width, height } = this.world, { cols, rows } = this.geometry;
    const columns = Math.ceil(width / cols), cx = index % columns, cy = Math.floor(index / columns);
    const now = this.world.now(), rowsOut = [];
    for (let y = cy * rows; y < Math.min(height, (cy + 1) * rows); y++) {
      for (let x = cx * cols; x < Math.min(width, (cx + 1) * cols); x++) {
        const cell = this.world.getCell(x, y);
        if (!cell) continue;
        if (occupiedCell(cell) || markVisibleAt(cell.updatedAt, now)) rowsOut.push(this.cellRow(cell, now));
      }
    }
    const frame = ['r', this.epoch, index, chunk.seq, 1, this.tickNo, now, rowsOut,
      [...chunk.members.values()].map(peer => this.peerRow(peer, true)), [], []];
    this.record('regions.snapshot_built');
    chunk.snapshot = Buffer.from(encodeFrame(frame, width, this.geometry));
    return chunk.snapshot;
  }

  /** (Re)compute a socket's chunk set. Returns frames the caller must deliver now. */
  subscribe(socket, actor, { charge } = {}) {
    let sub = this.subs.get(socket);
    if (!sub) this.subs.set(socket, sub = { socket, actor, chunks: new Set() });
    const rect = this.rectangleOf(actor);
    const next = chunksIn(rect, this.world.width, this.world.height, this.geometry);
    if (sub.chunks.size) {
      // Hysteresis: keep a chunk just left until the view is half a chunk past it,
      // so walking back and forth across a boundary does not refetch snapshots.
      const mx = this.geometry.cols / 2, my = this.geometry.rows / 2;
      const keep = chunksIn({ x: rect.x - mx, y: rect.y - my, cols: rect.cols + 2 * mx, rows: rect.rows + 2 * my },
        this.world.width, this.world.height, this.geometry);
      for (const index of sub.chunks) if (keep.has(index)) next.add(index);
    }
    const added = [...next].filter(index => !sub.chunks.has(index));
    const removed = [...sub.chunks].filter(index => !next.has(index));
    // The client recentres its observed rectangle on its own cursor, so only a
    // new chunk set or a new view size needs to be announced.
    const resized = sub.cols !== rect.cols || sub.rows !== rect.rows;
    sub.cols = rect.cols; sub.rows = rect.rows;
    if (!added.length && !removed.length) return { changed: resized, rect, list: [...next], added };
    // Equal limits for every participant: newly observed area is charged.
    if (charge) charge(added.length * this.geometry.cols * this.geometry.rows);
    for (const index of removed) this.chunks.get(index)?.subs.delete(sub);
    for (const index of added) this.chunk(index).subs.add(sub);
    sub.chunks = next;
    return { changed: true, rect, list: [...next], added };
  }
  unsubscribe(socket) {
    const sub = this.subs.get(socket);
    if (!sub) return;
    for (const index of sub.chunks) this.chunks.get(index)?.subs.delete(sub);
    this.subs.delete(socket);
  }

  tick() {
    // Subscribers of a previous epoch are re-sent snapshots by the resize path.
    if (this.ensureEpoch()) return;
    if (!this.dirty.size) return;
    const started = performance.now();
    this.tickNo++;
    const now = this.world.now();
    const perSocket = new Map();
    let frames = 0, frameBytes = 0;
    const width = this.world.width;
    for (const chunk of this.dirty) {
      chunk.seq++; chunk.snapshot = null;
      const cells = [...chunk.cells.values()].map(cell => this.cellRow(cell, now));
      const peers = [...chunk.dirtyPeers].map(id => chunk.members.get(id)).filter(Boolean).map(peer => this.peerRow(peer, chunk.announce.has(peer.id)));
      const frame = ['r', this.epoch, chunk.index, chunk.seq, 0, this.tickNo, now, cells, peers, [...chunk.gone], [...chunk.jumps], [...chunk.hearts]];
      chunk.cells.clear(); chunk.dirtyPeers.clear(); chunk.announce.clear(); chunk.gone.clear(); chunk.jumps.clear(); chunk.hearts.clear();
      if (!chunk.subs.size) continue;
      // Encoded once; every subscriber receives the same bytes.
      const prefixed = prefixFrame(encodeFrame(frame, width, this.geometry));
      frames++; frameBytes += prefixed.length;
      for (const sub of chunk.subs) {
        let list = perSocket.get(sub);
        if (!list) perSocket.set(sub, list = []);
        list.push(prefixed);
      }
    }
    this.dirty.clear();
    let deliveries = 0;
    // One message per socket per tick: all of its changed chunks, in order.
    for (const [sub, list] of perSocket) { this.write(sub.socket, encodeBatch(list)); deliveries += list.length; }
    this.record('regions.tick_ms', performance.now() - started);
    this.record('regions.frames', frames);
    this.record('regions.frame_bytes', frameBytes);
    this.record('regions.deliveries', deliveries);
  }
}
