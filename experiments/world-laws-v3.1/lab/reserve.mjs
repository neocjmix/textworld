import {release} from './release.mjs';
import {crowd,describe} from './traffic.mjs';
const seeds=[13037,31373,66129,70583,117893,339121],rows=[];
for(const openFloor of [0,.25,.5])for(const people of [12,16,20])
  rows.push({openFloor,people,...describe(seeds.map(seed=>crowd({...release,openFloor},{seed,people,format:'typed',accept:0})))});
console.log(JSON.stringify({seeds,rows},null,2));
