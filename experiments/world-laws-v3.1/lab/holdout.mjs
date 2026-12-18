import {V2} from './ecology.mjs';
import {candidate,unseen} from './candidate.mjs';
import {crowd,describe,pct,round} from './traffic.mjs';
import {fragmentRow} from './fragment.mjs';
const scenarios=[], fragments=[];
for(const [policy,cfg] of Object.entries({v2:V2,v3:candidate})){
  for (const people of [6,8,12,16,20]) for(const format of ['typed','mixed','batch'])
    for(const accept of (people===12 || people===16 ? [0,.6,1]:[.6])){
      const tests=unseen.map(seed=>crowd(cfg,{seed,people,format,accept}));
      const rates=tests.map(t=>pct(t.prior,t.n));
      scenarios.push({policy,people,format,accept,...describe(tests),
        minSeed:Math.min(...rates),maxSeed:Math.max(...rates),counts:tests.map(t=>[t.prior,t.n])});
    }
  for(const style of ['aligned','scatter','dust'])
    fragments.push({policy,...fragmentRow(cfg,{style,care:style==='aligned'?0:.15},unseen)});
}
const pairs=[];
for(const v3 of scenarios.filter(r=>r.policy==='v3')){
  const v2=scenarios.find(r=>r.policy==='v2'&&r.people===v3.people&&r.format===v3.format&&r.accept===v3.accept);
  const changes=v3.counts.map(([n,d],i)=>100*(n-v2.counts[i][0])/d);
  pairs.push({people:v3.people,format:v3.format,accept:v3.accept,
    v2:v2.priorPct,v3:v3.priorPct,delta:round(v3.priorPct-v2.priorPct),minDelta:round(Math.min(...changes)),
    maxDelta:round(Math.max(...changes)),wins:changes.filter(x=>x>0).length,losses:changes.filter(x=>x<0).length});
}
// Engineering gates chosen after screen and before running these distinct seeds.
// A fail is data to investigate. It must never be hidden by changing a threshold.
const target=scenarios.filter(r=>r.policy==='v3'&&r.people===12&&r.accept===.6);
const gates={
  priorAtLeast90:target.every(r=>r.priorPct>=90),
  completeAtLeast99:target.every(r=>r.completePct>=99),
  spareTwoAtLeast80:fragments.find(r=>r.policy==='v3' && r.style==='scatter').roomPct>=80,
  movesAtMostOne:target.every(r=>r.movesPerActor<=1),
  sixStayTogether:scenarios.filter(r=>r.policy==='v3'&&r.people===6).every(r=>r.movesPerActor===0)
};
console.log(JSON.stringify({candidate,seeds:unseen,gates,scenarios,pairs,fragments},null,2));
