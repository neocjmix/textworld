import { gpsToCell,wrap } from '../shared/world.js';
import { CHART, geography, cellChart, chartCell } from '../shared/geography.js';

export const KOREA=Object.freeze({south:33.0,north:38.7,west:124.5,east:131.0});
export const PACE_REFERENCE=Object.freeze({width:1024,height:512});
const cache=new WeakMap();
const rand=(n,random)=>Math.floor(random()*n);
const index=(p,w)=>p.y*w.width+p.x;

// A rectangular GPS range becomes a curved patch of paper. Two opposite
// corners need not even be in x order. Use the inverse chart for membership
// and keep the cells along the four edges, whose centres may lie just outside.
export function homeShape(box,world) {
  const {width,height,geography:areas}=world;
  const old=cache.get(world);
  if(old && old.box===box && old.width===width && old.height===height && old.areas===areas) return old.shape;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  let contains,centre,area;
  if(!areas?.length) {
    const nw=gpsToCell(box.north,box.west,world),se=gpsToCell(box.south,box.east,world);
    x0=nw.x; x1=x0+wrap(se.x-nw.x,width); y0=nw.y; y1=se.y;
    area=(x1-x0+1)*(y1-y0+1);
  } else {
    const map=geography(world);
    const X=lon=>(lon+180)*CHART.width/360;
    const Y=lat=>(1-Math.sin(lat*Math.PI/180))*CHART.height/2;
    const left=X(box.west),right=X(box.east)+(box.east<box.west?CHART.width:0);
    const top=Y(box.north),bottom=Y(box.south);
    const edge=new Set();
    let twice=0;
    const origin=map.forward(left,top);
    let prev=origin;
    // Integrate oriented area on the lift. Count every tile touched by
    // each short segment, including crossings at corners of the raster.
    function add(x,y) {
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
      edge.add(wrap(y,height)*width+wrap(x,width));
    }
    function segment(next) {
      const ax=Math.floor(prev.x),ay=Math.floor(prev.y),bx=Math.floor(next.x),by=Math.floor(next.y);
      add(bx,by);
      if(ax!==bx && ay!==by) {
        const tx=(Math.max(ax,bx)-prev.x)/(next.x-prev.x);
        const ty=(Math.max(ay,by)-prev.y)/(next.y-prev.y);
        if(tx<=ty) add(bx,ay);
        if(ty<=tx) add(ax,by);
      }
      twice+=(prev.x-origin.x)*(next.y-origin.y)-(prev.y-origin.y)*(next.x-origin.x);
      prev=next;
    }
    function visit(x,y,u,v,depth=0) {
      const p=map.forward(u,v);
      if(depth<18 && (Math.max(Math.abs(x-u),Math.abs(y-v))>.5 ||
          Math.max(Math.abs(p.x-prev.x),Math.abs(p.y-prev.y))>.5)) {
        const a=(x+u)*.5,b=(y+v)*.5;
        visit(x,y,a,b,depth+1); visit(a,b,u,v,depth+1);
      } else segment(p);
    }
    visit(left,top,right,top); visit(right,top,right,bottom);
    visit(right,bottom,left,bottom); visit(left,bottom,left,top);
    area=Math.abs(twice)*.5;
    centre=chartCell((left+right)/2,(top+bottom)/2,world);
    contains=p=>{
      if(edge.has(index(p,world))) return true;
      const at=cellChart(p.x,p.y,world);
      return wrap(at.x-left,CHART.width)<=right-left && at.y>=top && at.y<=bottom;
    };
  }
  const cols=x1-x0+1,rows=y1-y0+1;
  const shape={
    bounds:{x0:wrap(x0,width),x1:wrap(x1,width),y0:wrap(y0,height),y1:wrap(y1,height)},
    span:Math.max(cols,rows),area,
    has(p) {
      if(wrap(p.x-x0,width)>=cols || wrap(p.y-y0,height)>=rows) return false;
      return !contains || contains(p);
    },
    point(random=Math.random) {
      for(let k=0;k<16;k++) {
        const p={x:wrap(x0+rand(cols,random),width),y:wrap(y0+rand(rows,random),height)};
        if(!contains || contains(p)) return p;
      }
      return {...centre};
    },
  };
  cache.set(world,{box,width,height,areas,shape});
  return shape;
}

export const territoryCells=(box,world)=>homeShape(box,world).bounds;
export function territoryPace(box,world) {
  return Math.max(1,Math.sqrt(homeShape(box,world).area/homeShape(box,PACE_REFERENCE).area));
}
