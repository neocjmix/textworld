import { cellKey, wrap } from './world.js';
import { addressOf } from './geography.js';

// A place and the rigid line on it can move differently during a resize.
// Only the share button adds a hint. It contains two public cell revisions
// and a relative column, never an author, text, or a position history.
const reach=64;
const ink=c=>c && (c.width===0 || !!c.text?.trim());
export function inkHint(point,world,cells,epoch=world.epoch) {
  if (!Number.isSafeInteger(epoch) || epoch<1) return;
  const row=touchedLine(point,world,cells);
  if (row) return [epoch,row.head.version,row.touched.version,row.span,row.after].map(n=>n.toString(36)).join('.');
}

export function touchedLine(point,world,cells,allowSpace=false) {
  const at=i=>cells.get(cellKey(wrap(point.x-i,world.width),point.y));
  // Only a local acknowledgment may include a single trailing space.
  // Shared addresses still touch ink or the column immediately after it.
  const space=allowSpace && at(1)?.text===' ' && !ink(at(0)) ? at(1) : undefined;
  const after=ink(at(0)) ? 0 : space ? 2 : 1;
  const touched=at(after);
  if (!ink(touched) || after && (at(0)?.text || ink(at(-1)))) return;
  // Find the same two-column margin as the trace index. A short blank
  // between words and the second column of a wide glyph stay in the line.
  let span=after;
  while (span<=reach && span<world.width-2) {
    if (ink(at(span+1))) span++;
    else if (ink(at(span+2))) span+=2;
    else {
      const head=at(span);
      if (!head?.width || !Number.isSafeInteger(head.version) || head.version<1 ||
          !Number.isSafeInteger(touched.version) || touched.version<1) return;
      return {head,touched,span,after,space};
    }
  }
}

export function readInkHint(hint,epoch) {
  if (typeof hint!=='string' || hint.length>40 || !/^(?:[0-9a-z]{1,11}\.){3}[0-9a-z]{1,2}\.[01]$/.test(hint)) return;
  const [old,first,last,span,after]=hint.split('.').map(s=>parseInt(s,36));
  if (![old,first,last].every(n=>Number.isSafeInteger(n) && n>0) ||
      old>=epoch || span>reach || span<after) return;
  return {old,first,last,span,after};
}

export function shareAddress(point,world,cells) {
  const place=addressOf(point,world);
  const hint=cells && inkHint(point,world,cells);
  if (!hint) return place;
  // A pasted word can share a stamp across its three initials. A new
  // ending on exactly one line distinguishes it. Never guess when the
  // touched end itself occurs on several lines.
  const decoded=readInkHint(hint,world.epoch+1);
  if (!decoded) return place;
  const {last}=decoded;
  for (const c of cells.values()) {
    if (c.y!==point.y && ink(c) && c.version===last) return place;
  }
  return place+'&ink='+hint;
}
