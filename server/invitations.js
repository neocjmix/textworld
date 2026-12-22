import { loneCall, underneath } from './lone-call.js';
import { randomUUID } from 'node:crypto';
import { occupiedCell, writePlan } from '../shared/world.js';
import { browserInk, readTrace, residentInk, ending } from './traces.js';

// The resident leaves the real answer row empty. These are all short enough
// to read on one half of a phone screen and never address the visitor by name.
export const fragments = Object.freeze([
  '다음 역은…', '문 너머엔…', '여기 이름은?', '무슨 소리야?',
  '어제 잃어버린 건…', '오늘을 한 글자로?', '이 길의 끝엔…', '저쪽은 몇 시야?',
  '우주선 이름은?', '빈칸 속에는…', '새벽 세 시에…', '오늘의 행운은…',
  '파도→도시→시…', '서울→울산→산…', '약속→속도→도…',
].map(line=>'봇·'+line));
// A short caption gives a setting and identifies the resident. All
// three continuations belong to visitors. No cell on the reader's own
// line is touched, even by a space at the beginning of a line.
export const paperWords = [
  ['처마 밑','소나기'], ['막차','밤바다'], ['언덕','자전거'], ['우표','손편지'],
].map(([title,word])=>['봇·'+title,...word].join('\n'));
const QUIET = 8500, TOGETHER = 14000, PAUSE = 90000, DISTRICT = 15*60000;
const near = (a,b,x,y) => Math.abs(a.x-b.x)<=x && Math.abs(a.y-b.y)<=y;
const inside = (p,r) => r.has ? r.has(p) : p.x>=r.x0 && p.x<=r.x1 && p.y>=r.y0 && p.y<=r.y1;

