import { randomUUID } from 'node:crypto';
import { occupiedCell, writePlan } from '../shared/world.js';
import { browserInk, readTrace, residentInk, ending } from './traces.js';

// The resident leaves the real answer row empty. These are all short enough
// to read on one half of a phone screen and never address the visitor by name.
export const fragments = Object.freeze([
  '다음 역은…', '문 너머엔…', '여기 이름은?', '무슨 소리야?',
  '어제 잃어버린 건…', '오늘을 한 글자로?', '이 길의 끝엔…', '저쪽은 몇 시야?',
  '암호의 첫 글자는?', '빈칸 속에는…', '새벽 세 시에…', '오늘의 행운은…',
  '파도→도시→시…', '서울→울산→산…', '약속→속도→도…',
].map(line=>'봇·'+line));
const QUIET = 8500, PAUSE = 90000, DISTRICT = 15*60000;
const near = (a,b,x,y) => Math.abs(a.x-b.x)<=x && Math.abs(a.y-b.y)<=y;
const inside = (p,r) => r.has ? r.has(p) : p.x>=r.x0 && p.x<=r.x1 && p.y>=r.y0 && p.y<=r.y1;

function occupiedConversation(world, p, now) {
  for (let j=-10;j<=10;j++) for (let i=-26;i<=26;i++) {
    const c = world.getCell(p.x+i,p.y+j);
    if (!c || !c.width || !c.text?.trim()) continue;
    if (residentInk(c)) return true;
    // A fresh line, an existing call or an exchange has priority.
    if (browserInk(c) && (now-c.updatedAt<45000 || (ending(c,world) && readTrace(world,c)))) return true;
  }
  return false;
}

function space(world, p, area, text) {
  // Do not put even the start of a response over existing ink or its tail.
  for (let i=-1;i<10;i++) if (occupiedCell(world.getCell(p.x+i,p.y))) return null;
  const cols = writePlan(text,0,0,world).cursor.x;
  for (const dy of [-1,-2]) for (const dx of [-3,0,-5,-8,-10]) {
    const x=p.x+dx,y=p.y+dy;
    if (!inside({x,y},area) || !inside({x:x+cols,y},area)) continue;
    let clear=true;
    for (let i=-2;i<=cols;i++) {
      if (i>=0 && !inside({x:x+i,y},area) || occupiedCell(world.getCell(x+i,y))) { clear=false;break; }
    }
    if (clear) return {x,y,text};
  }
  return null;
}

export class Invitations {
  constructor(world,random=Math.random) {
    this.world=world;
    this.random=random;
    this.recent=[];
    this.met=new WeakSet();
    this.last=-Infinity;
    // No separate diary. The only surviving location is on the paper itself.
    const seen=new Set(), now=world.now();
    for (const c of world.cells.values()) {
      if (now-c.updatedAt>=DISTRICT || !residentInk(c) || seen.has(c.version)) continue;
      seen.add(c.version);
      this.last=Math.max(this.last,c.updatedAt);
      this.recent.push({x:c.x,y:c.y,at:c.updatedAt});
    }
  }
  remap(result) {
    this.recent=this.recent.flatMap(p=>{
      const q=result.mapping(p.x,p.y);
      return q ? [{...q,at:p.at}] : [];
    });
  }
  choose(visitors, area) {
    const now=this.world.now();
    if (now-this.last<PAUSE || !area || !visitors.length) return;
    this.recent=this.recent.filter(p=>now-p.at<DISTRICT);
    let best;
    // At most one bounded neighbourhood scan per decision even at capacity.
    for (const a of visitors) {
      if (this.met.has(a) || !inside(a.peer,area) || a.settledAt==null || now-a.settledAt<QUIET ||
          now-(a.lastInkAt??-Infinity)<45000 || now<(a.nextListen??0)) continue;
      if (!best || best.settledAt>a.settledAt) best=a;
    }
    if (!best) return;
    best.nextListen=now+6000;
    const p=best.peer;
    if (visitors.some(a=>a!==best && near(a.peer,p,40,19))) return;
    if (this.recent.some(q=>near(q,p,31,14)) || occupiedConversation(this.world,p,now)) return;
    const text=fragments[Math.floor(this.random()*fragments.length)];
    const spot=space(this.world,p,area,text);
    if (spot) return {best,spot};
  }
  leave(actor,offer,publish,presence) {
    const {world}=this, {spot,best}=offer;
    const {x,y,text}=spot;
    // Revalidate immediately before the normal movement and write budgets.
    if (best.closed || best.detached || !near(best.peer,spot,10,2)) return false;
    if (writePlan(text,x,y,world).cells.some(c=>occupiedCell(world.getCell(c.x,c.y)))) return false;
    actor.policy.acceptMove({x,y,epoch:world.epoch});
    // Give the bot a contrasting ink when both picked the same colour.
    // The existing history keeps the previous lines' colours unchanged.
    if (actor.peer.color != null && actor.peer.color===best.peer.color) {
      actor.palette=actor.peer.color===11 || actor.peer.color===0 ? 6 : 11;
      actor.peer.color=world.setAuthorPalette(actor.peer.id,actor.palette);
    }
    actor.writing.reset(actor.peer);
    let result;
    try {
      result=actor.policy.acceptWrite({x,y,text,layout:2,id:actor.peer.id+':invitation:'+randomUUID(),epoch:world.epoch});
    } catch(error) { presence(actor);throw error; }
    actor.writing.reset(actor.peer);
    this.met.add(best);
    this.last=world.now();
    this.recent.push({x,y,at:this.last});
    publish(result,actor);
    return true;
  }
}

// Only ordinary automatic actions yield. Explicit operator commands, previews
// and manual control continue to follow the published GM configuration.
export function givesRoom(action, peer, visitors) {
  if (!visitors.some(a=>near(a.peer,peer,38,18))) return false;
  return action.sequence.some(s=>['choose','type','special','erase','backspace'].includes(s.type));
}
