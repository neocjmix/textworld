import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World } from '../server/world.js';
import { REGIONAL, RegionalDensity, district, allocate } from '../server/regional-density.js';
import { BACKGROUND, sampleBackground, backgroundRoom, resizeBackground } from '../server/background-density.js';
import { reshapeRegion } from '../server/regional-resize.js';
import { attachWeathering } from '../server/weathering/runtime.js';
import { CHART,chartCell } from '../shared/geography.js';
import { adaptOnline } from '../server/resize-online.js';

const policy={...REGIONAL,maxWidth:16384,maxHeight:8192};
const day=86400000;
const key=district({x:3492,y:399});
const base={width:4143,height:2095,geography:[[3488,416,17,17],[3552,416,30,30]]};
const wide={...base,width:base.width+48,height:base.height+24};

test('the world cannot borrow local surplus or count a new allocation as vacancy',()=>{
  const low=sampleBackground(wide,850,0,{},policy).state;
  for (const time of [30_000,day-1,day]) {
    const next=sampleBackground(wide,850,time,low,policy);
    assert.equal(next.delta,0);
  }
  const next=sampleBackground(wide,850,4*day,low,policy);
  assert.deepEqual(next.vector,[-24,-12]);
  const half=allocate(wide,next);
  assert.deepEqual(backgroundRoom(half),[24,12]);
  const empty=sampleBackground(half,0,60*day,low,policy);
  assert.deepEqual(allocate(half,empty),base);
  assert.throws(()=>resizeBackground(base,{vector:[-1,-1]},-1));
  const distant=allocate(wide,{key:12,delta:192});
  assert.deepEqual(backgroundRoom(distant),[48,24]);
  const ink=Math.ceil((4096+48)*(2048+24)*.021);
  const response=sampleBackground(distant,ink,day,low,policy);
  assert.ok(response.density<.02);
  assert.equal(response.state.low,undefined);
});

test('global expansion is sustained, bounded and never changes local grants',()=>{
  const begin=sampleBackground(wide,700000,1000,{},policy);
  assert.equal(begin.delta,0);
  const due=sampleBackground(wide,700000,1000+policy.warmupMs,begin.state,policy);
  assert.equal(due.key,BACKGROUND);
  const grown=allocate(wide,due);
  assert.ok(grown.width>wide.width && grown.height>wide.height);
  assert.ok(grown.width*grown.height<wide.width*wide.height*1.065);
  assert.deepEqual(grown.geography,wide.geography);
  const capped=sampleBackground(wide,700000,1000+policy.warmupMs,begin.state,{...policy,maxWidth:wide.width,maxHeight:wide.height+1});
  assert.deepEqual(capped.vector,[0,1]);
  const returnToQuiet=sampleBackground(grown,850,day,due.state,policy);
  const recovery=sampleBackground(grown,300000,day*1.99,returnToQuiet.state,policy);
  assert.equal(recovery.state.low,undefined);
  assert.equal(sampleBackground(grown,850,day*2.01,recovery.state,policy).delta,0);
});

test('the global clock, CJK seams, residual room and local grants survive a real database swap and restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'world-clock-'));
  let now=100;
  const open=()=>new World({storagePath:join(dir,'atlas.db'),width:CHART.width+48,height:CHART.height+24,now:()=>now});
  let w=open();
  t.after(()=>{w.close();rmSync(dir,{recursive:true,force:true});});
  attachWeathering(w);
  w.applyWrite({author:'a',id:'a:input:1',epoch:w.epoch,x:w.width-1,y:8,text:'여기에서'});
  w.applyWrite({author:'b',id:'b:input:2',epoch:w.epoch,x:2000,y:200,text:'다시 만나'});
  let c=new RegionalDensity(w,policy);
  const initialInk=c.ink.total;
  assert.equal(initialInk,16);
  const first=await reshapeRegion(w,()=>[],c,{key,delta:8});
  assert.equal(first.preservation,'text');
  const floor=w.geography;
  const roles=()=>[...w.cells.values()].map(g=>[g.text,g.author,g.version,g.width]).sort();
  const original=roles();
  c.observe(now);
  assert.equal(c.background.low,now);
  now+=day-1;
  const pause=await adaptOnline(w,()=>[],{measureOnly:true,cooldown:0});
  assert.equal(pause.changed,false);
  w.close();w=open();attachWeathering(w);
  c=new RegionalDensity(w,policy);
  assert.equal(c.background.low,100);
  assert.equal(c.observe(now),null);
  now+=3*day+1;
  // Let local land recover. Only the independent world clock is now due.
  const centre=chartCell(3476,416,w);
  for (let i=0;i<4;i++) {
    const p=w.applyWrite({author:'b',id:'b:input:'+(3+i),epoch:w.epoch,x:centre.x,y:centre.y+i,text:'엇'.repeat(15)});
    c.ink.changed(p.cells);
  }
  const due=c.observe(now);
  assert.equal(due.key,BACKGROUND);
  assert.deepEqual(due.vector,[-24,-12]);
  const result=await reshapeRegion(w,()=>[],c,due);
  assert.equal(result.preservation,'text');
  assert.equal(result.lostTextCells,0);
  const expected=roles();
  assert.ok(expected.length>original.length);
  w.close(); w=open();attachWeathering(w);
  c=new RegionalDensity(w,policy);
  assert.deepEqual(w.geography,floor);
  assert.deepEqual(backgroundRoom(w),[24,12]);
  assert.deepEqual(roles(),expected);
  assert.equal(c.ink.total,initialInk+120);
  assert.equal(c.background.last,now);
  assert.ok(!c.clocks.has(BACKGROUND));
  assert.equal(c.observe(now+1000),null);
});
