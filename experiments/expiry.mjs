// Worst case for a synchronous cleanup call: an entire day's worth of
// resident turns with an intact exchange on both sides of every line.
// This is synthetic ink in memory. It never joins an online world.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {World} from '../server/world.js';
import {attachWeathering} from '../server/weathering/runtime.js';
import {expire, wallClockCandidates} from '../server/expiration.js';
import {EXPIRY_AGE_MS} from '../shared/freshness.js';
import {writePlan} from '../shared/world.js';

const quantile=(a,q)=>Number(a.toSorted((a,b)=>a-b)[Math.floor(q*(a.length-1))].toFixed(3));
const lines=942, runs=15;
let now=1e8;
const w=new World({width:4096,height:2048,now:()=>now});
const rt=attachWeathering(w,{config:{mode:'event',backstopMs:86400000,profile:{}}});
rt.automaticAuthors.add('gm');
const prompt='봇·그늘에 남은 건…';
const span=writePlan(prompt,0,0,w).cursor.x;
try {
  for(let i=0;i<lines;i++) {
    const x=40*(i%60)+16, y=Math.floor(i/60)*35+24;
    const add=(author,text,j)=>w.applyWrite({author,text,x,y:y+j,epoch:w.epoch,
      id:author+(j===1?':invitation:reply:4:'+span+':':':input:')+w.seq});
    add('a','나무',0); now+=11000;
    add('gm',prompt,1); now+=25000;
    add('b','반쯤 읽은 책',2); now+=54000;
  }
  await turn();
  now+=1000000;
  const prepare={};
  do {expire(w,()=>{},64,null,prepare);} while(prepare.from!=null);
  assert.equal([...w.cells.values()].filter(c=>c.text==='봇').length,lines);
  const cost=[],whole=[],parts=[],turns=[];
  for(let i=0;i<runs;i++) for(const split of [Boolean(i%2),!Boolean(i%2)]) {
    const sweep=split?{}:undefined;
    const count=parts.length;
    const start=performance.now();
    do {
      const at=performance.now();
      const items=wallClockCandidates(w,now-EXPIRY_AGE_MS-5000,rt.expiryQuery(),64,sweep);
      const elapsed=performance.now()-at;
      assert.equal(items.length,0);
      if(split)parts.push(elapsed);
      if(sweep?.from!=null)await turn();
    }while(sweep?.from!=null);
    (split?cost:whole).push(performance.now()-start);
    if(split)turns.push(parts.length-count);
  }
  console.log({lines,runs,wholeMedianMs:quantile(whole,.5),slicedMedianMs:quantile(cost,.5),
    slices:quantile(turns,.5),sliceP95Ms:quantile(parts,.95),sliceMaxMs:quantile(parts,1)});
} finally { w.close(); }
