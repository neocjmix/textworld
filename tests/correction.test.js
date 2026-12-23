import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { ParticipantPolicy } from '../server/participant-policy.js';
import { CorrectionTrail } from '../server/correction.js';
import { CursorInput } from '../shared/cursor-input.js';
import { attachWeathering, weatheringConfig } from '../server/weathering/runtime.js';
import { pruneRecords } from '../server/retention.js';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setup(t, {x=10, mode='event', storagePath}={}) {
  let time=1000000, n=0;
  const now=()=>time;
  const world=new World({width:128,height:64,now,storagePath});
  const runtime=attachWeathering(world,{config:weatheringConfig({TEXTWORLD_WEATHERING:mode})});
  t.after(()=>{ if (world.store.isOpen) world.db.close(); });
  const peer={id:'writer',x,y:8}, input=new CursorInput(peer);
  const policy=new ParticipantPolicy({world,peer,now});
  policy.corrections=new CorrectionTrail(world);
  world.registerAuthor('prior',3);
  const put=(text,at=x,author='prior')=>world.applyWrite({author,id:'old'+ ++n,x:at,y:8,epoch:world.epoch,text});
  const run=action=>{
    const plan=input.plan(action,world,world.cells);
    const result=policy.acceptCursorPlan(plan,'new'+ ++n);
    input.restore(plan.next.snapshot());
    return result;
  };
  return {world,runtime,put,run,peer,advance:ms=>time+=ms,cell:(at=x)=>world.getCell(at,8),
    type:text=>run({kind:'type',text}),back:()=>run({kind:'backspace'}),
    edit:(start,end,text)=>run({kind:'native',context:1,edit:{start,end,text}})};
}

test('wide glyph under two narrow keys returns only after both, even across the seam',t=>{
  const f=setup(t,{x:127});
  const before=f.put('별').cells;
  f.type('AB'); f.back();
  assert.equal(f.cell().text,'A'); assert.equal(f.cell(0).text,'');
  f.back(); assert.deepEqual(f.world.spanAt(0,8),before);
  assert.equal(f.world.coveredVersions.size,0);
  f.type('C'); f.back(); assert.deepEqual(f.world.spanAt(0,8),before);
});

test('native IME revisions preserve the original until the syllable is gone',t=>{
  const f=setup(t);
  f.put('a꽃'); f.edit(0,0,'ㅎ'); f.edit(0,1,'하'); f.edit(0,1,'한'); f.edit(0,1,'하');
  assert.equal(f.cell().text,'하'); f.edit(0,1,'');
  assert.equal(f.cell().text,'a'); assert.equal(f.cell(11).text,'꽃'); assert.equal(f.cell(12).leadX,11);
});

test('typed line break retraces without editing and navigation ends correction',t=>{
  const f=setup(t); f.put('기존'); f.type('우리\n!');
  f.back(); assert.equal(f.world.getCell(10,9).text,''); f.back(); f.back();
  assert.equal(f.cell().text,'우'); assert.equal(f.cell(12).text,'존');
  f.run({kind:'move',dx:1,dy:0}); f.run({kind:'move',dx:-1,dy:0});
  f.back(); assert.equal(f.cell().text,''); assert.equal(f.world.coveredAuthors.size,0);
});

test('someone else replacing even identical ink wins over retracing, command and native',t=>{
  for(const native of [false,true]){
    const f=setup(t); f.put('이');
    if(native) f.edit(0,0,'새'); else f.type('새');
    f.put('새',10,'third'); const latest=f.cell();
    if(native) f.edit(0,1,''); else f.back();
    assert.equal(f.cell(),latest); assert.equal(f.cell(11).version,latest.version);
    assert.equal(f.peer.x,10);
  }
});

test('a new occupant of the companion cell prevents a partial restoration',t=>{
  const f=setup(t); f.put('달'); f.type('a'); f.put('B',11,'other'); f.back();
  assert.equal(f.cell().text,''); assert.equal(f.cell(11).text,'B');
});

test('expired original is not revived, either under legacy TTL or absolute backstop',t=>{
  for(const mode of ['ttl','event']){
    const f=setup(t,{mode}); f.put('z'); f.advance((mode==='ttl'?EXPIRY_AGE_MS:12*3600_000)-100);
    f.type('x'); f.advance(200); f.back(); assert.equal(f.cell().text,'');
  }
});

test('maintenance, weather and restart preserve authorship, old palette, age and heart',t=>{
  const dir=mkdtempSync(join(tmpdir(),'tw-correction-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const storagePath=join(dir,'world.sqlite');
  const f=setup(t,{storagePath});
  const orig=f.put('빛').cells[0];
  f.runtime.policy.heart(10,8,'other',orig.version);
  f.world.setAuthorPalette('prior',6);
  f.advance(400000); f.type('밤'); pruneRecords(f.world);
  f.put('X',18,'other');
  const undo=f.back(); f.world.flush();
  assert.deepEqual(f.cell(),orig);
  assert.equal(f.world.prior(f.peer.id,undo.id).cells[0].updatedAt,orig.updatedAt);
  const g=f.runtime.policy.at(10,8);
  assert.equal(g.h,2);
  for(const w of g.windows) {
    const v=[...w.live].map(c=>c.version);
    assert.deepEqual(v,[...v].sort((a,b)=>a-b));
  }
  f.world.db.close();
  const reopened=new World({storagePath}); t.after(()=>reopened.db.close());
  const rt=attachWeathering(reopened);
  assert.deepEqual(reopened.getCell(10,8),orig);
  assert.equal(reopened.authorColorAt('prior',orig.version),3);
  assert.equal(rt.policy.at(10,8).h,2);
});

test('native pasted newline is traversable without abandoning preceding overwrites',t=>{
  const f=setup(t);
  f.put('M'); f.edit(0,0,'A\nB'); f.edit(2,3,''); f.edit(1,2,''); f.edit(0,1,'');
  assert.equal(f.cell().text,'M');
});

test('forward Delete ends restoration but Backspace still removes my preceding input',t=>{
  const f=setup(t);
  f.put('AB'); f.type('X'); f.run({kind:'delete'}); f.back();
  assert.equal(f.cell().text,''); assert.equal(f.cell(11).text,'');
});

test('losing the ledger never authorizes erasing another person on the old path',t=>{
  const f=setup(t);
  f.type('X'); f.run({kind:'delete'}); f.put('Y',10,'third'); f.back();
  assert.equal(f.cell().text,'Y');
});
