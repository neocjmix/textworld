// Run only against a trusted local checkout. Uses isolated test Worlds, not a server.
// No network, live participant, user database, git write, or secret required.
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {Ecology, opacity} from './ecology.mjs';
import {selected} from './chosen.mjs';
import {random} from './traffic.mjs';
const root=resolve(process.argv[2]||'.');
const pinned=JSON.parse(readFileSync(new URL('./upstream.json',import.meta.url)));
const mismatch=[];
for(const [path,sha] of Object.entries(pinned.files)){
  const bytes=readFileSync(join(root,path));
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(actual!==sha)mismatch.push(path);
}
if(!process.argv.includes('--current')) assert.deepEqual(mismatch,[],'Use the pinned commit or inspect changes before --current.');
const local=p=>import(pathToFileURL(join(root,p)).href);
const {World}=await local('server/world.js');
const {expire}=await local('server/expiration.js');
const {pruneRecords}=await local('server/retention.js');
const {DensityController,DENSITY}=await local('server/density.js');
const {buildScene}=await local('public/things-scene.js');
const {writePlan,cellSpan}=await local('shared/world.js');
const out={commit:pinned.commit,pinnedFiles:Object.keys(pinned.files).length,mismatch,checks:[]};
const ok=name=>out.checks.push(name);
assert.equal(DENSITY.target,.04,'Use the default production density profile');
const mk=(at=()=>0,extra={})=>new World({width:256,height:128,now:at,...extra});
let serial=0;
function sync(w,g) {
  assert.equal(w.ink,g.ink+g.automatic);
  for(const h of g.all) {
    const cell=w.getCell(h.x,h.y);
    assert.equal(cell?.text,h.text);assert.equal(cell.version,h.version);
    assert.equal(cell.width,h.width);assert.equal(cell.author,h.author);
    if(h.width===2) {
      const tail=w.getCell(h.x+1,h.y);
      assert.equal(tail.width,0);assert.equal(tail.leadX,h.x);assert.equal(tail.version,h.version);
      assert.equal(g.at(tail.x,tail.y),h);
    }
  }
}
function mirror(w,g) {
  g.epoch=w.epoch;
  return (author,x,y,text,opt={})=>{
    const id=opt.id??'op'+(++serial);
    const r=w.applyWrite({author,x,y,text,epoch:w.epoch,id,clear:opt.clear});
    if(r.duplicate) return {duplicate:true};
    const effect=g.commit(author,r.cells,{version:r.seq,epoch:r.epoch});
    for(let i=0;i<effect.gone.length;i+=64){
      const candidates=effect.gone.slice(i,i+64);
      const erased=w.conditionalDelete({epoch:r.epoch,id:'expire'+(++serial),candidates});
      assert.equal(erased.cells.length,candidates.reduce((n,c)=>n+c.width,0));
    }
    sync(w,g);
    return effect;
  };
}
{
  const w=mk(), g=new Ecology(selected,w.width,w.height), put=mirror(w,g);
  try{
    const obj=kind=>buildScene(w.cells,w,c=>opacity(g.at(c.x,c.y))).filter(o=>o.kind===kind).length;
    put('A',2,1,'집',{id:'house'}); assert.equal(obj('house'),1);
    assert.equal(put('A',2,1,'집',{id:'house'}).duplicate,true);assert.equal(w.seq,1);
    put('B',4,1,'값');assert.equal(obj('house'),0);
    put('A',4,1,' ');assert.equal(obj('house'),1);
    put('A',10,6,'물');put('A',14,7,'물');put('B',14,6,'길');put('B',10,7,'길');
    assert.equal(obj('bridge'),1);put('C',11,7,' ');assert.equal(obj('bridge'),0);
    ok('집 → 집값 → 집, intersecting roads and streams, bridge removed via tail, duplicate ID');
    const a=put('A',255,20,'한👨‍👧‍👧e\u0301').born;
    assert.equal(a.length,3); assert.equal(w.getCell(0,20).width,0);
    assert.equal(g.heart(0,20,'x',a[0].version,g.epoch),true);
    assert.equal(g.heart(255,20,'y',a[0].version,g.epoch),false);
    put('B',0,20,'X');
    assert.equal(w.getCell(255,20).text,'');
    const old=w.conditionalDelete({epoch:w.epoch,id:'stale',candidates:[a[0]]});
    assert.equal(old.cells.length,0); assert.equal(w.getCell(0,20).text,'X');
    const plan=writePlan(' ',2,20,w);
    assert(cellSpan((x,y)=>w.getCell(x,y),plan.cells[0].x,20,w).some(c=>c.version===a[1].version));
    assert(g.commit('gm',plan.cells,{source:'automatic'}).blocked);
    assert.equal(g.heart(0,20,'x',a[0].version,g.epoch),false);
    ok('wrapped Hangul, emoji ZWJ, NFC, stale delete, tail heart and trusted bot preflight');
    const before=g.ink;
    const t=put('A',21,12,'꽃').born[0];g.heart(21,12,'B',t.version);
    const savedEpoch=g.epoch;
    const result=w.resize(270,131,[],{seed:456789});
    const p=result.mapping(21,12);
    g.remap(w.width,w.height,w.epoch,w.seq,result.mapping,(x,y)=>w.getCell(x,y));
    sync(w,g);assert.equal(g.at(p.x,p.y).h,2);assert.equal(g.ink,before+2);
    assert.throws(()=>w.conditionalDelete({id:'wrongEpoch',epoch:savedEpoch,candidates:[t]}),e=>e.code==='STALE_EPOCH');
    assert.equal(g.heart(p.x,p.y,'B',t.version,savedEpoch),false);
    ok('real remesh 256x128 → 270x131, stale epoch, carry H and recompute windows');
  } finally {w.close();}
}
{
  const w=mk(),g=new Ecology(selected,w.width,w.height),put=mirror(w,g);
  try {
    const d=random(57721), s=['안녕','가나다','X','바다','😀',' ','길','나무','물','a\nb','🧑🏽‍💻','꽃','전설의','가'];
    for(let i=0;i<1500;i++) {
      const x=Math.floor(d()*32),y=Math.floor(d()*16);
      const r=put('P'+Math.floor(d()*10),x,y,s[Math.floor(d()*s.length)]);
      if(i%5===0 && r.born.length) {const a=r.born[0];g.heart(a.x,a.y,'C',a.version);}
      if(i%41===0) {
        const cell=w.getCell(x,y);
        if(cell)put('IME',x,y,'봄',{clear:[{x,y}]});
      }
    }
    assert(g.stats.weather>0);assert(g.stats.overwrite>0);
    out.mirror={events:1500,liveInk:g.ink,stats:g.stats,bites:g.forager.bites};
    ok('every normalized edit checked against World, expiry via conditionalDelete, 1500 mixed edits + IME');
  } finally{w.close();}
}
{
  let now=10000;
  const w=mk(()=>now);
  try {
    const a=w.applyWrite({id:'legacy',author:'A',x:1,y:1,epoch:w.epoch,text:'옛글'});
    now+=905001;
    w.applyWrite({id:'new',author:'B',x:1,y:1,epoch:w.epoch,text:'새'});
    assert.equal(expire(w),2);assert.equal(w.getCell(1,1).text,'새');
    assert.equal(w.getCell(3,1).text,'');
    assert.equal(a.seq,1);
    ok('legacy TTL clears only remaining wide letter after 905001ms');
  } finally{w.close();}
}
// Observe exactly what the unmodified DB persists. Never imply a durable v3 migration.
{
  const dir=mkdtempSync(join(tmpdir(),'literally-fixture-'));
  const storagePath=join(dir,'isolated.sqlite');
  let now=10000, w=mk(()=>now,{storagePath});
  try{
    const g=new Ecology(selected,w.width,w.height),put=mirror(w,g);
    const first=put('A',5,4,'꽃').born[0];
    g.heart(6,4,'B',first.version);
    now+=8*3600000;
    for(let i=0;i<5;i++)pruneRecords(w);
    w.close();w=mk(()=>now,{storagePath});
    const c=w.getCell(5,4);
    assert.equal(c.version,first.version);assert.equal(c.text,'꽃');
    out.restart={retainedText:c.text,version:c.version,engineHasHeartField:Object.hasOwn(c,'h'),
      wouldExpireUnderLegacy:w.expiredCandidates(now-905000).some(r=>r.version===c.version)};
    assert.equal(out.restart.wouldExpireUnderLegacy,true);
    ok('legacy retention/prune/reopen illustrates need for explicit versioned expiry and policy persistence');
  }finally{w.close();rmSync(dir,{recursive:true,force:true});}
}
{
  const dc=new DensityController(0,418);
  const query=(now,occupied,width=1024,height=512)=>dc.decide({now,occupied,width,height,lastResize:0});
  const korea=query(1000,418);assert.notEqual(korea.reason,'due');
  const grow=query(2000,16000);assert.equal(grow.mode,'grow');assert.equal(grow.reason,'due');
  const down=new DensityController(0,100);
  const sample=now=>down.decide({now,occupied:100,width:1152,height:512,lastResize:0});
  sample(1000);assert.notEqual(sample(30999).reason,'due');const shrink=sample(31000);
  assert.equal(shrink.reason,'due');assert.equal(shrink.mode,'shrink');
  out.density={koreaPct:100*korea.density,projectedPct:100*grow.projectedDensity,shrinkAtMs:31000};
  ok('production density defaults, local crowd alone, net growth forecast and 30 second shrink delay');
}
console.log(JSON.stringify(out,null,2));
