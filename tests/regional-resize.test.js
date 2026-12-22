import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reproject } from '../shared/geography.js';
import { World } from '../server/world.js';
import { wrap, cellKey, gpsToCell } from '../shared/world.js';
import { TraceIndex } from '../server/traces.js';
import { RegionalDensity, RegionalInk, district } from '../server/regional-density.js';
import { layout, reshapeRegion } from '../server/regional-resize.js';
import { attachWeathering } from '../server/weathering/runtime.js';

const box = {width:4096,height:2048};
const key = district({x:3492,y:399}), other = district({x:2080,y:288});
function write(w,x,y,text,author='a') {
  return w.applyWrite({author,id:author+':input:'+(w.seq+1),x,y,text,epoch:w.epoch});
}
function check(w, source, result) {
  assert.equal(result.preservation,'text');
  assert.equal(result.lostTextCells,0);
  assert.equal(result.brokenAdjacencies,0);
  assert.equal(w.cells.size,source.size);
  for (const c of source.values()) {
    const q=result.mapping(c.x,c.y);
    const d=w.getCell(q.x,q.y);
    for (const k of ['text','author','version','group','width','updatedAt']) assert.equal(d[k],c[k]);
    if (d.width===0) assert.equal(d.leadX,wrap(q.x-1,w.width));
    if (d.width===2) assert.equal(w.spanAt(q.x,q.y).length,2);
    for (const [dx,dy] of [[1,0],[0,1],[1,-1],[2,0]]) {
      const other=source.get(cellKey(wrap(c.x+dx,result.from.width),wrap(c.y+dy,result.from.height)));
      if (other) assert.deepEqual(result.mapping(other.x,other.y),{x:wrap(q.x+dx,w.width),y:wrap(q.y+dy,w.height)});
    }
  }
}

