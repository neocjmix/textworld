import { wrap, cellKey } from '../shared/world.js';

// The ray follows the nearest copy in each axis of the torus. Its angle is
// measured on the paper, whose rows are much taller than its columns.
const delta = (a, b, n) => wrap(a - b + n / 2, n) - n / 2;
export function project(point, world, camera, cell, size) {
  const cx = size.width / 2, cy = size.height / 2;
  const dx = delta(point.x + .5, camera.x + cx / cell.width, world.width) * cell.width;
  const dy = delta(point.y + .5, camera.y + cy / cell.height, world.height) * cell.height;
  return { x: cx + dx, y: cy + dy, dx, dy, inside: Math.abs(dx) < cx && Math.abs(dy) < cy };
}

// A point can be inside while most of the glyph is still below a rim or
// under the profile. Keep cursor projection exact. Only reading ink needs
// enough room for the printed character (including its wide second cell).
export function inkPoint(c,{world,camera,cell,size},holes) {
  const p=project(c,world,camera,cell,size);
  if (!c.width) return p;
  const left=p.x-.44*cell.width,right=p.x+(c.width-.56)*cell.width;
  const top=p.y-.38*cell.height,bottom=p.y+.38*cell.height;
  p.inside=left>=0 && right<=size.width && top>=0 && bottom<=size.height &&
    !holes.some(box=>left<box.right && right>box.left && top<box.bottom && bottom>box.top);
  // A word crossing the screen edge shows its own direction. Even
  // when it is too early to mark as read, let its ink replace the arrow.
  p.shows=p.inside || right>0 && left<size.width && bottom>0 && top<size.height &&
    !holes.some(b=>Math.max(0,left)>=b.left && Math.min(size.width,right)<=b.right &&
      Math.max(0,top)>=b.top && Math.min(size.height,bottom)<=b.bottom);
  return p;
}

// Clip the ray just short of a control or the rim, whichever it reaches first.
// The cap stays on its bearing even when the keyboard clips the map in half.
export function edgePosition({ dx, dy }, { width, height }, holes = [], rx = 17, ry = 17) {
  const cx = width / 2, cy = height / 2;
  if (cx <= rx || cy <= ry || !(dx || dy)) return null;
  let t = Math.min((cx - rx) / Math.abs(dx), (cy - ry) / Math.abs(dy));
  for (const box of holes) {
    const ax = box.left - rx - cx, bx = box.right + rx - cx;
    const ay = box.top - ry - cy, by = box.bottom + ry - cy;
    if (!dx && (ax > 0 || bx < 0) || !dy && (ay > 0 || by < 0)) continue;
    const tx = dx ? (dx > 0 ? ax : bx) / dx : -Infinity;
    const ty = dy ? (dy > 0 ? ay : by) / dy : -Infinity;
    const exitX = dx ? (dx > 0 ? bx : ax) / dx : Infinity;
    const exitY = dy ? (dy > 0 ? by : ay) / dy : Infinity;
    const entry = Math.max(tx, ty);
    if (entry >= 0 && entry < t && entry < Math.min(exitX, exitY)) t = entry;
  }
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

// A rectangle on the glass may cover a glyph head OR its wide continuation,
// including the neighbouring copy of a seam. Probe only the affected columns.
export function clearPaper({x,y}, rx, ry, {cells,cursor,cell,world,camera}) {
  if (!cells || !cell || !camera) return true;
  const x0=Math.floor(camera.x+(x-rx)/cell.width), x1=Math.floor(camera.x+(x+rx-.01)/cell.width);
  const y0=Math.floor(camera.y+(y-ry)/cell.height), y1=Math.floor(camera.y+(y+ry-.01)/cell.height);
  for (let row=y0;row<=y1;row++) for(let col=x0;col<=x1;col++) {
    const cx=wrap(col,world.width), cy=wrap(row,world.height);
    const c=cells.get(cellKey(cx,cy));
    if (cx===cursor?.x && cy===cursor?.y || c && (c.width===0 || c.text?.trim())) return false;
  }
  return true;
}

// A person's arrow keeps its heading. Slide its foot by at most 10.5 degrees
// within the same edge to miss a word. A fully inked edge gets a tiny tip.
export function clearBearing(p,state,holes,rx,ry,avoid=[]) {
  const {size}=state;
  const clear=q=>q && !avoid.some(other=>Math.abs(q.x-other.x)<Math.max(36, rx+(other.rx || 0)-18) && Math.abs(q.y-other.y)<27)
    && clearPaper(q,rx-3,ry-5,state);
  if (clear(p)) return p;
  const radius=Math.hypot(p.x-size.width/2,p.y-size.height/2);
  for (const amount of [14,-14,26,-26,31,-31]) {
    const k=amount/radius;
    if (Math.abs(k)>.18) continue;
    const angle=p.angle+k;
    const q=edgePosition({dx:Math.cos(angle),dy:Math.sin(angle)},size,holes,rx,ry);
    if (q && Math.hypot(q.x-p.x,q.y-p.y)<44 && clear(q)) return {...p,x:q.x,y:q.y};
  }
  return {...p,crowded:true};
}
