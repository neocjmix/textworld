// Disposable file-backed SQLite, the regular hub and maintenance observers.
// No network listener. Traffic, including the final versions we compare, is
// generated here. A deliberate interleave is separate from paced writes.
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {setImmediate as yieldNow} from 'node:timers/promises';
import {createTextworld} from '../server/index.js';
import {World} from '../server/world.js';
import {reshapeRegion} from '../server/regional-resize.js';
import {district} from '../server/regional-density.js';
import {cellKey,wrap,occupiedCell} from '../shared/world.js';

// Include the post-swap weathering journal in measurements. These hooks
// only run in the disposable experiment process.
let samples=null;
if (process.env.PROFILE) {
  const {WeatheringRuntime}=await import('../server/weathering/runtime.js');
  const {TraceIndex}=await import('../server/traces.js');
  const {RegionalInk}=await import('../server/regional-density.js');
  for (const [cls,method] of [[World,'resize'],[World,'flush'],[TraceIndex,'reset'],[RegionalInk,'reset'],[WeatheringRuntime,'remap'],[WeatheringRuntime,'persist']]) {
    const fn=cls.prototype[method], name=cls.name+'.'+method;
    cls.prototype[method]=function(...args){
      const t=performance.now();
      try {return fn.apply(this,args);}
      finally { if (samples) samples[name]=(samples[name]||0)+performance.now()-t; }
    };
  }
}
const target=district({x:3492,y:399});
const runs=[];
const shots=process.env.SHOTS;
if(shots) await mkdir(shots,{recursive:true});
const pages=(process.env.INK||'1280,12800,51200').split(',').map(Number);
const speeds=(process.env.WRITES||'0,30,90,-1').split(',').map(Number);
for (const count of pages) for (const rate of speeds) {
  const root=await mkdtemp(join(tmpdir(),'busy-street-')), storagePath=join(root,'paper.db');
  const app=createTextworld({storagePath,metricsEnabled:false,gmToken:''});
  const w=app.world,epoch=w.epoch;
  let interval,closed=false;
  try {
    const put=(author,x,y,text)=>w.applyWrite({author,id:author+':input:'+(w.seq+1),x,y,text,epoch:w.epoch});
    for(let i=0;i<count/32;i++)put('writer'+(i%12),180+(i%64)*48,120+Math.floor(i/64)*11,'흐르는중'.repeat(4));
    put('a',3488,399,'무슨 색이야?');
    put('b',3488,400,'노을');
    w.flush();
    const prior=new Map(w.cells);
    let incoming=0,phase=0,slices=0,longest=0;
    const stroke=()=>{
      if(w.epoch!==epoch)return;
      const n=incoming++;
      const line=n%3===0?[3492+(n%5)*2,400]:n%3===1?[410+n%6,765]:[4095,1890-n%12];
      const update=put('participant'+n%4,...line,n%2?'파란':'밤');
      for(const c of update.cells) prior.set(cellKey(c.x,c.y),c);
    };
    const pause=async()=>{
      slices++;
      const t=performance.now();
      longest=Math.max(longest,t-phase);
      await yieldNow();
      if(rate<0 && (slices===1 || slices===5 || slices===12)) stroke();
      phase=performance.now();
    };
    if(rate>0)interval=setInterval(stroke,1000/rate);
    if (process.env.PROFILE) samples={};
    const start=phase=performance.now();
    const change=await reshapeRegion(w,()=>[],app.regional,{key:target,delta:8},{pause});
    const elapsed=performance.now()-start;
    const times=samples;samples=null;
    clearInterval(interval);
    let checked=0;
    for(const c of prior.values()){
      if(!occupiedCell(c))continue;
      const p=change.changed?change.mapping(c.x,c.y):c;
      const d=w.getCell(p.x,p.y);
      for(const k of ['text','author','version','group','width','updatedAt']) assert.equal(d?.[k],c[k]);
      if (d.width===0) assert.equal(d.leadX,wrap(p.x-1,w.width));
      if (d.width===2) assert.equal(w.spanAt(p.x,p.y).length,2);
      checked++;
    }
    const saved=w.cells;
    await app.close();closed=true;
    const restarted=new World({storagePath});
    try {
      assert.equal(restarted.cells.size,saved.size);
      for(const [k,c] of saved)assert.deepEqual(restarted.cells.get(k),c);
    } finally { restarted.close(); }
    const row={count,rate,incoming,slices,ms:Math.round(elapsed),maxSlice:Math.round(longest),changed:change.changed,
      reason:change.reason,checked,...(times?{times:Object.fromEntries(Object.entries(times).map(([k,v])=>[k,Math.round(v*10)/10]))}:{})};
    console.log(JSON.stringify(row));runs.push(row);
    if(shots)await writeFile(join(shots,'traffic.json'),JSON.stringify(runs,null,2));
  } finally {
    clearInterval(interval);
    if(!closed) await app.close();
    await rm(root,{recursive:true,force:true});
  }
}
if(process.env.REQUIRE_CHANGE)assert.ok(runs.every(row=>row.changed));
