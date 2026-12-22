import test from 'node:test';
import assert from 'node:assert/strict';
import { CHART } from '../shared/geography.js';
import { radialChart, coreSlope, coreSpan } from '../shared/radial-chart.js';

function map(areas) {
  const width=CHART.width+areas.reduce((s,p)=>s+p[2],0);
  const height=CHART.height+areas.reduce((s,p)=>s+p[3],0);
  return radialChart({width,height,geography:areas},CHART);
}
const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b);
test('a larger allocation increases its own core and the surplus, including one-tile steps',()=>{
  for(let n=0;n<=192;n++){
    const change=coreSpan(n+1)-coreSpan(n);
    assert.ok(change>0 && change<=1+1e-12);
    near(coreSlope(n+.5),change,.0003);
  }
});
test('adding a district never reduces differential area, including beside another core',()=>{
  let current=map([]), seed=4941;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const areas=[];
  for(let i=0;i<48;i++) {
    const x=32+64*((i*11)%64),y=32+64*((i*7)%32);
    const n=i%2?192:64;
    areas.push([x,y,n,n]);
    const next=map(areas);
    for(let j=0;j<210;j++) {
      const u=j<150 ? x+random()*128-64 : random()*4096;
      const v=j<150 ? y+random()*128-64 : random()*2048;
      assert.ok(next.area(u,v)+1e-9>=current.area(u,v));
      const p=next.forward(u,v),q=next.inverse(p.x,p.y);
      near(q.x,u);near(q.y,v);
      const t=next.forward(u-4096,v+2048);
      near(t.x,p.x-next.width);near(t.y,p.y+next.height);
    }
    current=next;
  }
});
test('a simultaneous expansion along the diagonal preserves the route through the first district',()=>{
  const local=[3488,416,98,98];
  const gap=m=>{
    const point=(lat,lon)=>m.forward((180+lon)/360*4096,1024*(1-Math.sin(lat*Math.PI/180)));
    const p=point(37.5665,126.978),q=point(35.1796,129.0756);
    return Math.hypot(q.x-p.x,q.y-p.y);
  };
  const single=gap(map([local]));
  let lowest=Infinity;
  for(let i=0;i<2048;i++) {
    const x=32+(i%64)*64,y=32+Math.floor(i/64)*64;
    if(x===local[0] && y===local[1])continue;
    const after=gap(map([local,[x,y,192,192]]));
    lowest=Math.min(lowest,after);
  }
  assert.ok(lowest>=single-1e-6);
});
test('analytic area matches local finite differences at a pole, at the antipode and in a core',()=>{
  const m=map([[3488,416,98,98],[3552,416,30,30],[32,32,55,55]]);
  for(const [u,v] of [[3488,416],[3500,416],[3488,1440],[1440,416],[1440,1440],[4096,2048],[0,0],[4081.2,2036.8]]) {
    const e=.0001,p=m.forward(u,v),a=m.forward(u+e,v),b=m.forward(u,v+e);
    const det=((a.x-p.x)*(b.y-p.y)-(a.y-p.y)*(b.x-p.x))/(e*e);
    near(m.area(u,v),det,.0001);
    const q=m.inverse(p.x,p.y);
    near(q.x,u);near(q.y,v);
  }
});
