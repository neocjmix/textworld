import test from 'node:test';
import assert from 'node:assert/strict';
import {Ecology,V2,age,opacity,head,line,densityBand} from './ecology.mjs';
import {Resident,signal} from './social.mjs';
import {selected} from './chosen.mjs';
import {suggestion} from './candidate.mjs';
import {fragment} from './fragment.mjs';
import {verificationSeeds} from './chosen.mjs';

test('idle world and remote activity do not fade local letters',()=>{
  const e=new Ecology(selected), h=e.commit('A',[head(1,1)]).born[0];
  e.tick(1e12);
  for(let i=0;i<200;i++)e.commit('B',line(400,320+i%16));
  assert(e.has(h)); assert.equal(h.r,0);
});
test('same footprint rewritten 500 times has only one live weight',()=>{
  const g=new Ecology(selected),h=g.commit('a',[head(0,0)]).born[0];
  for(let i=0;i<500;i++)g.commit('b',[head(3,3)]);
  assert.equal(g.ink,4);assert.equal(h.r,0);
  assert(g.commit('b',[head(4,3)],{version:g.seq}).ignored);
  assert.equal(g.ink,4);
});
test('one touch on tail, repeated hearts and direct replacement',()=>{
  const g=new Ecology(selected),h=g.commit('A',[head(1023,1)]).born[0];
  for(let i=0;i<100;i++)assert.equal(g.heart(0,1,i,h.version),!i);
  assert.equal(h.h,2);assert.equal(g.seq,1);
  const newH=g.commit('B',[head(0,1,'X',1)]).born[0];
  assert(!g.has(h));assert.equal(newH.h,0);
  assert(!g.heart(0,1,'C',h.version));assert(!g.heart(0,1,'C',newH.version,5));
  assert.equal(g.traces.size,1);
});
test('eight-column preview is atomic across versions and seams',()=>{
  const e=new Ecology(selected), a=e.commit('A',line(1020,0,5)).born;
  assert(!e.careRun(1020,0,'B',a.map(h=>h.version),0));
  assert(a.every(g=>!g.h));
  assert(!e.careRun(1020,0,'B',[1,1,1,8],0));
  assert(a.every(g=>!g.h));
  assert(e.careRun(1020,0,'B',[1,1,1,1],0));assert.equal(e.stats.care,8);
  assert.equal(e.ink,10);
});
test('age and opacity follow one common scale',()=>{
  for(const [h,d,end] of [[0,0,10],[0,1,9],[2,0,12],[2,1,11]]){
    assert.equal(age({r:end-1,h,d}),9);
    assert.equal(opacity({r:end-1,h,d}),.30);
    assert.equal(opacity({r:end,h,d}),0);
  }
  assert.equal(opacity({r:8,h:2,d:0}),.72);
});
test('regular public writing ages oldest; heart buys two further 16-column events',()=>{
  for(const withHeart of [true,false]){
    const e=new Ecology(selected),h=e.commit('A',[head(0,0)]).born[0];
    if(withHeart)e.heart(0,0,'B',h.version);
    const end=withHeart?12:10;
    for(let i=1;i<=end;i++){
      e.commit('b',line(0,i));
      assert.equal(e.has(h),i<end);
    }
  }
});
test('automatic source cannot erase a human via whitespace or tail, never fuels weather',()=>{
  const e=new Ecology(selected);
  const h=e.commit('A',[head(3,0)]).born[0];
  for(let i=0;i<40;i++){
    assert(e.commit('gm',[head(4,0,' ',1)],{source:'automatic'}).blocked);
    e.commit('gm',[head(10,i%10,'꽃')],{source:'automatic'});
  }
  assert.equal(e.ink,2);assert.equal(e.automatic,20);assert.equal(h.r,0);
  assert(!e.heart(10,0,'a',e.at(10,0).version));assert.equal(e.traces.size,0);
});
test('resident gives way, no backlog and no recursive signal',()=>{
  const e=new Ecology(selected),b=new Resident(e);
  const a={cells:[head(1,0)],kind:'sticker',stimulus:1};
  assert.equal(b.attempt({...a,humans:0}),'quiet');
  assert.equal(b.attempt({...a,humans:1}),'placed');
  assert.equal(b.attempt({...a,humans:1}),'quiet');
  assert.equal(b.attempt({...a,humans:2,mutual:true,stimulus:2}),'yield');
  assert.deepEqual(signal(0,new Map([[0,[1]],[1,[0,2]],[2,[3]]]),2),[0,1,2]);
  assert.equal(e.ink,0);
});
test('two layouts with equal ink have different room',()=>{
  const a=new Ecology(selected), b=new Ecology(selected);
  for(let y=0;y<2;y++)a.commit('a',line(0,y,16));
  for(let y=0;y<16;y++)b.commit('a',[3,11,19,27].map(x=>head(x,y,'!',1)));
  assert.equal(a.ink,b.ink);assert.equal(a.view(0,0).V,28);
  assert.equal(b.view(0,0).V,0);assert.equal(suggestion(b),4);
});
test('full-budget writer signal catches interleaved batches missed by half budget',()=>{
  for(const [cfg,J] of [[V2,3],[selected,0]]){
    const e=new Ecology(cfg);
    for(let i=0;i<12;i++)e.commit(i,line(0,i));
    assert.equal(e.view(0,0).J,J);
  }
});
test('hard cap evicts a whole version and no adjacent glyph',()=>{
  const e=new Ecology({...selected,limit:20});
  e.commit('A',line(0,0));
  e.commit('B',line(512,256));
  assert.equal(e.ink,16);assert.equal(e.stats.limit,16);
  assert.equal(e.at(0,0),undefined);assert.equal(e.at(512,256).author,'B');
});
test('trace contains no text, fades by public ink, not wall time',()=>{
  const e=new Ecology(selected);
  e.commit('A',[head(0,0)]);e.commit('B',[head(0,0)]);
  e.tick(1e10); assert.equal(e.traces.size,1);
  assert.deepEqual(Object.keys(e.traces.get('0:0')).sort(),['kind','version']);
  for(let y=1;y<=10;y++)e.commit('C',line(0,y));
  assert.equal(e.traces.size,0);
});
test('spent warning cannot follow a new glyph at the same address',()=>{
  const e=new Ecology(selected);
  const cells=[];
  for(let y=0;y<16;y++)for(const x of [7,16,25])cells.push(head(x,y,'!',1));
  e.commit('A',cells);
  const g=e.at(16,0); g.protected=false; g.r=8; // staged precondition for one isolated rule
  const f=e.forager,w=g.windows.find(w=>w.x===0 && w.y===0 && !w.large);
  f.earned(g.zone,64);f.propose(e,new Set([w]));assert(g.warned);assert.equal(f.warned,1);
  e.tick(1e9);assert(e.has(g));e.commit('B',[head(16,0,'X',1)]);
  assert.equal(f.zones.get(g.zone).pending,null);
  assert.equal(e.at(16,0).d,0);assert.equal(f.bites,0);
});
test('natural warnings and bites stay within the earned budget',()=>{
  let count=0;
  for(const seed of verificationSeeds){
    const r=fragment(selected,{seed});
    assert(r.biteCols<=r.warnings*8 && r.warnings*64<=r.charged);
    assert(r.bites<=r.warnings);count+=r.bites;
  }
  assert(count>0);
});
test('parameter bounds and density hysteresis',()=>{
  assert.throws(()=>new Ecology({memoryLines:0}));
  assert.throws(()=>new Ecology({careSteps:50}));
  assert.throws(()=>new Ecology({writerHeadroom:NaN}));
  assert.deepEqual(densityBand(.04),{lower:.02,target:.04,upper:.065});
});

test('hearts never stall at rank 11 after natural turnover',()=>{
  for (const renewedGrace of [false,true]){
    const e=new Ecology({...selected,renewedGrace});
    const h=e.commit('A',[head(0,0)]).born[0];
    e.heart(0,0,'A',h.version);
    for(let n=0;n<200;n++)e.commit('B',line(0,1+n%13));
    assert.equal(e.has(h),!renewedGrace);
    if(!renewedGrace) assert.equal(h.r,11);
  }
});
test('reusing one address during grace never spends a second step',()=>{
  const e=new Ecology(selected);
  const h=e.commit('A',[head(0,0)]).born[0];
  e.heart(0,0,'A',h.version);
  for(let n=1;n<=10;n++)e.commit('b',line(0,n));
  assert.equal(h.r,10);assert.equal(h.grace.raw,10);
  for(let n=0;n<500;n++)e.commit('b',[head(0,11)]);
  assert(e.has(h));assert.equal(h.r,10);
  for(let n=0;n<50;n++)e.commit('C',line(500,300+n%10));
  assert.equal(h.r,10);
  e.commit('b',line(0,11));assert.equal(h.r,11);
  e.commit('b',line(0,12));assert(!e.has(h));
});
