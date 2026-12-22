import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { World } from '../server/world.js';
import { RegionalDensity, district } from '../server/regional-density.js';
import { reshapeRegion } from '../server/regional-resize.js';
import { attachWeathering } from '../server/weathering/runtime.js';

const box={width:4096,height:2048}, decision={key:district({x:3492,y:402}),delta:8};
const write=(w,x,y,text,author='a')=>w.applyWrite({author,id:author+':input:'+(w.seq+1),x,y,text,epoch:w.epoch});
const value=({version,source,text,r,h,d,warned,shown,grace})=>({version,source,text,r,h,d,warned,shown,
  grace:grace && [grace.ix,grace.raw,grace.budget,grace.seq]});
const snapshot=w=>Array.from(w.weathering.policy.glyphs,g=>({x:g.x,y:g.y,value:value(g)}));
const checkState=(w,entries)=>{
  const policy=w.weathering.policy;
  assert.equal(policy.glyphs.size,entries.length);
  assert.equal(policy.epoch,w.epoch);
  assert.equal(policy.seq,w.seq);
  for (const {x,y,value:expected} of entries) {
    const g=policy.at(x,y);
    assert.deepEqual(value(g),expected);
    assert.equal(w.getCell(x,y).version,g.version);
    if (g.width===2) assert.equal(policy.at(x+1,y),g);
    if (g.grace) assert.equal(g.windows[g.grace.ix],g.grace.window);
    if (g.windows) for (const window of g.windows) assert.ok(window.live.has(g));
  }
  const rows=w.db.prepare('SELECT count(*) n FROM weathering_glyphs').get().n;
  assert.equal(rows,entries.filter(e=>e.value.source!=='legacy').length);
};
test('a late heart, fading, an overwrite and an automatic line move with the weathering table',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'regional-weather-'));
  const open=()=>new World({...box,storagePath:join(dir,'test.db')});
  let w=open();
  t.after(()=>{w.close();rmSync(dir,{force:true,recursive:true});});
  write(w,100,100,'먼 옛날');
  const rt=attachWeathering(w);
  rt.automaticAuthors.add('bot');
  write(w,4095,0,'별빛');
  write(w,3488,400,'기다려요');
  write(w,1200,184,'유성','bot');
  for (let i=0;i<6;i++) write(w,3488,401+i,'하나두개세개네개','p'+i);
  const g=rt.policy.at(3488,400);
  rt.bindGrace(g,{ix:2,raw:3,budget:150,seq:w.seq});
  rt.touch(g);
  let expected;
  const epoch=w.epoch;
  const result=await reshapeRegion(w,()=>[],new RegionalDensity(w),decision,{sliceMs:0,pause:async()=>{
    if (expected || w.epoch!==epoch || !w.resizeJob.weathered) return;
    if (!w.db.prepare('SELECT 1 FROM resize_next_cells LIMIT 1').get()) return;
    const seq=w.seq;
    assert.ok(rt.spread({actor:'friend',x:0,y:0,epoch}).hearted);
    assert.equal(w.seq,seq);
    write(w,3488,407,'아직인가요','visitor');
    write(w,3491,402,'곧','close');
    write(w,3491,402,'오','close');
    write(w,2100,205,'밤','bot');
    expected=snapshot(w);
  }});
  assert.ok(result.changed && expected);
  assert.ok(expected.some(e=>e.value.r>0));
  const moved=expected.map(e=>({...e,...result.mapping(e.x,e.y)}));
  checkState(w,moved);
  assert.deepEqual(snapshot(w),moved);
  assert.equal(w.journal.length,0);
  w.close();w=open();attachWeathering(w);
  checkState(w,moved);
  const p=result.mapping(4095,0);
  assert.equal(w.weathering.policy.at(p.x,p.y).h,2);
  write(w,p.x,p.y,'볕','third');
  assert.equal(w.weathering.policy.at(p.x,p.y).h,0);
});

test('a failing clock write rolls back text, hearts and policy together and a retry succeeds',async t=>{
  const w=new World(box);t.after(()=>w.close());
  const rt=attachWeathering(w), controller=new RegionalDensity(w);
  write(w,3488,402,'두근');
  rt.spread({actor:'friend',x:3488,y:402,epoch:w.epoch});
  const before=snapshot(w),old=w.cells,epoch=w.epoch;
  w.db.exec("CREATE TRIGGER reject_clock BEFORE INSERT ON meta WHEN NEW.key='regional_clocks' BEGIN SELECT RAISE(ABORT,'stop'); END");
  await assert.rejects(reshapeRegion(w,()=>[],controller,decision),/stop/);
  assert.equal(w.epoch,epoch);assert.equal(w.cells,old);
  checkState(w,before);
  assert.equal(w.db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'resize_%'").get().n,0);
  w.db.exec('DROP TRIGGER reject_clock');
  const result=await reshapeRegion(w,()=>[],controller,decision);
  assert.equal(result.changed,true);
  checkState(w,before.map(e=>({...e,...result.mapping(e.x,e.y)})));
});
