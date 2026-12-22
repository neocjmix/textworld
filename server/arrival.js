import { wrap, occupiedCell } from '../shared/world.js';

// Only an initial imprecise arrival may look for breathing room. Explicit
// addresses, edits and the return button never use this function. No claim
// or reservation persists after choosing a cell.
export function arrival(world, target, nearby) {
  const blocked = new Set();
  const {width,height}=world;
  for (const peer of nearby) {
    const dx=wrap(peer.x-target.x+width/2,width)-width/2;
    if (Math.abs(dx)<11) blocked.add(peer.y);
  }
  let best=target, score=0;
  for (const d of [0,1,-1,2,-2,3,-3,4,-4]) {
    const y = wrap(target.y+d,height);
    if (blocked.has(y)) continue;
    let room=0;
    while (room<12 && !occupiedCell(world.getCell(target.x+room,y))) room++;
    if (!d && room>=8) return target;
    if (room>=2 && room>score) {
      best={x:target.x,y};
      score=room;
      if (room===12) break;
    }
  }
  return best;
}
