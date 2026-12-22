import test from 'node:test';
import assert from 'node:assert/strict';
import { geography,addressOf,readAddress } from '../shared/geography.js';

const cell=(x,y,n)=>[x*64+32,y*64+32,n,n];
function chart(areas) {
  const extra=areas.reduce((s,p)=>s+p[2],0);
  return {width:4096+extra,height:2048+extra,geography:areas};
}
const stress=[
  Array.from({length:32},(_,i)=>cell(i,4,192)),
  Array.from({length:32},(_,i)=>cell(53,i,192)),
  Array.from({length:48},(_,i)=>cell(i%8,Math.floor(i/8),126)),
  Array.from({length:48},(_,i)=>cell(i%24,Math.floor(i/24)*2,124)),
  Array.from({length:48},(_,i)=>cell((i*7)%64,(i*19)%32,121))
];

function distortion(m,x,y) {
  const p=m.forward(x,y),q=m.forward(x+.001,y),r=m.forward(x,y+.001);
  const a=(q.x-p.x)*1000,b=(r.x-p.x)*1000,c=(q.y-p.y)*1000,d=(r.y-p.y)*1000;
  const det=a*d-b*c;
  assert.ok(det>0);
  // Largest singular value divided by the smallest. A circle becomes an ellipse.
  const hi=(Math.hypot(a+d,c-b)+Math.hypot(a-d,c+b))*.5;
  return {ratio:hi**2/det,det,p};
}
test('dense bands preserve the sign, the local area estimate and 5,500 cell addresses',()=>{
  let r=907;
  const rand=()=>((r=(Math.imul(r,1664525)+1013904223)>>>0)/4294967296);
  for(const areas of stress) {
    const w=chart(areas),m=geography(w);
    for(let i=0;i<5500;i++) {
      const x=rand()*4096,y=rand()*2048;
      const {p,det,ratio}=distortion(m,x,y);
      assert.ok(ratio<8);
      assert.ok(Math.abs(m.area(x,y)-det)/det<.002);
      const at=m.inverse(p.x,p.y);
      assert.ok(Math.hypot(at.x-x,at.y-y)<1e-6);
      if(i%5===0) {
        const point={x:Math.floor(rand()*w.width),y:Math.floor(rand()*w.height)};
        assert.deepEqual(readAddress(new URLSearchParams(addressOf(point,w)),w),point);
      }
    }
  }
});

test('a band north of the peninsula no longer stretches the southern coastline into a line',()=>{
  const m=geography(chart(Array.from({length:15},(_,i)=>cell(37+i,5,110))));
  const ratios=[];
  for(let x=3460;x<=3540;x+=2) for(let y=325;y<=480;y+=2) ratios.push(distortion(m,x,y).ratio);
  ratios.sort((a,b)=>a-b);
  assert.ok(ratios[Math.floor(ratios.length*.95)]<3.3);
});

test('an added remote district at maximum size does not shrink the route across a growing peninsula',()=>{
  const gap=areas=>{
    const m=geography(chart(areas));
    const q=(lat,lon)=>m.forward((180+lon)/360*4096,(1-Math.sin(lat*Math.PI/180))*1024);
    const p=q(37.5665,126.978),r=q(35.1796,129.0756);
    return Math.hypot(p.x-r.x,p.y-r.y);
  };
  const local=cell(54,6,98);
  const start=gap([local]);
  for(let x=0;x<64;x++) for(let y=0;y<32;y++) {
    const dx=Math.min(Math.abs(54-x),64-Math.abs(54-x));
    const dy=Math.min(Math.abs(6-y),32-Math.abs(6-y));
    if(Math.hypot(dx,dy)<=8) continue;
    const next=gap([local,cell(x,y,192)]);
    assert.ok(next>=start-1 && next<=start+5);
  }
  let last=0;
  for(let i=1;i<=192;i++){
    const current=gap([cell(54,6,i)]);
    assert.ok(current>=last);
    last=current;
  }
});
