import {candidate} from './candidate.mjs';
import {crowd,describe} from './traffic.mjs';
import {fragmentRow} from './fragment.mjs';
const final=process.argv.includes('--confirm');
const seeds=final?[31117,80203,260111,439051,777733,977981]:[13037,31373,66129];
const out=[];
for(const relief of (final?[2,2.5]:[2,2.5,3])){
  const cfg={...candidate,relief}, traffic=[],fragments=[];
  for(const people of (final?[6,8,12,16,20]:[12,16]))
    for(const format of (final?['typed','mixed','batch']:['typed','batch']))
      for(const accept of [0,.6]) {
        const tests=seeds.map(seed=>crowd(cfg,{seed,people,format,accept}));
        traffic.push({people,format,accept,...describe(tests),counts:tests.map(t=>[t.prior,t.n])});
      }
  for(const style of ['aligned','scatter','dust'])
    fragments.push(fragmentRow(cfg,{style,care:style==='aligned'?0:.15},seeds));
  out.push({relief,traffic,fragments});
}
console.log(JSON.stringify({seeds,out},null,2));