test('sparse growth and retreat preserve phrases, colour history, seam-spanning tails, cursor and restart', async t => {
  const temp=mkdtempSync(join(tmpdir(),'literally-chart-'));
  const storagePath=join(temp,'world.sqlite');
  let now=8000;
  const open=()=>{
    const w=new World({...box,storagePath,now:()=>now});
    attachWeathering(w);
    return w;
  };
  let w=open();
  t.after(()=>{ w.close(); rmSync(temp,{recursive:true,force:true}); });
  w.reserveAuthor('a',4); w.persistAuthor('a');
  write(w,3488,400,'비가 올까?');
  const reply=write(w,3488,401,'그럼 우산을 펴자','b');
  write(w,4095,2047,'한글🏠'); write(w,4094,0,'좌우 경계');
  write(w,2122,311,'가나다라');
  const caret={...reply.cursor};
  const next={...caret};
  const before=w.cells;
  const controller=new RegionalDensity(w);
  const result=await reshapeRegion(w,()=>[caret],controller,{key,delta:8});
  check(w,before,result);
  assert.deepEqual(caret,result.cursorMapping(next));
  assert.equal(w.getCell(caret.x-1,caret.y).text,'');
  assert.equal(w.getCell(caret.x-2,caret.y).text,'자');
  const at=result.mapping(3488,400);
  const place=gpsToCell(37.56,126.98,w);
  const geo=structuredClone(w.geography);
  w.close(); w=open();
  assert.equal(w.getCell(at.x,at.y).text,'비');
  assert.equal(w.authorColorAt('a',w.getCell(at.x,at.y).version),4);
  assert.equal(w.weathering.policy.at(at.x,at.y).source,'public');
  assert.deepEqual(w.geography,geo);
  assert.deepEqual(gpsToCell(37.56,126.98,w),place);
  const c2=new RegionalDensity(w);
  assert.equal(c2.lastPublish,now);
  now+=500000;
  for (const [k,delta] of [[other,8],[key,-8],[other,-8]]) {
    const old=w.cells;
    check(w,old,await reshapeRegion(w,()=>[caret],c2,{key:k,delta}));
  }
  assert.deepEqual([w.width,w.height],[4096,2048]);
  assert.ok(!w.geography?.length);
  assert.equal(w.db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name LIKE 'resize_%_cells'").get().n,0);
});

test('an arriving answer keeps both lines together even during a SQL copy', async t=>{
  const w=new World(box);t.after(()=>w.close());
  const controller=new RegionalDensity(w);
  write(w,3488,401,'아직 쓰는 중');
  let before;
  const r=await reshapeRegion(w,()=>[],controller,{key,delta:8},{sliceMs:0,pause:async()=>{
    if (!before) {write(w,3491,402,'추가');before=w.cells;}
  }});
  assert.ok(before && r.changed);
  assert.equal(r.concurrentCells,4);
  check(w,before,r);
  const a=r.mapping(3488,401), b=r.mapping(3491,402);
  assert.equal(w.getCell(a.x,a.y).text,'아');
  assert.equal(w.getCell(b.x,b.y).text,'추');
  assert.deepEqual([b.x-a.x,b.y-a.y],[3,1]);
  assert.equal(w.width,4104);
  assert.equal(w.resizeJob,null);
});

test('a fully occupied wrapping line is held instead of cutting a character', t=>{
  const from={width:64,height:32},to={width:72,height:40};
  const cells=Array.from({length:64},(_,x)=>({x,y:1,text:'A',width:1,version:1}));
  assert.equal(layout(cells,from,to),null);
});

test('unmodified geometry does not move a horizontal even-length phrase by one tile', t=>{
  const w=new World(box);t.after(()=>w.close());
  const c=write(w,3490,400,'A한B').cells;
  const plan=layout(c,box,box);
  assert.deepEqual(plan.point(3490,400),{x:3490,y:400});
});

test('216 steps including one-tile retreats do not accumulate rounding drift for ink or a still reader', async t => {
  const dir=mkdtempSync(join(tmpdir(),'regional-residual-'));
  const open=()=>new World({...box,storagePath:join(dir,'cells.sqlite')});
  let w=open(), controller=new RegionalDensity(w);
  t.after(()=>{w.close();rmSync(dir,{force:true,recursive:true});});
  const home={x:3492,y:399}, distant={x:1500,y:650}, start={x:2079,y:270}, reader={...start};
  write(w,home.x,home.y,'S'); write(w,distant.x,distant.y,'D');
  let steps=0;
  for (const [region,delta,n] of [[key,8,12],[other,8,12],[key,-1,96],[other,-1,96]]) {
    for (let i=0;i<n;i++) {
      const result=await reshapeRegion(w,()=>[reader],controller,{key:region,delta});
      assert.equal(result.changed,true);
      if (++steps===67) { w.close(); w=open(); controller=new RegionalDensity(w); }
      for (const [origin,char] of [[home,'S'],[distant,'D']]) {
        const p=reproject(origin,box,w);
        assert.equal(w.getCell(p.x,p.y)?.text,char,'step '+steps+' '+char);
        assert.ok(!('carryX' in w.getCell(p.x,p.y)));
      }
      assert.deepEqual(reader,reproject(start,box,w));
    }
  }
  assert.deepEqual(reader,start);
});

test('two moving fragments joined during the copy abort the swap if their translations differ', async t=>{
  const w=new World(box);t.after(()=>w.close());
  const controller=new RegionalDensity(w);
  write(w,3470,410,'A');
  write(w,3500,410,'B');
  let before;
  const r=await reshapeRegion(w,()=>[],controller,{key,delta:8},{sliceMs:0,pause:async()=>{
    if (!before) {write(w,3471,410,'가'.repeat(14)+'!','b');before=w.cells;}
  }});
  assert.ok(!r.changed && before);
  assert.equal(w.width,box.width);
  assert.equal(w.getCell(3471,410).text,'가');
  assert.equal(w.getCell(3500,410).text,'B');
  assert.equal(w.resizeJob,null);
  check(w,before,await reshapeRegion(w,()=>[],controller,{key,delta:8}));
});

test('new seam tails, edits to existing glyphs and tombstones survive a contraction and reopen', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'regional-shrink-'));
  const storagePath=join(dir,'test.db');
  let w=new World({...box,storagePath});
  t.after(()=>{w.close();rmSync(dir,{recursive:true,force:true});});
  const controller=new RegionalDensity(w);
  await reshapeRegion(w,()=>[],controller,{key,delta:8});
  write(w,3492,410,'월요일');
  write(w,w.width-1,w.height-1,'방금');
  let before;
  const r=await reshapeRegion(w,()=>[],controller,{key,delta:-8},{sliceMs:0,pause:async()=>{
    if (before) return;
    write(w,3493,410,'빛','b');
    write(w,3493,410,'다','b');
    write(w,w.width-1,0,'내일','c');
    write(w,w.width-1,w.height-1,'바람','d');
    before=new Map(w.cells);
  }});
  assert.ok(r.changed && before);
  assert.equal(w.width,box.width);
  for(const c of before.values()) if(c.text || !c.width){
    const p=r.mapping(c.x,c.y);
    const next=w.getCell(p.x,p.y);
    assert.equal(next.text,c.text);
    assert.equal(next.author,c.author);
    assert.equal(next.version,c.version);
    if (c.width===2) assert.equal(w.spanAt(p.x,p.y).length,2);
  }
  const saved=w.cells;
  w.close();w=new World({...box,storagePath});
  assert.deepEqual(w.cells,saved);
});

test('private indexes switch to the new chart together with changed punctuation and CJK tails', async t=>{
  const w=new World(box);t.after(()=>w.close());
  write(w,3488,400,'비가 올까?');
  write(w,4090,2010,'먼 곳...');
  write(w,4094,0,'시');
  const traces=new TraceIndex(w), old=traces.bins;
  const controller=new RegionalDensity(w,{},traces), current=controller.ink;
  let swapped=false,edited=false;
  const result=await reshapeRegion(w,()=>[],controller,{key,delta:8},{sliceMs:0,pause:async()=>{
    if (w.epoch!==traces.epoch) assert.fail('partial publication');
    if(traces.bins!==old){swapped=true;return;}
    if(edited)return;
    edited=true;
    for (const cells of [write(w,3497,400,'!'),write(w,4095,2010,'-'),write(w,4095,0,'달?','b')]) {
      current.changed(cells.cells);
      traces.changed(cells.cells);
    }
    assert.equal(traces.bins,old);
  }});
  assert.ok(result.changed && swapped && edited);
  assert.equal(current,controller.ink);
  const ref=new TraceIndex(w);
  for(const field of ['bins','starts','headCount','epoch'])assert.deepEqual(traces[field],ref[field]);
  assert.equal(traces.world,w);
  const expected=new RegionalInk(w);
  assert.deepEqual(current.heads,expected.heads);
  assert.deepEqual(current.bins,expected.bins);
  assert.equal(current.world,w);
});

