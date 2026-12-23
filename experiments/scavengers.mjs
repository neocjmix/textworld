// Deterministic, in-memory experiment. The real single-writer and the
// production encounter policy run with a virtual clock. No network or bots.
import {strict as assert} from 'node:assert';
import { World } from '../server/world.js';
import { Scavengers } from '../server/scavengers.js';
import { attachWeathering } from '../server/weathering/runtime.js';
import { chance } from '../server/scavenger-food.js';
let state=74103;
const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
const counts={},rolls=10000;
for (let minutes of [1,3,5,10]) {
  const mask=[];
  for (const first of [true,false]) {
    let hits=0;
    for(let i=0;i<rolls;i++)for(let j=0;j<(minutes*60-15)*.6;j++){
      if(random()<chance(first)){hits++;break;}
    }
    mask.push(hits/rolls);
  }
  counts[minutes]=mask;
}

function run(mode) {
  let now=100000;
  const w=new World({now:()=>now,width:128,height:64});
  attachWeathering(w);
  const entry=()=>({source:'public_ws',socket:{readyState:1},horizon:true,peer:{x:0,y:10},observer:{view:{cols:64,rows:36}}});
  const a=entry(),b=entry();
  for (let i=0;i<4;i++)w.applyWrite({x:116,y:5+i*3,text:'나무마을너머로바람이분다',author:'seed',id:'row'+i,epoch:w.epoch});
  const stock=w.ink/2;assert.equal(stock,48);now+=80000;
  let checks=0,interrupted=false,kind=null,goal=0,started=false,opened=0,seconds,heartTime,rapid=0;
  const events=[];
  const v=new Scavengers(w,{random,send:(sock,m)=>{events.push([sock===a.socket?a:b,m])}});
  const sight=who=>v.receive(who,{type:'sight',epoch:w.epoch,rect:{x:111,y:1,cols:36,rows:24},practice:mode==='preview'});
  const arrive=mode==='pair'?[a,b]:[a];
  for(const p of arrive){sight(p);p.visitAfter=now;}
  v.attempt([...v.eyes.values()],now,[]);
  const t=[...v.trips][0];kind=t.kind;goal=t.left;
  for(let tick=0;tick<1200;tick++){
    if(tick%30===0&&!interrupted)for(const p of arrive)sight(p);
    for(const [who,m] of events.splice(0)) {
      const ack=data=>v.receive(who,{type:'witness',id:m.id,epoch:m.epoch,...data});
      if(m.phase==='prepare')ack({ready:true});
      if(m.phase==='rise'){started=true;opened=now;ack({seen:true})}
      if(m.phase==='check'){
        checks++;
        if (mode!=='silent')ack({check:m.check});
        if(mode==='gone'){interrupted=true;v.drop(a)}
        if(mode==='spaced'&&checks<=3)v.heart(a);
        if(mode==='heart' && checks===1){v.heart(a);heartTime=now;rapid=1;}
        if(mode==='pair')v.heart(who);
      }
    }
    if(rapid && rapid<3 && now-heartTime>=960){v.heart(a);heartTime=now;rapid++;}
    v.tick();
    if(!v.trips.size)break;
    now+=80;
  }
  assert.ok(started && !v.trips.size);seconds=(now-opened)/1000;
  const erased=stock-w.ink/2;
  const debit=w.db.prepare('SELECT COALESCE(SUM(eaten),0) n FROM scavenger_meals').get().n;
  assert.equal(debit,erased);assert.ok(erased<=16 && erased<=goal);
  assert.ok([...w.cells.values()].filter(c=>c.text).every(c=>w.spanAt(c.x,c.y).length===2));
  if(!["ordinary","spaced"].includes(mode))assert.equal(erased,0,mode+" "+kind+" "+checks+" "+seconds);
  w.close();
  return {kind,goal,erased,seconds,checks};
}
const modes=['ordinary','silent','gone','heart','spaced','pair','preview'];
const results={};
for (const mode of modes) {
  const n=mode==='ordinary'?1200:80;
  const all=Array.from({length:n},()=>run(mode));
  const avg=(key,rows)=>Number((rows.reduce((r,x)=>r+x[key],0)/rows.length).toFixed(2));
  const summary=rows=>({samples:rows.length,goal:avg('goal',rows),erased:avg('erased',rows),max:Math.max(...rows.map(x=>x.erased)),seconds:avg('seconds',rows),met:rows.filter(x=>x.goal===x.erased).length});
  results[mode]=summary(all);
  if(mode==='ordinary')for(const kind of ['silk','bloom','lens'])results[kind]=summary(all.filter(x=>x.kind===kind));
}
console.log(JSON.stringify({rolls,counts,results},null,2));
