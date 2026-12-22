// A two-reader encounter with a few scattered words already on the paper.
// Compare invitations, not response rates. No sockets or production data.
import assert from 'node:assert/strict';
import {Invitations} from '../server/invitations.js';
import {arrival} from '../server/arrival.js';
import {cellKey,writePlan} from '../shared/world.js';
const area={x0:3450,y0:370,x1:3540,y1:458};
const center={x:3492,y:399};
const w={width:4096,height:2048,now:()=>3600000,cells:new Map(),
  getCell(x,y){return this.cells.get(cellKey(x,y));}};
function measure(streets,when) {
  let offered=0,above=0,below=0,total=0;
  for(let mx=-12;mx<=12;mx++)for(let my=-6;my<=6;my++) {
    w.cells.clear();
    const targets=[center,{x:center.x+mx,y:center.y+my}];
    for (const [i,[x,y,text]] of streets.entries()) {
      for(const c of writePlan(text,center.x+x,center.y+y,w).cells)
        w.cells.set(cellKey(c.x,c.y),{...c,width:c.width??1,updatedAt:when,version:i+1,author:'first',group:'first:input:'+i});
    }
    const arrivals=[];
    for(const target of targets) arrivals.push(arrival(w,target,arrivals));
    if (Math.abs(arrivals[0].x-arrivals[1].x)>8 || Math.abs(arrivals[0].y-arrivals[1].y)>3)continue;
    const people=arrivals.map((p,i)=>({horizon:true,settledAt:3580000,peer:{...p,id:'guest'+i}}));
    const offer=new Invitations(w,()=>.85).choose(people,area);
    total++;
    if (!offer) continue;
    assert.ok(offer.other && offer.spot.label);
    const {x,y,text}=offer.spot;
    if (y<Math.min(...arrivals.map(p=>p.y))) above++;
    if (y>Math.max(...arrivals.map(p=>p.y))) below++;
    for(const c of writePlan(text,x,y,w).cells) {
      assert.ok(!w.getCell(c.x,c.y));
      for(const p of arrivals) assert.ok(c.y!==p.y);
    }
    offered++;
  }
  return {total,offered,above,below};
}
const old=[[-9,-3,'꽃 집 나무'],[-9,0,'나무 꽃 집']];
for(const [name,words,at] of [
  ['empty',[],0],
  ['two rows',old,0],
  ['tight',[...old,[-6,4,'집 꽃'],[3,-7,'나무'],[1,7,'나무']],0],
  ['new',old,3599000],
  ['question',[[-4,-2,'잘 지냈어?']],0]
]) console.log(name,measure(words,at));
