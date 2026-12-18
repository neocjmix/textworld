import {V2} from './ecology.mjs';
import {crowd,describe} from './traffic.mjs';
const rows=[];
for (const memoryLines of [8,10,12,14,16]) {
  for (const [writerHeadroom,countSpan] of [[.8,.5],[.7,1],[.8,1],[.9,1]]) {
    const cfg={...V2,memoryLines,countSpan,writerHeadroom};
    for (const people of [6,8,12,16,20]) for (const format of ['typed','batch']) {
      const tests=[13037,31373,66129].map(seed=>crowd(cfg,{seed,people,format}));
      rows.push({memoryLines,writerHeadroom,countSpan,people,format,...describe(tests)});
    }
  }
}
console.log(JSON.stringify(rows,null,2));
