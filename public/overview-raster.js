import { CHART, geography } from '../shared/geography.js';
import { LAND_WIDTH, LAND_HEIGHT, LAND_BITS } from './overview-land.js';
const wrapUnit = v => v - Math.floor(v);
export const land = (() => {
  const raw = atob(LAND_BITS), out = new Float32Array(LAND_WIDTH * LAND_HEIGHT);
  for (let k = 0; k < out.length; k++) out[k] = (raw.charCodeAt(k >> 3) >> (k & 7)) & 1;
  return out;
})();
export function bilinear(grid, cols, rows, u, v) {
  const x = wrapUnit(u) * cols - .5, y = wrapUnit(v) * rows - .5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i, j) => grid[((j % rows + rows) % rows) * cols + ((i % cols + cols) % cols)];
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

const W=LAND_WIDTH,H=LAND_HEIGHT;

// The inverse projects onto the continuous lift of the torus. Interpolate
// those coordinates before wrapping, not land/water coverage after it.
// The preview has full shoreline resolution and a coarser deformation mesh.
export function sampleLand(world,preview=false) {
  const map=geography(world),field=new Float32Array(W*H);
  const X=world.width/W,Y=world.height/H;
  const sample=(x,y)=>bilinear(land,W,H,x/CHART.width,y/CHART.height);
  const size=4, nx=W/size+1,ny=H/size+1;
  const count=preview?nx*ny:field.length;
  const coords=preview?new Float64Array(count*2):null;
  let k=0;
  // Traverse columns first: the first inverse solve can reuse its weights
  // for an entire column. The output stays in row-major order.
  function fill(budget=Infinity) {
    const until=Math.min(count,k+budget);
    for(;k<until;k++) {
      if(!preview) {
        const x=Math.floor(k/H),y=k%H;
        const point=map.inverse((x+.5)*X,(y+.5)*Y);
        field[y*W+x]=sample(point.x,point.y);
        continue;
      }
      const u=Math.floor(k/ny),v=k%ny;
      const point=map.inverse((size*u+.5)*X,(size*v+.5)*Y);
      coords[2*k]=point.x;coords[2*k+1]=point.y;
      if(!u || !v) continue;
      const A=2*(k-ny-1), B=A+2*ny, C=A+2;
      for(let j=0;j<size;j++) {
        const t=j/size;
        const left=coords[A]+t*(coords[C]-coords[A]);
        const top=coords[A+1]+t*(coords[C+1]-coords[A+1]);
        const dx=(coords[B]+t*(point.x-coords[B])-left)/size;
        const dy=(coords[B+1]+t*(point.y-coords[B+1])-top)/size;
        const start=((v-1)*size+j)*W+(u-1)*size;
        for(let i=0;i<size;i++) field[start+i]=sample(left+i*dx,top+i*dy);
      }
    }
    return k>=count;
  }
  return {field,fill};
}
