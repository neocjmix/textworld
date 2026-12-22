import {cellKey,occupiedCell,wrap} from '../shared/world.js';
import {chunkOf} from '../shared/regions.js';
import {project,inkPoint,clearPaper} from './paper-projection.js';

// One hollow paper dot, directly under a line someone else left. No
// scrolling to hidden destinations or writing into unknown/occupied rows.
const near=(a,b,n)=>wrap(a-b+n/2,n)-n/2;
export function freeRow({world,cells,regions,peers,selfId,cursor},to) {
  if (cursor.x===to.x && cursor.y===to.y) return false;
  for(let i=-2;i<12;i++) {
    const x=wrap(to.x+i,world.width);
    const chunk=regions.chunks.get(chunkOf(x,to.y,world.width));
    if(!chunk || chunk.seq<0 || occupiedCell(cells.get(cellKey(x,to.y))))return false;
  }
  for(const p of peers.values()) {
    if(p.id===selfId || p.y!==to.y) continue;
    const dx=near(p.x,to.x,world.width);
    if(dx>=-3 && dx<12)return false;
  }
  return true;
}

// The dock can sit right over the opening below a fully readable line.
// Move only the ink-coloured ring along that same empty row. A touch
// always starts at the original column, just as it does in open space.
function aroundDock(state,holes,hand,to,start,y,rx,ry) {
  const {world,cell,camera,size,peers,regions}=state;
  if (y<ry || y>size.height-ry) return;
  const free=x=>x>=rx && x<=size.width-rx &&
    (Math.abs(x-hand.x)>=rx || Math.abs(y-hand.y)>=ry) &&
    !holes.some(b=>x+rx>b.left && x-rx<b.right && y+ry>b.top && y-ry<b.bottom);
  if (free(start)) return start;
  // A reader has already found their own hand. Don't move a prompt
  // to the side of that hand or over another cursor.
  if (Math.abs(start-hand.x)<rx && Math.abs(y-hand.y)<ry) return;
  const candidates=[rx,size.width-rx];
  for (const b of holes) {
    if (y+ry>b.top && y-ry<b.bottom) candidates.push(b.right+rx,b.left-rx);
  }
  const max=Math.min(36,cell.width*4);
  for (const x of candidates.sort((a,b)=>Math.abs(a-start)-Math.abs(b-start))) {
    if (Math.abs(x-start)>max || !free(x) || !clearPaper({x,y},rx,ry,state)) continue;
    const col=a=>wrap(Math.floor(camera.x+a/cell.width),world.width);
    const known=a=>regions.chunks.get(chunkOf(col(a),to.y,world.width))?.seq>=0;
    if (!known(x-rx) || !known(x+rx)) continue;
    let busy=false;
    for (const p of peers.values()) {
      if (p.y===to.y && Math.abs(near(p.x,col(x),world.width))*cell.width<rx+cell.width) busy=true;
    }
    if (!busy) return x;
  }
}

export function nextDot(state,data,memory,holes,find,color,previous) {
  const {world,cell,size,camera,cursor}=state;
  if(!data || !state.readyForReply || cell.height<20) return;
  const [questions,,groups=[],,solo,others=[]]=data;
  const page=c=>project(c,world,camera,cell,size);
  const readable=c=>inkPoint(c,state,holes).inside;
  const hand=page(cursor);
  let best;
  function offer(first,last,priority=0) {
    if(!first || !last || memory.writtenHere(last.version))return;
    const line=page(last);
    if(!readable(first) || !readable(last) || Math.abs(near(last.x,first.x,world.width))>3)return;
    const to={x:last.x,y:wrap(last.y+1,world.height)};
    const p=page(to);
    if(!p.inside || Math.abs(p.y-line.y-cell.height)>1)return;
    // Centre on the painted glyph, still addressing its first column.
    const start=p.x+(last.width-1)*cell.width/2, y=p.y;
    const rx=22,ry=Math.min(16,cell.height*.49);
    const x=aroundDock(state,holes,hand,to,start,y,rx,ry);
    if (x===undefined) return;
    // A nearby answer to a line I wrote gets four rows of preference.
    // Moving a little further can still put a different line in reach.
    // Keep the old opening over a near tie while the reader aims a finger.
    const held=previous?.from.version===last.version && previous.to.x===to.x && previous.to.y===to.y;
    const score=Math.hypot(x-hand.x,y-hand.y)-cell.height*(priority+(held?1:0));
    if(best && best.score<=score || !freeRow(state,to))return;
    best={to,epoch:world.epoch,score,x,y,rx,ry,shifted:x!==start,ink:color(last),from:last,
      key:[world.epoch,to.x,to.y,last.version].join('/'),
      // A place name alongside the ring can look like an answer. Leave
      // the start of that row clear, without enlarging the tap target.
      box:{left:Math.min(x-rx,p.x-cell.width/2),right:Math.max(x+rx,p.x+11.5*cell.width),
        top:y-ry,bottom:y+ry}};
  }
  for(const [rows] of groups) {
    const run=rows.map(c=>find(state,c));
    if(!run.every(Boolean))continue;
    // An old line can scroll behind a control as the paper fills up.
    // Require the final exchange on glass, still validating every stamp.
    offer(run.at(-2),run.at(-1),run.some(c=>memory.writtenHere(c.version))?4:0);
  }
  for(const [start,end,answer,resident] of questions) {
    const a=find(state,start),z=find(state,end);
    if(!a || !z || !readable(z))continue;
    const b=answer?find(state,answer):a;
    if(answer && (!b || wrap(b.y-a.y,world.height)!==1))continue;
    offer(a,b,answer && memory.writtenHere(z.version)?4:resident?-size.height/cell.height:0);
  }
  for (const entry of solo ? [solo,...others] : []) {
    const [a,z]=[find(state,entry[0]),find(state,entry[1])];
    // A live offer ends as soon as the writer's hand leaves the line,
    // including the interval before the next neighbourhood update.
    const live=entry[2];
    if(z && readable(z) && (!live || [...state.peers.values()].some(p=>p.id!==state.selfId &&
        p.y===z.y && p.x===wrap(z.x+z.width,world.width))))offer(a,a,live?1:0);
  }
  if(best) best.holes=holes;
  return best;
}

export function hitDot(target,host,event) {
  if(!target) return;
  const r=host.getBoundingClientRect();
  if(Math.abs(event.clientX-r.left-target.x)<=target.rx && Math.abs(event.clientY-r.top-target.y)<=target.ry)
    return target;
}

export function confirmDot(touched,now,state) {
  if(!touched || touched.key!==now?.key || Math.hypot(now.x-touched.x,now.y-touched.y)>4 ||
    state.world.epoch!==now.epoch) return;
  const {from,to}=now;
  const source=state.cells.get(cellKey(from.x,from.y));
  if(source?.version!==from.version || !freeRow(state,to))return;
  // Offer only consecutive rows the reader already saw empty. No list of
  // destinations leaves the phone. A normal drag has no such preference.
  const {world,cell,size}=state;
  let room=0;
  for(const step of now.shifted ? [] : [1,2]) {
    const y=now.y+step*cell.height;
    const {x,rx,ry,holes}=now;
    if(y+ry>size.height || holes.some(r=>x+rx>r.left && x-rx<r.right && y+ry>r.top && y-ry<r.bottom))break;
    if(!freeRow(state,{x:to.x,y:wrap(to.y+step,world.height)}))break;
    room=step;
  }
  return {...to,reply:room?{version:source.version,room}:undefined};
}
