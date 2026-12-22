import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reproject } from '../shared/geography.js';
import { World } from '../server/world.js';
import { wrap, cellKey, gpsToCell } from '../shared/world.js';
import { RegionalDensity, district } from '../server/regional-density.js';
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

test('an arriving write invalidates staging without losing the new or the old line', async t=>{
  const w=new World(box);t.after(()=>w.close());
  const controller=new RegionalDensity(w);
  write(w,3488,401,'아직 쓰는 중');
  let wrote=false;
  const r=await reshapeRegion(w,()=>[],controller,{key,delta:8},{sliceMs:0,pause:async()=>{
    if (!wrote) {wrote=true;write(w,3491,402,'추가');}
  }});
  assert.ok(wrote && !r.changed);
  assert.equal(w.getCell(3488,401).text,'아');
  assert.equal(w.getCell(3491,402).text,'추');
  assert.equal(w.width,4096);
  assert.equal(w.resizeJob,null);
  const before=w.cells;
  check(w,before,await reshapeRegion(w,()=>[],controller,{key,delta:8}));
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
