import {Ecology,V2,head,line,limits} from './ecology.mjs';
import {Resident} from './social.mjs';
import {selected as release,verificationSeeds as finalSeeds} from './chosen.mjs';
import {fragmentRow} from './fragment.mjs';
import {random,round,pct} from './traffic.mjs';

const fragments=[];
for(const care of [0,.15,1])for(const forageEvery of [0,32,64,128]){
  fragments.push(fragmentRow({...release,forageEvery},{style:'scatter',care},finalSeeds));
}
for(const careSteps of [0,1])fragments.push(fragmentRow({...release,careSteps},{style:'scatter',care:.15},finalSeeds));

function returning(cfg,gap) {
  let samples=0,any=0,full=0,room=0;
  for(const seed of finalSeeds){
    const world=new Ecology(cfg),rnd=random(seed);
    for(let i=0;i<150;i++){
      const ts=i*gap;
      world.tick(ts);
      if(i>=50){
        const rows=new Map();
        for(const g of world.all) rows.set(g.version,(rows.get(g.version)??0)+g.width);
        const n=[...rows.values()].filter(x=>x===16).length;
        full+=n;any+=+(n>0);samples++;
        room+=+(world.view(0,0).V>=2);
      }
      const empty=[];
      for(let slot=0;slot<32;slot++) if(!world.at(slot%2*16,Math.floor(slot/2))) empty.push(slot);
      const j=rnd()<.8&&empty.length?empty[Math.floor(rnd()*empty.length)]:Math.floor(rnd()*32);
      world.commit('visitor-'+i,line(j%2*16,Math.floor(j/2)),{ts});
    }
  }
  return {gapSeconds:gap/1000,samples,anyPct:pct(any,samples),full:round(full/samples),roomPct:pct(room,samples)};
}
const reentry=[];
for(const [arm,cfg] of Object.entries({ttl:{...V2,mode:'ttl'},v2:V2,v31:release})) {
  for(const gap of [28800000,300000,5000])reentry.push({arm,...returning(cfg,gap)});
}
// Nominal rev.21 opportunities rounded to 533 per day. Only coalesced external human
// signals can authorize writes. The GM's placements are synthetic, not a replay.
const bots=[];
for(const botFootprint of [0,.5,1,1.5]){
  const cfg={...release,botFootprint}, w=new Ecology(cfg),gm=new Resident(w);
  const original=w.commit('A',line(0,0)).born;
  const examples={};
  let max=0,whenEmpty=0,whenMutual=0,last=0;
  for(let t=0;t<533;t++) {
    const humans=t<400?0:t<500?1:2;
    if(humans && t%5===0)last++;
    const kind=t%4===0?'speech':'sticker';
    const cells=kind==='speech'?line(0,t%16):[head((t%8)*2,t%16,'꽃')];
    const outcome=gm.attempt({humans,mutual:humans===2,stimulus:last,kind,cells});
    examples[outcome]=(examples[outcome]||0)+1;
    if(outcome==='placed' && !humans)whenEmpty++;
    if(outcome==='placed' && humans===2)whenMutual++;
    max=Math.max(max,w.automatic);
  }
  bots.push({botFootprint,ceiling:limits(418,cfg),examples,whenEmpty,whenMutual,max,publicInk:w.ink,
    intact:original.every(g=>w.has(g)&&g.r===0)});
}
console.log(JSON.stringify({seeds:finalSeeds,fragments,reentry,bots},null,2));
