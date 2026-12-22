import assert from 'node:assert/strict';
import test from 'node:test';
import { CHART, geography } from '../shared/geography.js';
import { LAND_WIDTH as W, LAND_HEIGHT as H } from '../public/overview-land.js';
import { bilinear, land, sampleLand } from '../public/overview-raster.js';
import { projectLand } from '../public/land-sampling.js';

const areas=Array.from({length:48},(_,i)=>[(i*7%64)*64+32,(i*19%32)*64+32,121,121]);
const world={width:4096+121*48,height:2048+121*48,geography:areas};

test('a coarse inverse lattice retains the fine shoreline, then sampled pixels match the original inverse',()=>{
  const panel=sampleLand(world,true);
  assert.ok(!panel.fill(20));
  assert.ok(panel.fill());
  const result=sampleLand(world);
  while(!result.fill(1900)) {}
  const map=geography(world);
  let sum=0,errors=0;
  for (let i=0;i<W*H;i++) {
    const change=Math.abs(result.field[i]-panel.field[i]);
    sum+=change;
    if(change>.25) errors++;
    if (i%23===0 || i%W===0 || (i+1)%W===0) {
      const q=map.inverse((i%W+.5)*world.width/W,(Math.floor(i/W)+.5)*world.height/H);
      assert.equal(result.field[i],Math.fround(bilinear(land,W,H,q.x/CHART.width,q.y/CHART.height)));
    }
  }
  assert.ok(sum/(W*H)<.004 && errors<60,JSON.stringify({sum,errors}));
});

test('cancelled and stale workers cannot publish the old map, no visitor data leaves the main page',t=>{
  let last;
  const save=globalThis.Worker, doc=globalThis.document;
  t.after(()=>{
    if (save) globalThis.Worker=save; else delete globalThis.Worker;
    if (doc) globalThis.document=doc; else delete globalThis.document;
  });
  globalThis.Worker=class {
    constructor() {last=this;}
    postMessage(msg) {this.msg=msg;}
    terminate() {this.done=true;}
  };
  globalThis.document={querySelector:()=>({content:'/assets/land-worker.js'})};
  const results=[];
  const stop=projectLand({...world,cursor:{x:1,y:1},guest:'example'},(f,p)=>results.push([f,p]));
  assert.deepEqual(last.msg,world);
  last.onmessage({data:{field:1,preview:true}});
  stop();
  assert.ok(last.done);
  last.onmessage({data:{field:2,preview:false}});
  assert.deepEqual(results,[[1,true]]);
  for(const projection of [1,2,undefined,{guest:'example'}]) {
    const cancel=projectLand({...world,projection,guest:'example'},()=>assert.fail('stale chart'));
    assert.deepEqual(last.msg,projection===1||projection===2 ? {...world,projection} : world);
    cancel();
  }
});
