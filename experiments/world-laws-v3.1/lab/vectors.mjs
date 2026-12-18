// Stable synthetic input and output vectors for a second, independent implementation.
// Captures only fixture data and never reaches a server. Coordinates are zero-based.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Ecology, head, line, age} from './ecology.mjs';
import {selected,verificationSeeds} from './chosen.mjs';
import {random} from './traffic.mjs';
import assert from 'node:assert/strict';
const hash=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');
function digest(game) {
  return hash([...game.all].sort((a,b)=>a.y-b.y || a.x-b.x).map(
    g=>[g.x,g.y,g.width,g.text,g.author,g.version,g.source,g.r,g.h,g.d,age(g)]));
}
function record(name,actions,options={}) {
  const e=new Ecology({...selected,...options});
  const events=[];
  for(const event of actions){
    const [type,...args]=event;
    const before=e.seq;
    const result=e[type](...args);
    const expected={seq:e.seq,ink:e.ink,automatic:e.automatic,liveHash:digest(e),
      deleted:result?.gone?.map(g=>[g.x,g.y,g.version]).sort((a,b)=>a[1]-b[1]||a[0]-b[0])??[],
      bites:e.forager.bites,warnings:e.forager.warned,blocked:!!result?.blocked,
      ignored:!!result?.ignored};
    if(type==='heart'||type==='careRun')expected.accepted=result;
    if(type!=='commit')assert.equal(before,e.seq);
    events.push({event,expected});
  }
  return {name,options,events};
}
const cases=[];
cases.push(record('torus-and-stale',[
 ['commit','a',[head(1023,0,'봄')]],['heart',0,0,'b',1],['heart',1023,0,'c',1],
 ['commit','bot',[head(0,0,' ',1)],{source:'automatic'}],
 ['commit','a',[head(5,5)],{version:1}],['commit','b',[head(0,0,'Y',1)]],
 ['heart',0,0,'d',1],['commit','a',[head(0,0)],{epoch:3}],
 ['tick',86400000],['commit','gm',[head(5,5,'꽃')],{source:'automatic'}]
]));
const heart=[['commit','a',[head(0,0,'집')]],['heart',1,0,'b',1]];
for(let i=1;i<=10;i++)heart.push(['commit','b',line(0,i)]);
for(let i=1;i<=8;i++)heart.push(['commit','b',[head(0,11)]]);
heart.push(['tick',86400000],['commit','a',line(444,411)],['commit','b',line(0,11)],['commit','b',line(0,12)]);
cases.push(record('heart-after-turnover',heart));
cases.push(record('capacity',[
  ['commit','a',line(0,0)],['commit','b',line(400,20)],['commit','c',line(0,0,2)]
],{limit:24}));
const typed=[];
for(let turn=0;turn<4;turn++)for(let k=0;k<8;k++)for(let a=0;a<12;a++){
  const slot=(turn*12+a)%32;
  typed.push(['commit','p'+a,[head(slot%2*16+k*2,(Math.floor(slot/2)*7)%16)]]);
}
cases.push(record('twelve-in-one-square',typed));
// Find an actual bite from deterministic, unconstrained independent writes.
for(const seed of verificationSeeds) {
  const e=new Ecology(selected),d=random(seed),events=[];
  for(let i=0;i<640;i++){
    const q=d(),y=Math.floor(16*d()),n=1+Math.floor(3*d());
    const cells=line(Math.floor((33-n*2)*q),y,n),a=Math.floor(d()*6);
    events.push(['commit',a,cells]);
    const {born}=e.commit(a,cells);
    if(d()<.15){
      const args=[born[0].x,y,47,born.map(b=>b.version),e.epoch];
      events.push(['careRun',...args]);e.careRun(...args);
    }
    if(e.forager.bites)break;
  }
  if(e.forager.bites) {
    cases.push(record('real-warning-through-bite',events));break;
  }
}
assert.equal(cases.length,5);
assert(cases.at(-1).events.at(-1).expected.bites>0);
const output={format:1,world:{width:1024,height:512,epoch:0},profile:selected,cases};
if(process.argv.includes('--check')){
  assert.deepEqual(output,JSON.parse(readFileSync(new URL('../data/vectors.json',import.meta.url))));
  console.log('Matched',cases.length,'cases and',cases.reduce((n,c)=>n+c.events.length,0),'event results.');
}else console.log(JSON.stringify(output));
