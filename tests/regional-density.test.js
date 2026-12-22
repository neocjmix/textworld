import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONAL, sampleDistrict, districtArea, allocate, district, RegionalDensity, RegionalInk } from '../server/regional-density.js';
import { DensityController } from '../server/density.js';
import { World } from '../server/world.js';

const key = district({x:3492,y:399}), other = district({x:2080,y:288});
const base = {width:4096,height:2048};
const day = 86400000;

test('no expansion for a rush, a single list of keywords or one occupied cell', () => {
  const check = (now, ink, authors, before) => sampleDistrict({now,area:4096,extra:0,ink,authors,before});
  let s = check(0,340,3);
  assert.equal(s.delta,0);
  s = check(100000,40,2,s.state);
  assert.equal(check(180000,340,3,s.state).delta,0);
  assert.equal(check(day,340,1,check(0,340,1).state).delta,0);
  assert.equal(check(180000,340,3,check(0,340,3).state).delta,8);
});

test('24h sustained vacancy precedes a 72h half life; recovery cancels the entire quiet interval', () => {
  const check = (now, ink, before, area=14400) => sampleDistrict({now,area,extra:64,ink,authors:4,before});
  const low = check(0,10);
  assert.equal(check(day-1,0,low.state).delta,0);
  const back = check(day-1,350,low.state);
  assert.equal(back.state.low,undefined);
  assert.equal(check(2*day,0,back.state).delta,0);
  assert.equal(check(day+1,0,low.state).delta,-1);
  let s=low.state, extra=64;
  for (let h=1;h<=96;h++) {
    const now=h*3600000;
    const v=sampleDistrict({now,area:(64+.875*extra)**2,extra,ink:0,authors:0,before:s});
    s=v.state;
    if (v.delta) { extra+=v.delta; s.last=now; }
  }
  assert.ok(extra>=31 && extra<=34);
  // More room elsewhere alone cannot initiate a local decline.
  assert.equal(check(day,320,undefined,30000).state.low,undefined);
});

test('new land adds an independent floor to global contraction', () => {
  const local=allocate(base,{key,delta:64}), both=allocate(local,{key:other,delta:64});
  assert.ok(districtArea(local,key)>3*4096);
  assert.ok(districtArea(both,key)>=districtArea(local,key)-1);
  const abroad=allocate(both,{key,delta:-64});
  assert.deepEqual(abroad.geography,[[2080,288,64,64]]);
  assert.deepEqual(allocate(abroad,{key:other,delta:-64}),{...base,geography:[]});
  const ctrl=new DensityController(0,0);
  for(const now of [1,100000,day]) {
    const m=ctrl.decide({...local,floor:local,now,lastResize:0,occupied:0});
    assert.notEqual(m.reason,'due');
  }
});

test('live density counts browser glyph area exactly and keeps clocks across a restart', t => {
  const world = new World(base);
  t.after(()=>world.close());
  const ink = new RegionalInk(world);
  const put=(id,text,y=399,who='w')=>{
    const cells=world.applyWrite({author:who,id,text,x:3492,y,epoch:world.epoch}).cells;
    ink.changed(cells);
  };
  put('w:input:1','가A ');
  assert.equal(ink.bins.get(key).total,3);
  put('w:input:2',' x ');
  assert.equal(ink.bins.get(key).total,1);
  put('w:play:3','실험');
  put('w:invitation:4','봇');
  assert.equal(ink.bins.size,0);
  for(let i=0;i<16;i++){
    const who=i%2?'a':'b';
    put(who+':input:'+(10+i),'가나다라마바아자차카',400+i,who);
  }
  const first = new RegionalDensity(world,{maxWidth:8192,maxHeight:4096});
  assert.equal(first.observe(0),null);
  const second = new RegionalDensity(world,{maxWidth:8192,maxHeight:4096});
  const next=second.observe(REGIONAL.warmupMs);
  assert.equal(next.key,key);
  assert.equal(next.delta,8);
});