function occupiedConversation(world, p, now, call) {
  for (let j=-10;j<=10;j++) for (let i=-26;i<=26;i++) {
    const c = world.getCell(p.x+i,p.y+j);
    if (!c || !c.width || !c.text?.trim()) continue;
    if (residentInk(c)) return true;
    if (call && c.author===p.id && c.y===p.y && c.x>=call.x && c.x<p.x) continue;
    // A fresh line, an existing call or an exchange has priority.
    if (browserInk(c) && (c.author===p.id || now-c.updatedAt<45000 || (ending(c,world) && readTrace(world,c)))) return true;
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

function roomForWord(world,x,y) {
  // Reject even a single occupied or reserved continuation. Do not
  // wedge a new word into a column that is already being read.
  for (let dy=-1;dy<=4;dy++) for(let dx=-4;dx<19;dx++) {
    if (occupiedCell(world.getCell(x+dx,y+dy))) return false;
  }
  return true;
}
// A pair already sharing a small piece of paper gets the first word.
// If neither one has yet written and both hands stay still, the same
// vertical word can leave two different places to start. No assigned roles.
function waiting(a,now) {
  return a.horizon && !a.closed && !a.detached && !a.draining && a.lastInkAt==null &&
    a.settledAt!=null && now-a.settledAt>=TOGETHER && now-(a.sawOtherInkAt??-Infinity)>=45000;
}
// A name can occupy the row immediately below a hand. A word above
// both hands must keep the last blank line and its caption on the page.
function wordRows(p,second) {
  if (!second) return [p.y-4];
  return [p.y-4,second.y+2,p.y-5,second.y+3,p.y-6,second.y+4].filter(y=>
    second.y-y<=8 && y-p.y<=6);
}
function hangWord(world,p,area,text,second) {
  for (const y of wordRows(p,second)) for (const dx of [-5,-3,-7,-9]) {
    const x=p.x+dx;
    // One final Enter leaves the ordinary cursor below the three lines.
    // Otherwise its label covers a second opening while the bot waits.
    if (second && (Math.abs(x-second.x)<3 || Math.abs(x+2-second.x)>11)) continue;
    if (!roomForWord(world,x,y) || !inside({x,y:y+4},area) ||
        writePlan(text,x,y,world).cells.some(c=>!inside(c,area))) continue;
    const label=writePlan(text.split('\n')[0],0,0,world).cursor.x;
    return {x,y,text:text+'\n',label};
  }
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
          now<(a.nextListen??0)) continue;
      // A nearby human line already gave this reader a place to look.
      // Leave time for it to work before offering a separate starting line.
      if (now-(a.sawOtherInkAt??-Infinity)<2500 && now-a.settledAt<22000) continue;
      const since=now-(a.lastInkAt??-Infinity);
      if (since<45000 && (since<10000 || since>30000 || a.settledAt!==a.lastInkAt)) continue;
      if (!best || best.settledAt>a.settledAt) best=a;
    }
    if (!best) return;
    best.nextListen=now+6000;
    const p=best.peer;
    // Give another traveller a couple of sweeps to arrive. Only a
    // solitary greeting or a single quiet picture can then get a line.
    if (this.recent.some(q=>near(q,p,31,14))) return;
    let other;
    for (const a of visitors) if (a!==best && near(a.peer,p,72,36)) {
      if (other || !near(a.peer,p,8,3) || this.met.has(a) || !inside(a.peer,area) ||
          !waiting(a,now) || !waiting(best,now)) return;
      other=a;
    }
    if (other) {
      if (this.recent.some(q=>near(q,other.peer,31,14)) ||
          visitors.some(a=>a!==best && a!==other && near(a.peer,other.peer,72,36)) ||
          occupiedConversation(this.world,p,now) || occupiedConversation(this.world,other.peer,now)) return;
      const [top,bottom]=p.y<=other.peer.y ? [best,other] : [other,best];
      const text=paperWords[Math.floor(this.random()*paperWords.length)];
      const spot=hangWord(this.world,top.peer,area,text,bottom.peer);
      if (spot) return {best:top,other:bottom,spot};
      return;
    }
    const call=loneCall(this.world,best,now);
    if (!call && now-(best.lastInkAt??-Infinity)<45000) return;
    if (occupiedConversation(this.world,p,now,call)) return;
    if (call) {
      const spot=underneath(this.world,call,area,inside,this.random);
      if (spot) return {best,spot,call};
      return;
    }
    const roll=this.random();
    // Replace a small share of ordinary idle offers. A conversation, a
    // greeting, or a recently seen line always has priority over a game.
    if (roll>=5/6 && now-(best.sawOtherInkAt??-Infinity)>=45000 &&
        now-(best.lastInkAt??-Infinity)>=DISTRICT) {
      const i=Math.min(paperWords.length-1,Math.floor((6*roll-5)*paperWords.length));
      const spot=hangWord(this.world,p,area,paperWords[i]);
      if (spot) return {best,spot};
    }
    const text=fragments[Math.floor(this.random()*fragments.length)];
    const spot=space(this.world,p,area,text);
    if (spot) return {best,spot};
  }
  leave(actor,offer,publish,presence) {
    const {world}=this, {spot,best}=offer;
    const {x,y,text}=spot;
    // Revalidate immediately before the normal movement and write budgets.
    if (best.closed || best.detached || !near(best.peer,spot,offer.call?21:10,offer.other?6:spot.label?4:2)) return false;
    if (offer.other) {
      const other=offer.other, now=world.now();
      if (!waiting(best,now) || !waiting(other,now) || !near(best.peer,other.peer,8,3) ||
          other.peer.y<best.peer.y || occupiedConversation(world,best.peer,now) ||
          occupiedConversation(world,other.peer,now)) return false;
    }
    if (spot.label && (!wordRows(best.peer,offer.other?.peer).includes(y) || !roomForWord(world,x,y))) return false;
    if (offer.call) {
      const check=loneCall(world,best,world.now());
      if (check?.x!==offer.call.x || check.y!==offer.call.y || check.story!==offer.call.story ||
          occupiedConversation(world,best.peer,world.now(),check)) return false;
    }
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
      // Keep only the two spans, so a partial erasure breaks the stitch.
      // No visitor name, author id, quote or place is stored on the bot.
      const spans=spot.label ? 'verse:'+spot.label+':' : offer.call?'reply:'+(best.peer.x-x)+':'+writePlan(text,0,0,world).cursor.x+':':'';
      result=actor.policy.acceptWrite({x,y,text,layout:2,id:actor.peer.id+':invitation:'+spans+randomUUID(),epoch:world.epoch});
    } catch(error) { presence(actor);throw error; }
    actor.writing.reset(actor.peer);
    this.met.add(best);
    if (offer.other) this.met.add(offer.other);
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
