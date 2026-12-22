// Translate identical displacements across every offset within a bin and
// across two seams. No sampled users or coordinates from the public world.
import { inkRange } from '../server/ink-range.js';
import { chunkOf, REGION } from '../shared/regions.js';
import { wrap } from '../shared/world.js';

const distances=[[96,0],[0,48],[0,52],[32,57],[80,32],[0,60],[112,16],
 [110,49],[144,61],[0,80],[6,87],[175,0]];
const gap=(a,b,n)=>Math.min(Math.abs(a-b),n-Math.abs(a-b));
for (const [width,height,edge] of [[4096,2048,false],[4143,2095,true],[4097,2049,true]]) {
  const w={width,height};
  const cases=distances.map(([x,y])=>({x,y,old:0,four:0,quiet:0,normal:0,n:0}));
  let max=0;
  for(let i=0;i<REGION.cols;i++)for(let j=0;j<REGION.rows;j++)for(const direction of [-1,1]) {
    const x=edge?(direction<0?i:width-1-i):512+i,y=edge?(direction<0?j:height-1-j):256+j;
    const list=inkRange(w,x,y,true);
    max=Math.max(max,list.length);
    for(const t of cases) {
      const tx=wrap(x+t.x*direction,width),ty=wrap(y+t.y*direction,height);
      const key=chunkOf(tx,ty,width);
      const found=list.find(p=>p.index===key);
      const k=Math.max(gap(x>>5,tx>>5,Math.ceil(width/32)),gap(y>>4,ty>>4,Math.ceil(height/16)));
      if(k<=3)t.old++;
      if(k<=4)t.four++;
      if(found)t.quiet++;
      if(found?.distance<=9)t.normal++;
      t.n++;
    }
  }
  console.log(width,height,edge?'seam':'interior',cases[0].n,'offsets, max bins',max);
  console.table(cases.map(({n,...row})=>row));
}
