// Equal local allocation, one other district at a time. Measure continuous
// positions before rounding, alongside the area element at five locations.
import { CHART,geography } from '../shared/geography.js';
import { radialChart } from '../shared/radial-chart.js';
import { strict as assert } from 'node:assert';

const site=(x,y,amount)=>[64*x+32,64*y+32,amount,amount];
const home=site(54,6,98);
const project=(areas,version)=>{
  const n=areas.reduce((s,a)=>s+a[2],0);
  const w={width:4096+n,height:2048+n,geography:areas};
  return version===1?geography({...w,projection:1}):radialChart(w,CHART);
};
const route=map=>{
  const pt=(lat,lon)=>map.forward((180+lon)/360*4096,1024*(1-Math.sin(lat*Math.PI/180)));
  const a=pt(37.5665,126.978),b=pt(35.1796,129.0756);
  return {gap:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.x-a.x,b.y-a.y)*180/Math.PI};
};
const round=n=>+n.toFixed(3);
function stretch(map,x,y) {
  const p=map.forward(x,y),q=map.forward(x+.001,y),r=map.forward(x,y+.001);
  const a=q.x-p.x,b=r.x-p.x,c=q.y-p.y,d=r.y-p.y;
  return (.5*(Math.hypot(a+d,c-b)+Math.hypot(a-d,c+b)))**2/(a*d-b*c);
}
const probes=[[0,0],[-29,-29],[-29,29],[29,-29],[29,29]];
for(const v of [1,2]) {
  const one=project([home],v),start=route(one);
  const example=route(project([home,site(57,9,183)],v));
  let low=Infinity,high=0,turn=0,area=Infinity,cut=0;
  for(let i=0;i<2048;i++){
    const x=i%64,y=Math.floor(i/64);
    if(x===54&&y===6)continue;
    const next=project([home,site(x,y,192)],v);
    const {gap,angle}=route(next);
    low=Math.min(low,gap);high=Math.max(high,gap);
    if(gap<start.gap-1)cut++;
    turn=Math.max(turn,Math.abs(angle-start.angle));
    for(const [a,b] of probes)area=Math.min(area,next.area(3488+a,416+b)/one.area(3488+a,416+b));
  }
  const band=project(Array.from({length:15},(_,i)=>site(37+i,5,110)),v);
  const rr=[];
  for(let x=3460;x<=3540;x+=2)for(let y=325;y<=480;y+=2)rr.push(stretch(band,x,y));
  rr.sort((a,b)=>a-b);
  const row=project(Array.from({length:32},(_,i)=>site(i,4,192)),v);
  let seed=907,max=0;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<5500;i++)max=Math.max(max,stretch(row,4096*rand(),2048*rand()));
  console.log({v,sites:2047,before:round(start.gap),diagonal:round(example.gap),shorterByOne:cut,
    min:round(low),max:round(high),turn:round(turn),areaFloor:round(area),
    localStretchP95:round(rr[Math.floor(.95*rr.length)]),rowMax:round(max)});
  if(v===2){assert.equal(cut,0);assert.ok(area>=1-1e-10);assert.ok(max<8);}
}
