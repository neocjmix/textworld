import {cellKey, occupiedCell} from '../shared/world.js';
import {EXPIRY_AGE_MS} from '../shared/freshness.js';

const key = c => cellKey(c.x,c.y);
const maxColumns = 2 * 512; // CursorInput's bounded writing path, including wide characters.

function count(map, id, delta) {
  const n = (map.get(id) || 0) + delta;
  if (n) map.set(id,n);
  else map.delete(id);
}

// Never serialized into a peer snapshot. Only a successful edit can update
// this ledger. A slot remembers the actual cell issued by the last commit,
// including blank collateral cells when a narrow key displaced a wide glyph.
export class CorrectionTrail {
  constructor(world) {
    this.world = world;
    this.slots = new Map();
    world.coveredVersions ??= new Map();
    world.coveredAuthors ??= new Map();
  }
  hold(original, delta) {
    if (!original) return;
    const head = original.span[0];
    count(this.world.coveredVersions,head.version,delta);
    count(this.world.coveredAuthors,head.author,delta);
  }
  forget(k) {
    this.hold(this.slots.get(k)?.original,-1);
    this.slots.delete(k);
  }
  reset() {
    for (const k of this.slots.keys()) this.forget(k);
  }
  capture(cell) {
    if (!occupiedCell(cell)) return;
    const span = this.world.spanAt(cell.x,cell.y);
    const head = span[0];
    if (!head?.width || head.width !== span.length) return;
    const glyph = this.world.weathering?.policy.at(head.x,head.y);
    if (this.world.weathering?.active && head.text.trim() && glyph?.version !== head.version) return;
    return {span, glyph};
  }
  alive({span,glyph}) {
    const w = this.world.weathering;
    const ttl = w?.active && glyph?.source === 'public' ? w.config.backstopMs : EXPIRY_AGE_MS;
    return this.world.now() - span[0].updatedAt < ttl;
  }
  commit(changes, context, backward) {
    const world = this.world;
    const captures = new Map();
    const edits = new Map(), originals = new Map(), candidates = new Set();
    for (const cell of changes) {
      const k = key(cell), current = world.cells.get(k), slot = this.slots.get(k);
      const ours = slot && slot.expected === current;
      // The current glyph can be wider than the one we typed. A backward
      // range must never clear even one column of somebody else's replacement.
      if (backward && !ours) {
        // Delete or a remap can drop recovery while leaving the native
        // caret trail intact. Plain deletion of our own ink still works.
        if (current?.author === context.author) edits.set(k,cell);
        continue;
      }
      edits.set(k,cell);
      let original = ours ? slot.original : captures.get(k);
      if (!ours && !original && occupiedCell(current)) {
        original = this.capture(current);
        if (original) for (const part of original.span) captures.set(key(part),original);
      }
      originals.set(k,original);
      if (backward && original) candidates.add(original);
    }
    const restored = new Map();
    for (const original of candidates) {
      if (!this.alive(original)) continue;
      // A former two-column character may now be covered by two independent
      // typed keys. Wait for BOTH, including across the horizontal seam.
      if (!original.span.every(old => {
        const k = key(old), slot = this.slots.get(k);
        return slot?.original === original && slot.expected === world.cells.get(k)
          && !occupiedCell(edits.get(k) ?? slot.expected);
      })) continue;
      for (const old of original.span) {
        edits.set(key(old),old);
        restored.set(old,original.glyph);
      }
    }
    if (!edits.size) return {cells:[],cursor:context.cursor,epoch:world.epoch};
    const result = world.commit([...edits.values()],{...context,restored});
    for (const cell of result.cells) {
      const k = key(cell);
      this.forget(k);
      if (cell.version !== result.seq) continue;
      const original = originals.get(k);
      if (!occupiedCell(cell) && !original) continue;
      this.hold(original,1);
      this.slots.set(k,{expected:cell,original});
    }
    while (this.slots.size > maxColumns) this.forget(this.slots.keys().next().value);
    return result;
  }
}
