// The world owns versions and complete character spans. This policy only
// proposes meals. Never accept a coordinate or a character from a witness.
import { cellKey, wrap } from '../shared/world.js';
import { cellChart, chartCell } from '../shared/geography.js';
import { contains } from './visibility.js';

export const DAY = 86400000, REST = 720000;
export function offset(a, b, span) { return wrap(a-b+span/2,span)-span/2; }
export function closeTo(a,b,world,cols=24,rows=12) {
  return Math.abs(offset(a.x,b.x,world.width))<=cols && Math.abs(offset(a.y,b.y,world.height))<=rows;
}
export const chooseKind = r => r<.45 ? 'silk' : r<.8 ? 'bloom' : 'lens';
export function appetite(random) {
  const r = random();
  return r < .2 ? 8+Math.floor(random()*4) : r < .85 ? 14+Math.floor(random()*6) : 21+Math.floor(random()*7);
}
export function allowance(stock,peak,used) {
  return Math.max(0,Math.min(Math.floor(stock/3), Math.floor(peak*2/5)-used));
}
export function chance(first,seconds=1) {
  return -Math.expm1(-seconds/(first ? 240 : 1920));
}
export function onGlass(eye,cell,world) {
  const w = cell.width===2 ? 1 : 0;
  const fits=box=>contains(box,cell.x,cell.y,world) && (!w || contains(box,wrap(cell.x+1,world.width),cell.y,world));
  return fits(eye.rect) && fits(eye.view);
}

function present(cell) { return cell?.width && cell.text.trim(); }
export function edible(world,ref,time,writers) {
  const cell = world.getCell(ref.x,ref.y);
  if (!present(cell) || cell.version!==ref.version || cell.width!==ref.width ||
      !(cell.updatedAt<=time-65000)) return false; // time markers can predate a write by 5 s
  if (cell.width===2) {
    const tail = world.getCell(cell.x+1,cell.y);
    if (tail?.width!==0 || tail.leadX!==cell.x || tail.version!==cell.version ||
        tail.author!==cell.author || tail.group!==cell.group) return false;
  }
  return !writers.some(peer=>closeTo(cell,peer,world,14,0));
}

// Journal the visit with the same flush as its deletions. Only the site,
// timing and counts survive (no cursor identity or copy of the inscription).
export class FeedingGrounds {
  constructor(world) {
    this.world=world;
    world.db.exec('CREATE TABLE IF NOT EXISTS scavenger_meals (id TEXT PRIMARY KEY, at INTEGER, u REAL, v REAL, stock INTEGER, eaten INTEGER)');
    const now=world.now();
    this.rows=world.db.prepare('SELECT * FROM scavenger_meals WHERE at>? ORDER BY at').all(now-DAY);
    this.prune(now);
  }
  prune(now) {
    this.rows=this.rows.filter(row=>row.at>now-DAY);
    this.world.enqueue(()=>this.world.statement('DELETE FROM scavenger_meals WHERE at<=?').run(now-DAY));
    this.nextPrune=now+3600000;
  }
  site(point,now,{repeat=false}={}) {
    const world=this.world;
    if (now>=this.nextPrune) this.prune(now);
    // Stick to the same neighbourhood across small pans, wrapping and
    // geographic resizes. Charge overlapping recent meals conservatively.
    let center=point, peak=0, used=0;
    const recent=[];
    for (let i=this.rows.length-1;i>=0;i--) {
      const row=this.rows[i];
      // A cancelled or unwitnessed meal cannot put the site to sleep.
      if (row.at<=now-DAY || !row.eaten) continue;
      if (row.epoch!==world.epoch) {
        row.center=chartCell(row.u,row.v,world);
        row.epoch=world.epoch;
      }
      if (!closeTo(point,row.center,world,48,24)) continue;
      if (closeTo(point,row.center,world) && center===point) center=row.center;
      recent.push(row);
    }
    for (const row of recent) {
      if (!closeTo(center,row.center,world,47,23)) continue;
      if (!repeat && row.at>now-REST) return null;
      used+=row.eaten;
      if (closeTo(center,row.center,world)) peak=Math.max(peak,row.stock);
    }
    return {center,peak,used};
  }
  open(id,center,stock,now) {
    const {x:u,y:v}=cellChart(center.x,center.y,this.world);
    const row={id,at:now,u,v,stock,eaten:0};
    this.rows.push(row);
    this.world.enqueue(()=>this.world.statement('INSERT INTO scavenger_meals VALUES (?,?,?,?,?,0)').run(id,now,u,v,stock));
    return row;
  }
  debit(row,n) {
    row.eaten+=n;
    this.world.enqueue(()=>this.world.statement('UPDATE scavenger_meals SET eaten=eaten+? WHERE id=?').run(n,row.id));
  }
}

