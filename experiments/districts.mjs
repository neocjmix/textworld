// Isolate the cost of sampling after a season of scattered writing.
// Input projection and area integration are measured separately.
import { strict as assert } from 'node:assert';
import { RegionalDensity, districtCenter, districtArea } from '../server/regional-density.js';
import { World } from '../server/world.js';
import { chartCell } from '../shared/geography.js';

const timed=read=>{const start=performance.now();read();return +(performance.now()-start).toFixed(2);};
for(const n of [0,2,15,48]) {
  const w=new World({width:4096+n*120,height:2048+n*120});
  try {
    w.geography=Array.from({length:n},(_,i)=>[(i*7%64)*64+32,(i*19%32)*64+32,120,120]);
    const reg=new RegionalDensity(w);
    const cells=Array.from({length:2048},(_,k)=>{
      const p=districtCenter(k);
      return {...chartCell(p.x,p.y,w),author:'a',group:'a:input:'+k,width:2,text:'섬'};
    });
    const insert=timed(()=>reg.ink.changed(cells));
    assert.equal(reg.ink.bins.size,2048);
    const now=w.now();
    const times=Array.from({length:6},(_,j)=>timed(()=>assert.equal(reg.observe(now+j*90000),null)));
    let total=0;
    const direct=timed(()=>{
      for(let k=0;k<2048;k++) {
        const a=districtArea(w,k);
        assert.ok(a>0);
        assert.equal(a,reg.ink.area(k));
        total+=a;
      }
    });
    assert.ok(Math.abs(total-w.width*w.height)<.01);
    console.log(JSON.stringify({expanded:n,allFirstGlyphsMs:insert,integrateMs:direct,samplesMs:times}));
  } finally {w.close();}
}
