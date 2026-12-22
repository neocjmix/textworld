import { inkHint } from '../shared/ink-address.js';
import { wrap, cellKey } from '../shared/world.js';

// Frame the ink once on opening a shared place. The cursor itself stays
// put. A later edit or a visitor walking past must never move the camera.
export function sharedExtent(cursor,world,cells,link) {
  if (inkHint(cursor,world,cells,link.old)!==link.hint) return;
  let right=0;
  const written=i=>{
    const c=cells.get(cellKey(wrap(cursor.x+i,world.width),cursor.y));
    return c && (c.width===0 || !!c.text?.trim());
  };
  if (!link.after) while (right<Math.min(64,world.width-2)) {
    if (written(right+1)) right++;
    else if (written(right+2)) right+=2;
    else break;
  }
  return {left:link.span,right};
}

export const sharedMargin=cols=>Math.min(22,.31*cols);
export function sharedShift(extent,cols) {
  if (!extent) return 0;
  const room=Math.max(1,cols/2-2), max=sharedMargin(cols);
  const shift=Math.max(0,extent.left-room)-Math.max(0,extent.right-room);
  return Math.max(-max,Math.min(max,shift));
}