function visibleTo(eyes,cell,world) { return eyes.filter(eye=>onGlass(eye,cell,world)); }
export function pantry(world,site,eyes,writers,time) {
  const choices=[];
  let stock=0;
  const {center}=site;
  const cols=Math.min(48,world.width), rows=Math.min(24,world.height);
  for (let dy=0;dy<rows;dy++) for (let dx=0;dx<cols;dx++) {
    const x=center.x+dx-Math.floor(cols/2), y=center.y+dy-Math.floor(rows/2);
    const cell=world.getCell(x,y);
    if (!cell || !edible(world,cell,time,writers)) continue;
    stock++;
    const witnesses=visibleTo(eyes,cell,world);
    if (!witnesses.length) continue;
    const glyph=world.weathering?.policy?.at(cell.x,cell.y);
    const lone=!present(world.getCell(x-1,y)) && !present(world.getCell(x+cell.width,y));
    const weight=(1+Math.min(9,glyph?.r||0)*.08)*(glyph?.h ? .5 : 1)*(lone ? 1.3 : 1);
    choices.push({x:cell.x,y:cell.y,width:cell.width,version:cell.version,weight});
  }
  return {stock,choices,limit:allowance(stock,Math.max(stock,site.peak),site.used)};
}

export function blankPair(world,x,y) {
  const a=world.getCell(x,y),b=world.getCell(x+1,y);
  return !a?.text && a?.width!==0 && !b?.text && b?.width!==0;
}

// When the rehearsal link opens over an empty sea, give it temporary paper
// letters. These are never World cells, never saved or offered to real visits.
export function sampleLetters(world,eye) {
  const {rect}=eye, samples=[];
  const w=Math.min(6,Math.floor(rect.cols/2));
  for (const [row,word] of [[.37,'바람이분다'],[.62,'별사탕세알']]) {
    const y=wrap(rect.y+Math.floor(rect.rows*row),world.height);
    for (const [i,text] of [...word].slice(0,w).entries()) {
      const x=wrap(rect.x+Math.floor(rect.cols/2)-w+2*i,world.width);
      if (!blankPair(world,x,y)) continue;
      samples.push({x,y,width:2,version:0,sample:text,weight:1});
    }
  }
  return samples;
}
export function nextBite(world,trip,eyes,writers,now,random) {
  const {kind,left,choices,to}=trip;
  let best,score=Infinity;
  const available=new Map();
  for (const ref of choices) {
    if (ref.sample ? !trip.preview || !blankPair(world,ref.x,ref.y)
        : !edible(world,ref,now,writers)) continue;
    const seen=visibleTo(eyes,ref,world);
    if (!seen.length) continue;
    available.set(cellKey(ref.x,ref.y),ref);
    const dx=offset(ref.x,to.x,world.width),dy=offset(ref.y,to.y,world.height);
    const distance=Math.hypot(dx,dy*2.6);
    const nearHand=seen.some(e=>closeTo(ref,e.actor.peer,world,3,1));
    const weight=ref.weight*(seen.length>1?2:1)*(nearHand ? .45 : 1)/(1+(distance/10)**2);
    const cost=-Math.log(1-random())/weight;
    if (cost<score) {best=ref;score=cost;}
  }
  if (!best) return [];
  const group=[best];
  let viewers=visibleTo(eyes,best,world);
  const count=Math.min(left,kind==='silk'?1:kind==='bloom'?2+Math.floor(random()*3):1+Math.floor(random()*3));
  const take=ref=>{
    if (!ref || group.includes(ref)) return false;
    const common=visibleTo(viewers,ref,world);
    if (!common.length) return false;
    viewers=common;group.push(ref);return true;
  };
  if (kind==='bloom') {
    // Snap up a single contiguous strip, extending either end across a seam.
    let a=best,b=best;
    while (group.length<count) {
      const next=available.get(cellKey(wrap(b.x+b.width,world.width),b.y));
      if (take(next)) { b=next; continue; }
      const prev=available.get(cellKey(wrap(a.x-1,world.width),a.y)) ?? available.get(cellKey(wrap(a.x-2,world.width),a.y));
      if (prev && wrap(prev.x+prev.width,world.width)===a.x && take(prev)) a=prev;
      else break;
    }
  } else if (kind==='lens') {
    for (const ref of available.values()) {
      if (group.length>=count) break;
      if (closeTo(ref,best,world,4,1)) take(ref);
    }
  }
  return group;
}
