import { cellKey, wrap } from '../shared/world.js';
import { intersects } from './paint-damage.js';

// Prefer the name at the top of the caret. When two people share neighbouring
// lines their words win the space. Do not move the caret to make room.
export function namePlacement(peer, x, y, width, { cells, world, cell, size, cursor, taken }) {
  if (taken.length >= 36) return null;
  const left = Math.max(1, Math.min(size.width - width - 1, x));
  const reverse = Math.max(1, Math.min(size.width - width - 1, x + cell.width - width));
  for (const [px,py] of [[left,y-15],[left,y+cell.height+1],[reverse,y-15],[reverse,y+cell.height+1]]) {
    if (py < 0 || py + 14 > size.height) continue;
    const rect = { x:px-1, y:py-1, width:width+2, height:16 };
    if (taken.some(box => intersects(rect,box))) continue;
    let clear = true;
    const lx = Math.floor((px-x)/cell.width), rx = Math.floor((px+width-x-.1)/cell.width);
    const ty = Math.floor((py-y)/cell.height), by = Math.floor((py+14-y-.1)/cell.height);
    for (let j = ty; clear && j <= by; j++) for (let i = lx; i <= rx; i++) {
      const xx = wrap(peer.x + i,world.width), yy = wrap(peer.y + j,world.height);
      const c = cells.get(cellKey(xx,yy));
      if (xx === cursor.x && yy === cursor.y || c && (c.width === 0 || c.text?.trim())) { clear = false; break; }
    }
    if (clear) { taken.push(rect); return { px, py:py + 15, bounds:rect }; }
  }
  return null;
}
