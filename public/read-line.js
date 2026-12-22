import { cellKey, wrap } from '../shared/world.js';

// The wire has the first cell of the reply, not its words. Follow the
// locally loaded ink up to the same two-space break as on the server.
function visitLine({world,cells},head,visit) {
  let gap=0;
  for (let i=0; i<Math.min(44,world.width);) {
    const c=cells.get(cellKey(wrap(head.x+i,world.width),head.y));
    if (!c?.width || !c.text.trim()) {
      if (++gap>1) break;
      i++;
      continue;
    }
    if (visit(c,i)) return true;
    gap=0;
    i+=c.width;
  }
  return false;
}

// The visibility of a decoration is a poor test for reading. The cue may
// have no room among people. Check every printed cell, including holes in
// the middle. For a row wider than the glass, require a readable opening.
export function replyInView(state,head,onPage) {
  const {size,cell}=state;
  let firstMiss=Infinity,cols=0;
  visitLine(state,head,(c,i)=>{
    if (firstMiss===Infinity && !onPage(c).inside) firstMiss=i;
    cols=i+c.width;
  });
  if (firstMiss===Infinity) return true;
  const capacity=(size.width-12)/cell.width;
  return cols>capacity && firstMiss>=Math.max(2,Math.min(12,Math.floor(capacity/2)));
}

// One fragment is enough to find the rest. Reading the reply is a
// separate decision and still requires a legible line.
export function showsLine(state,head,onPage) {
  const p=onPage(head);
  if (p.shows) return true;
  const {size,cell}=state;
  if (p.x>size.width+cell.width || p.x< -46*cell.width ||
      p.y< -cell.height || p.y>size.height+cell.height) return false;
  return visitLine(state,head,c=>onPage(c).shows);
}
