import { cellKey, wrap } from '../shared/world.js';
import { chunkOf, REGION } from '../shared/regions.js';

// The WebSocket authority assigns these operation ids. Keep the distinction
// across restarts without sending an author token or storing another history.
export function browserInk(cell) {
  return !!cell?.author && cell.group?.startsWith(cell.author + ':input:') === true;
}
export const residentInk = cell => !!cell?.author && cell.group?.startsWith(cell.author + ':invitation:') === true;
export const terminal = cell => (cell?.text === '?' || cell?.text === '？' || cell?.text === '…') &&
  (browserInk(cell) || residentInk(cell));
// Ordinary keyboards often produce three full stops instead of U+2026.
export const ending = (c,world) => terminal(c) || c?.text==='.' && browserInk(c) && [1,2].every(dx=>{
  const prev=world.getCell(c.x-dx,c.y);
  return prev?.text==='.' && prev.author===c.author;
});
const ink = c => c && (c.width === 0 || !!c.text?.trim());
const packed = c => [c.x, c.y, c.version];

// Infer a spatial association, not the meaning of anyone's words. A question
// needs at least one glyph before its punctuation. Across a wrap or a CJK
// tail, measure gaps in columns, and allow an ordinary word space in a line.
export function readTrace(world, end) {
  const at = (dx, dy) => world.getCell(end.x + dx, end.y + dy);
  if (!ending(end,world) || ink(at(end.width,0)) && at(end.width,0).author === end.author) return null;
  let anchor = end, len = 0, gap = 0;
  for (let dx = 1; dx < Math.min(44, world.width); dx++) {
    const c = at(-dx, 0);
    if (!ink(c)) { if (++gap > 1) break; continue; }
    if (c.author !== end.author) break;
    gap = 0;
    if (c.width && !terminal(c) && c.text!=='.') { anchor = c; len = dx; }
  }
  if (!len) return null;
  const other = c => c?.width && c.text?.trim() && c.version > end.version && c.author !== end.author && browserInk(c);
  // If the author is still writing on this line, leave the line alone.
  let reply = null;
  for (let dx = end.width; dx <= end.width + 5; dx++) {
    const c = at(dx, 0);
    if (!ink(c)) continue;
    if (other(c)) reply = c;
    else if (c.author === end.author) return null;
    break;
  }
  for (let dy = 1; dy <= 2 && !reply; dy++) {
    for (let dx = -len - 3; dx <= Math.min(-len + 10, 2); dx++) {
      const c = at(dx, dy);
      if (other(c)) { reply = c; break; }
    }
  }
  return { anchor, end, reply, resident:residentInk(end), index:chunkOf(end.x,end.y,world.width) };
}

// Only punctuation is indexed. A mark disappears with its ink. Limit work on
// a crowded chunk, even if someone fills a whole rectangle with question marks.
export class TraceIndex {
  constructor(world) { this.world = world; this.reset(); }
  reset() {
    this.epoch = this.world.epoch;
    this.bins = new Map();
    this.changed(this.world.cells.values());
  }
  changed(cells) {
    const { world, bins } = this;
    for (const c of cells) {
      const index = chunkOf(c.x, c.y, world.width);
      const bin = bins.get(index);
      const possible=ending(c,world);
      if (!possible && !bin) continue;
      const key = cellKey(c.x, c.y);
      const entry = bin || new Map();
      entry.delete(key);
      if (possible) entry.set(key,c);
      if (entry.size) bins.set(index,entry); else bins.delete(index);
    }
  }
  sample() {
    if (this.epoch !== this.world.epoch) this.reset();
    const { world, bins } = this;
    if (!bins.size) return null;
    const rows = new Map();
    // Share the derived pairs between viewers, but send a mark's cell and
    // version only to a participant already subscribed to both endpoints.
    const inChunk = index => {
      if (rows.has(index)) return rows.get(index);
      const bin = bins.get(index);
      if (!bin) return [];
      const hits = [];
      for (const c of [...bin.values()].slice(-10).reverse()) {
        // A tombstone or replacement wins over a stale copy of the index.
        if (world.getCell(c.x,c.y)?.version !== c.version) continue;
        const t = readTrace(world,c);
        if (t) hits.push(t);
        if (hits.length === 2) break;
      }
      rows.set(index,hits);
      return hits;
    };
    return (actor, chunks) => {
      const close = [], distant = [], exchanges=[];
      const visible = c => chunks.has(chunkOf(c.x,c.y,world.width));
      for (const index of chunks) {
        for (const { anchor, end, reply, resident } of inChunk(index)) {
          if (!visible(anchor) || (reply && !visible(reply))) continue;
          close.push([packed(anchor), packed(end), reply && packed(reply), resident ? 1 : 0]);
        }
        if (close.length >= 10) break;
      }
      const { x, y, id } = actor.peer;
      const cols = Math.ceil(world.width / REGION.cols), rowsCount = Math.ceil(world.height / REGION.rows);
      const cx = Math.floor(x / REGION.cols), cy = Math.floor(y / REGION.rows);
      // Outside the observation: a coarse direction of ink. No phrase, name,
      // exact coordinate or version. Never signal your own question to you.
      for (let radius = 1; radius <= 2; radius++) for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx),Math.abs(dy)) !== radius || distant.length >= 3) continue;
        const k = wrap(cy + dy,rowsCount) * cols + wrap(cx + dx,cols);
        if (chunks.has(k) || !bins.has(k)) continue;
        const hits=inChunk(k);
        const t = hits.find(t => !t.reply && t.end.author !== id);
        if (t && !distant.some(d => d[0] === k)) distant.push([k, world.authorColorAt(t.end.author,t.end.version)]);
        else if (actor.horizon && !t && !exchanges.length) {
          // Anyone in the area can discover the colours of a recent human
          // exchange. Only the two coarse palette numbers leave the chunk.
          const pair=hits.find(t=>t.reply && !t.resident && t.reply.author!==id && world.now()-t.reply.updatedAt<45*60000);
          if (pair) exchanges.push([k,world.authorColorAt(pair.end.author,pair.end.version),
            world.authorColorAt(pair.reply.author,pair.reply.version)]);
        }
      }
      if (!distant.length) distant.push(...exchanges);
      return close.length || distant.length ? [close, distant] : null;
    };
  }
}
