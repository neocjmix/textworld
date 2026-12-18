import {candidate} from './candidate.mjs';
import {crowd,describe} from './traffic.mjs';
import {fragmentRow} from './fragment.mjs';
const final=process.argv.includes('--confirm');
const seeds=final?[51653,483361,715525,840677,926057,998111]:[13037,31373,66129];
const out=[];
for(const elastic of (final?[0,.5]:[0,.25,.5,.75])){
  const cfg={...candidate,elastic}, traffic=[],fragments=[];
  for(const people of (final?[6,12,16,20]:[12,16]))
    for(const format of (final?['typed','mixed','batch']:['typed','batch']))
      for(const accept of [0,.6]) {
        const tests=seeds.map(seed=>crowd(cfg,{seed,people,format,accept}));
        traffic.push({people,format,accept,...describe(tests),counts:tests.map(t=>[t.prior,t.n])});
      }
  for(const style of ['aligned','scatter','dust'])
    fragments.push(fragmentRow(cfg,{style,care:style==='aligned'?0:.15},seeds));
  out.push({elastic,traffic,fragments});
}
console.log(JSON.stringify({seeds,out},null,2));