test('late returning hands can cancel a due retreat before the geometry goes live',async t=>{
  let now=12;
  const w=new World({...box,now:()=>now});
  t.after(()=>w.close());
  const controller=new RegionalDensity(w,{maxWidth:8192,maxHeight:4096});
  write(w,3492,400,'다시 올게');
  await reshapeRegion(w,()=>[],controller,{key,delta:8});
  controller.observe(now);
  now+=4*86400000;
  const due=controller.observe(now);
  assert.ok(due.delta<0);
  const epoch=w.epoch;
  let entered=false;
  const result=await reshapeRegion(w,()=>[],controller,due,{sliceMs:0,pause:async()=>{
    if(entered) return;
    entered=true;
    for(let i=0;i<9;i++) {
      const {cells}=write(w,3492,406+i,'바다가 보이는 쪽으로','writer'+i);
      controller.ink.changed(cells);
    }
  }});
  assert.ok(entered);
  assert.equal(result.changed,false);
  assert.equal(result.reason,'superseded');
  assert.equal(w.epoch,epoch);
  assert.equal(w.getCell(3492,406).text,'바');
  assert.equal(controller.clocks.get(key).low,undefined);
  for(let i=0;i<9;i++) controller.ink.changed(write(w,3492,406+i,' '.repeat(25)).cells);
  assert.equal(controller.observe(now+1000),null);
  assert.equal(controller.observe(now+23*3600000),null);
  assert.ok(controller.observe(now+25*3600000).delta<0);
});

test('a burst that fades in the middle of a copy cannot force extra land',async t=>{
  let now=12;
  const w=new World({...box,now:()=>now});
  t.after(()=>w.close());
  for(let i=0;i<18;i++) write(w,3492,394+i,'기다리는 사람이 많아','old'+i);
  const controller=new RegionalDensity(w,{maxWidth:8192,maxHeight:4096});
  controller.observe(now);
  now+=4*60000;
  const due=controller.observe(now);
  assert.ok(due.delta>0);
  let faded=false;
  const result=await reshapeRegion(w,()=>[],controller,due,{sliceMs:0,pause:async()=>{
    if(faded) return;
    faded=true;
    for(let i=0;i<18;i++) controller.ink.changed(write(w,3492,394+i,' '.repeat(20)).cells);
  }});
  assert.ok(faded);
  assert.equal(result.changed,false);
  assert.equal(result.reason,'superseded');
  assert.equal(w.width,box.width);
  assert.equal(controller.clocks.get(key)?.high,undefined);
});

test('an unversioned two-district save keeps the old coastline until ink and the next chart can switch together',async t=>{
  const temp=mkdtempSync(join(tmpdir(),'literally-projection-'));
  const storagePath=join(temp,'world.sqlite');
  const open=()=>new World({storagePath,width:4143,height:2095});
  let w=open();
  t.after(()=>{w.close();rmSync(temp,{recursive:true,force:true});});
  w.geography=[[3488,416,17,17],[3552,416,30,30]];
  w.projection=1;
  const at=()=>gpsToCell(37.5665,126.978,w);
  const origin=at();
  assert.deepEqual(origin,{x:3519,y:398});
  const end=write(w,origin.x,origin.y,'이번 역은').cursor;
  write(w,origin.x,origin.y+1,'빗소리','b');
  write(w,w.width-1,w.height-1,'북쪽 끝');
  w.flush();
  const old=w.metadata();delete old.projection;
  w.db.prepare("UPDATE meta SET value=? WHERE key='world'").run(JSON.stringify(old));
  w.close();w=open();
  assert.equal(w.metadata().projection,1);
  assert.deepEqual(at(),origin);
  assert.equal(w.getCell(origin.x,origin.y).text,'이');
  const pressure=new RegionalDensity(w);
  const before=w.cells;
  const caret={...end};
  const result=await reshapeRegion(w,()=>[caret],pressure,{key:other,delta:8});
  check(w,before,result);
  assert.equal(w.metadata().projection,2);
  const next=at(),head=result.mapping(origin.x,origin.y);
  assert.ok(Math.hypot(next.x-head.x,next.y-head.y)<4);
  assert.deepEqual(caret,result.cursorMapping(end));
  w.close();w=open();
  assert.equal(w.metadata().projection,2);
  assert.deepEqual(at(),next);
  assert.equal(w.getCell(head.x,head.y).text,'이');
  assert.equal(w.getCell(head.x,head.y+1).text,'빗');
});
