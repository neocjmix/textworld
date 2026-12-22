import { REGION, chunkColumns } from '../shared/regions.js';
import { wrap } from '../shared/world.js';

// Distance to the nearest *possible* ink in a chunk. Never compare against
// its actual letters outside the subscription. Both sides of the seam can
// have a partial last bin as soon as the chart has grown by one row.
function gaps(at,size,step,reach) {
  const out=[];
  let cursor=wrap(at-step*reach,size);
  let remaining=Math.min(2*step*reach+1,size);
  while(remaining>0) {
    const k=Math.floor(cursor/step), start=k*step, end=Math.min(start+step,size);
    const gap=at<start ? Math.min(start-at,at+size-end+1) :
      at>=end ? Math.min(at-end+1,start+size-at) : 0;
    out.push([k,(gap/step)**2]);
    remaining-=end-cursor;
    cursor=end===size?0:end;
    if (cursor>=out[0][0]*step && cursor<(out[0][0]+1)*step) break;
  }
  return out;
}

// At normal zoom one deliberate swipe covers about a region. A quiet
// neighbourhood can afford most of one extra swipe. Retain a hard local
// bound in both cases, including the diagonal. The scale stays in cells
// as geography grows. A bigger city can develop its own neighbourhoods.
export function inkRange({width,height},x,y,alone) {
  const radius=alone ? 3.75 : 3;
  const cols=chunkColumns(width);
  const xs=gaps(x,width,REGION.cols,radius), ys=gaps(y,height,REGION.rows,radius);
  const bins=[];
  for(const [row,dy] of ys)for(const [col,dx] of xs) {
    const distance=dx+dy;
    if(distance<=radius*radius) bins.push({index:row*cols+col,distance});
  }
  return bins.sort((a,b)=>a.distance-b.distance);
}
