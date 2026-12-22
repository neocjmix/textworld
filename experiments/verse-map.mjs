// Forced changes of scale on an isolated map. This is a geometry test,
// not the real wait for a cold district to start retreating.
import {strict as assert} from 'node:assert';
import {setImmediate as yieldNow} from 'node:timers/promises';
import {World} from '../server/world.js';
import {gpsToCell,wrap} from '../shared/world.js';
import {attachWeathering} from '../server/weathering/runtime.js';
import {expire} from '../server/expiration.js';
import {readAcrostic} from '../server/acrostic.js';
import {browserInk,TraceIndex} from '../server/traces.js';
import {RegionalDensity,district} from '../server/regional-density.js';
import {reshapeRegion} from '../server/regional-resize.js';
import {shareAddress} from '../shared/ink-address.js';
import {readAddress} from '../shared/geography.js';
import {inkArrival} from '../server/arrival.js';
let now=1e9;
const w=new World({width:4143,height:2095,now:()=>now});
w.geography=[[3488,416,17,17],[3552,416,30,30]];
w.projection=1;
const rt=attachWeathering(w);
rt.automaticAuthors.add('gm');
const seeds=['enter','paste','resident'];
const phrases=['리가 들려','도 창문을 열었어','다리던 비야'];
const key=district({x:3488,y:416});
const pages=[],results=new Map();
const put=(x,y,text,author)=>w.applyWrite({x,y,text,author,epoch:w.epoch,
  id:author+(author==='gm'?':invitation:verse:10:':':input:')+w.seq});
const tally=kind=>{
  if(!results.has(kind))results.set(kind,{kind,hinted:0,exact:0,near:0,cases:0,worst:0});
  return results.get(kind);
};
function make(point,kind) {
  const {x,y}=point;
  if (kind==='resident') put(x,wrap(y-1,w.height),'봇·처마 밑\n소\n나\n기','gm');
  else if (kind==='paste') put(x,y,'소\n나\n기','first');
  else for(const [i,c] of [...'소나기'].entries())put(x,wrap(y+i,w.height),c,'first');
  const places=phrases.map((s,i)=>{
    const tail=put(wrap(x+2,w.width),wrap(y+i,w.height),s,'writer'+i).cursor;
    const hash=new URLSearchParams(shareAddress(tail,w,w.cells));
    return {hash,tail};
  });
  pages.push({point,kind,places});
}
try {
  const seoul=gpsToCell(37.5665,126.978,w);
  seeds.forEach((kind,i)=>{
    make({x:seoul.x,y:seoul.y+i*8},kind);
    make({x:seoul.x-38,y:seoul.y-11+i*9},kind);
  });
  make({x:w.width-1,y:w.height-1},'seam');
  await yieldNow();
  const density=new RegionalDensity(w);
  const moves=[...Array(12).fill(8),...Array(12).fill(-8)];
  for (const delta of moves) {
    now+=361000;
    const move=await reshapeRegion(w,()=>[],density,{key,delta});
    assert.ok(move.changed);
    while(expire(w)) {}
    const traces=new TraceIndex(w);
    for(const page of pages) {
      const {kind,places}=page;
      const stat=tally(kind);
      page.point=move.mapping(page.point.x,page.point.y);
      const poem=readAcrostic(w,w.getCell(page.point.x,page.point.y),browserInk);
      assert.ok(poem?.rows.every(Boolean) && poem.hands===(kind==='resident'?3:4));
      for (const p of places) {
        const {hash}=p;
        p.tail=move.cursorMapping(p.tail);
        const place=readAddress(hash,w);
        const actual=inkArrival(w,place,hash.get('ink'),traces);
        const dx=Math.abs(wrap(actual.x-p.tail.x+w.width/2,w.width)-w.width/2);
        const dy=Math.abs(wrap(actual.y-p.tail.y+w.height/2,w.height)-w.height/2);
        stat.cases++;
        if(hash.has('ink'))stat.hinted++;
        if(!dx && !dy)stat.exact++;
        if(dx<18 && dy<10)stat.near++;
        stat.worst=Math.max(stat.worst,Math.hypot(dx,dy));
      }
    }
  }
  console.table([...results.values()].map(r=>({...r,worst:+r.worst.toFixed(2)})));
  console.log(pages.length,'intact verses over',moves.length,'changes','at projection',w.projection);
  for(const r of results.values())assert.equal(r.exact,r.cases,r.kind);
} finally {w.close();}
