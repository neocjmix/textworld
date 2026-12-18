import {V2} from './ecology.mjs';
import {release,finalSeeds as seeds} from './release.mjs';
import {crowd,describe,round} from './traffic.mjs';
import {fragmentRow} from './fragment.mjs';
const results=[],fragments=[];
const arms={v2:V2,v3:release};
for(const [arm,cfg] of Object.entries(arms)){
  for (const people of [6,8,12,16,20]) for(const format of ['typed','mixed','batch'])
    for(const accept of (people===12 ? [0,.3,.6,1]:people>=16?[0,.6]:[.6])){
      const tests=seeds.map(seed=>crowd(cfg,{seed,people,format,accept}));
      results.push({arm,people,format,accept,...describe(tests),counts:tests.map(t=>[t.prior,t.n])});
    }
  for(const style of ['aligned','scatter','dust'])
    fragments.push({arm,...fragmentRow(cfg,{style,care:style==='aligned'?0:.15},seeds)});
}
const summary=results.filter(r=>r.arm==='v3').map(row=>{
  const {people,format,accept}=row;
  const old=results.find(x=>x.arm==='v2'&&x.people===people&&x.format===format&&x.accept===accept);
  const deltas=row.counts.map(([n,d],i)=>100*(n-old.counts[i][0])/d);
  return {people,format,accept,priorV2:old.priorPct,priorV3:row.priorPct,
    delta:round(row.priorPct-old.priorPct),wins:deltas.filter(d=>d>0).length,losses:deltas.filter(d=>d<0).length,
    completeV3:row.completePct,roomV2:old.roomPct,roomV3:row.roomPct,movesV3:row.movesPerActor,
    count:row.counts.reduce((n,[x])=>n+x,0),total:row.samples};
});
const primary=summary.filter(x=>x.people===12&&x.accept===.6);
const gates={primaryComplete:primary.every(r=>r.completeV3>=99),
  primaryPrior:primary.every(r=>r.priorV3>=90),
  scatterRoom:fragments.find(f=>f.arm==='v3'&&f.style==='scatter').roomPct>=80,
  soloSiteSix:summary.filter(x=>x.people===6).every(x=>x.movesV3===0),
  voluntaryShift:primary.every(x=>x.movesV3<=1),
  crowdedPrior:summary.filter(x=>x.people===12&&x.accept===0).every(x=>x.priorV3>=85),
  crowdedRoom:summary.filter(x=>x.people===12&&x.accept===0).every(x=>x.roomV3>=40)};
console.log(JSON.stringify({seeds,arms,gates,summary,fragments,results},null,2));
