import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { sharedExtent, sharedShift } from '../public/shared-line.js';
import { TraceIndex } from '../server/traces.js';
import { inkArrival } from '../server/arrival.js';
import { addressOf, readAddress, readPlace } from '../shared/geography.js';
import { readInkHint, shareAddress } from '../shared/ink-address.js';
import { RegionalDensity, district } from '../server/regional-density.js';
import { reshapeRegion } from '../server/regional-resize.js';

function make(t) {
  const w=new World({width:4096,height:2048});
  t.after(()=>w.close());
  return w;
}
const write=(w,x,y,text)=>w.applyWrite({author:'walker',id:'walker:input:'+(w.seq+1),x,y,text,epoch:w.epoch});
const link=(p,w)=>new URLSearchParams(shareAddress(p,w,w.cells));

test('a shared character, CJK tail and blank after it follow rigid ink across growth, retreat and seams',async t=>{
  const w=make(t), key=district({x:3492,y:399});
  const a=write(w,3492,399,'여기에도 ');
  const b=write(w,a.cursor.x,399,'비가 오나요');
  const end=write(w,4095,2047,'한글');
  const cases=[{x:3492,y:399},{x:3493,y:399},b.cursor,{x:0,y:2047},end.cursor]
    .map(at=>({at,addr:link(at,w)}));
  const density=new RegionalDensity(w);
  let corrected=0;
  for (const delta of [8,8,8,-8,-8,-8]) {
    const result=await reshapeRegion(w,()=>[],density,{key,delta});
    const traces=new TraceIndex(w);
    for (const c of cases) {
      c.at=result.cursorMapping(c.at);
      const target=readAddress(c.addr,w);
      const hint=c.addr.get('ink');
      assert.ok(hint && !hint.includes('walker'));
      const actual=inkArrival(w,target,hint,traces);
      assert.deepEqual(actual,c.at);
      if (target!==actual) corrected++;
    }
  }
  assert.ok(corrected>=5);
});

test('missing or replaced endpoints, a filled seat and ambiguous paste keep a place exact',t=>{
  const w=make(t);
  const end=write(w,3480,411,'어디야?').cursor;
  const shared=link(end,w);
  const hint=shared.get('ink');
  const target={x:3480,y:408};
  assert.equal(inkArrival(w,target,hint,new TraceIndex(w)),target);
  const older={...target,y:368};
  w.epoch++;
  const arrive=()=>inkArrival(w,target,hint,new TraceIndex(w));
  assert.deepEqual(arrive(),end);
  assert.equal(inkArrival(w,older,hint+'0',new TraceIndex(w)),older);
  write(w,end.x,end.y,'여기');
  assert.equal(arrive(),target);
  const at={x:3483,y:411}, token=link(at,w).get('ink');
  w.epoch++;
  const changed=()=>inkArrival(w,target,token,new TraceIndex(w));
  assert.deepEqual(changed(),at);
  write(w,3482,411,'디');
  assert.equal(changed(),target);
  write(w,3480,407,'위\n아래');
  for (const p of [{x:3480,y:407},{x:3480,y:408},{x:3300,y:900}])
    assert.equal(shareAddress(p,w,w.cells),addressOf(p,w));
  assert.equal(shareAddress(at,w,null),addressOf(at,w));
});

test('optional address hints are bounded and never override ordinary coordinates on their own',t=>{
  const w=make(t);
  for (const s of [null,{},'','0.1.2.3.1','2.1.2.3.0','1.1.2.zz.1','1.1.2.0.1','1.1.2.0.x','1.zzzzzzzzzzz.2.0.0','a'.repeat(50000)])
    assert.equal(readInkHint(s,2),undefined);
  const old=new URLSearchParams('x=10&y=7&at=zzzzzz.2&ink=1.1.2.0.0');
  assert.equal(readPlace(old,w),null);
  assert.deepEqual(readAddress(old,w),{x:10,y:7});
  const end=write(w,33,99,'가'.repeat(33)).cursor;
  assert.equal(shareAddress(end,w,w.cells),addressOf(end,w));
});

test('the opening frame respects both sides of a seam and can only shift towards surviving ink',t=>{
  const w=make(t), p={x:4093,y:600};
  const end=write(w,p.x,p.y,'해가 뜰 때 만날까요').cursor;
  const start=link(p,w).get('ink'), finish=link(end,w).get('ink');
  const extent=(at,hint)=>sharedExtent(at,w,w.cells,{hint,...readInkHint(hint,w.epoch+1)});
  assert.ok(sharedShift(extent(p,start),30)<0);
  assert.ok(sharedShift(extent(end,finish),30)>0);
  assert.equal(sharedShift(extent(end,finish),80),0);
  assert.ok(sharedShift(extent(end,finish),12)<4);
  write(w,end.x,end.y,'!');
  assert.equal(extent(end,finish),undefined);
});

test('a repeated initial only follows a unique, still surviving human ending',t=>{
  const w=make(t);
  const target={x:3492,y:410};
  for(const [i,channel] of ['input','invitation:verse:7'].entries()) {
    const x=3480+i*28,y=399;
    w.applyWrite({author:'a',id:'a:'+channel+':1',epoch:w.epoch,x,y:y-i,
      text:(i?'봇·막차\n':'')+'밤\n바\n다'});
    const end=write(w,x+2,y+1,'람이 불어').cursor;
    const hint=link(end,w).get('ink');
    assert.ok(hint);
    w.epoch++;
    const reach=()=>inkArrival(w,target,hint,new TraceIndex(w));
    assert.deepEqual(reach(),end);
    write(w,end.x-2,end.y,'옴');
    assert.equal(reach(),target);
    const several=write(w,x+2,y,'새\n빛\n음').cursor;
    assert.ok(!link(several,w).has('ink'));
  }
});
