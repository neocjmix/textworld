import {V2} from './ecology.mjs';
import {crowd,describe} from './traffic.mjs';
import {fragmentRow} from './fragment.mjs';
const rows=[],seeds=[13037,31373,66129];
for (const [memoryLines,writerHeadroom,contextSpan,relief] of [
  [10,.80,.5,2],[10,.70,.5,2],[10,.8,.75,2],[10,.8,.5,2.5],[10,.7,.5,2.5],
  [11,.80,.5,2],[11,.75,.75,2],[11,.8,.5,2.5],[12,.8,.5,2]]) {
  const cfg={...V2,memoryLines,writerHeadroom,contextSpan,relief,countSpan:1};
  const one={memoryLines,writerHeadroom,contextSpan,relief,traffic:[],fragments:[]};
  for (const people of [12,16,20]) for (const format of ['typed','mixed','batch'])
    one.traffic.push({people,format,...describe(seeds.map(seed=>crowd(cfg,{seed,people,format})))});
  for(const style of ['scatter','dust']) one.fragments.push(fragmentRow(cfg,{style,care:.15},seeds));
  rows.push(one);
}
console.log(JSON.stringify(rows,null,2));
