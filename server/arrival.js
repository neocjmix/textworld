import { wrap, occupiedCell } from '../shared/world.js';
import { chunkOf } from '../shared/regions.js';
import { browserInk, residentInk } from './traces.js';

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
  // A third hand arriving after two adjacent lines should see a natural
  // opening below them, not have to reverse the reading order. A free GPS
  // address still wins. Do not follow a single sticker or a lone neighbour.
  const below=wrap(target.y+1,height);
  const line=y=>{
    for(let dx=-3;dx<=3;dx++) {
      const c=world.getCell(target.x+dx,y);
      if (!c?.width || !c.text?.trim()) continue;
      if (browserInk(c)) return 'visitor';
      if (residentInk(c)) return 'invitation';
    }
    return false;
  };
  const a=line(target.y), b=line(below);
  const continuing=blocked.has(target.y) && blocked.has(below) ||
    a && b && (a==='visitor' || b==='visitor');
  const order=continuing ? [0,1,2,3,4,-1,-2,-3,-4] : [0,1,-1,2,-2,3,-3,4,-4];
  let best=target, score=0;
  for (const d of order) {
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

// Only applies during an explicit tap on a visible reply dot. By the time
// this move reaches us another hand can have taken that exact start or
// already begun to write. Use only extra rows both ends can see as free.
// No locks or text operations. The active cursor is the sole occupant.
export function replyArrival(world,target,reply,nearby,chunks) {
  const {width,height}=world, {x,y}=target;
  const visible=(i,j)=>chunks?.has(chunkOf(wrap(i,width),wrap(j,height),width));
  if (![1,2].includes(reply?.room) || !Number.isSafeInteger(reply.version) || !visible(x,y-1)) return target;
  const from=world.getCell(x,y-1);
  if (from?.version!==reply.version || !from.width || !from.text.trim() ||
      !browserInk(from) && !residentInk(from)) return target;
  const taken=new Set();
  for(const p of nearby) {
    const dx=wrap(p.x-x+width/2,width)-width/2;
    if(dx>=-3 && dx<12 && visible(p.x,p.y))taken.add(p.y);
  }
  for(let i=0;i<=reply.room;i++) {
    const row=wrap(y+i,height);
    let busy=taken.has(row);
    for(let j=-2;j<12;j++) {
      if (!visible(x+j,row))return target;
      if (occupiedCell(world.getCell(x+j,row)))busy=true;
    }
    if(!busy)return i?{x,y:row}:target;
  }
  return target;
}
