// Local, immutable release simulation. Measure time from the first
// connected frame until the overview has a chart, with and without a worker.
import { chromium, webkit, devices } from 'playwright';
import { strict as assert } from 'node:assert';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createTextworld } from '../server/index.js';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const assets=await mkdtemp(join(tmpdir(),'paper-'));
await buildAssets(root,assets);
const staticRelease=await readAssetRelease(root,assets);
const wk=process.env.ENGINE==='webkit', shots=process.env.SHOTS;
const browser=wk?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const shapes=[
  [[3488,416,17,17],[3552,416,30,30]],
  Array.from({length:15},(_,i)=>[3296-64*i,352,110,110]),
  Array.from({length:48},(_,i)=>[(i*7%64)*64+32,(i*19%32)*64+32,121,121])
];
const disabled=process.env.NO_WORKER==='1';
const errors=[];
async function tryWorld(geography) {
  const app=createTextworld({storagePath:':memory:',gmToken:'',staticRelease,metricsEnabled:false});
  const p=await browser.newPage({...devices[wk?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},
    deviceScaleFactor:2,locale:'ko-KR',permissions:['geolocation'],geolocation:{latitude:37.5665,longitude:126.978,accuracy:50}});
  try {
    const n=geography.reduce((s,part)=>s+part[2],0);
    app.world.geography=geography;
    app.world.resize(4096+n,2048+n,[]);
    const port=(await app.listen(0,'127.0.0.1')).port;
    p.on('pageerror',err=>errors.push(err.message));
    let workers=0;
    p.on('worker',w=>{if(w.url().includes('landworker'))workers++;});
    await p.addInitScript(disabled=>{
      if(disabled) Object.defineProperty(window,'Worker',{value:undefined});
      sessionStorage.setItem('textworld-intro-seen','1');
    },disabled);
    await p.goto('http://127.0.0.1:'+port+'/');
    await p.waitForFunction(()=>window.textworld?.inspect().connected);
    const before=await p.evaluate(()=>window.textworld.inspect().cursor);
    const timings=await p.evaluate(async()=>{
      const start=performance.now(),deltas=[];
      let last=start,pressed=false,ready,open,first;
      while(performance.now()-start<15000){
        await new Promise(requestAnimationFrame);
        const t=performance.now();
        deltas.push(t-last);last=t;
        const s=window.textworld.inspect().overview;
        if(s.mappedLand||s.previewLand)first??=Math.round(t-start);
        if(s.mappedLand)ready??=Math.round(t-start);
        if(!pressed && t-start>=200) {
          document.querySelector('#overview-toggle').click();
          pressed=true;
        }
        if(s.progress>.95) open??=Math.round(t-start);
        if(ready!=null && open!=null && t-start>1450) break;
      }
      deltas.sort((a,b)=>a-b);
      return {first,ready,open,p95ms:Math.round(deltas[Math.floor(deltas.length*.95)]),over50:deltas.filter(v=>v>50).length};
    });
    const label={regions:geography.length,workers,...timings};
    console.log(JSON.stringify(label));
    assert.ok(Number.isFinite(timings.ready) && timings.open>0,JSON.stringify(label));
    if(shots){
      await mkdir(shots,{recursive:true});
      await p.screenshot({path:shots+'/land-'+geography.length+'.png',scale:'css'});
    }
    await p.locator('#overview-toggle').click();
    await p.waitForFunction(()=>window.textworld.inspect().overview.progress===0);
    assert.deepEqual(await p.evaluate(()=>window.textworld.inspect().cursor),before);
  } finally {await p.close();await app.close();}
}
try {
  for (const shape of shapes) await tryWorld(shape);
  assert.deepEqual(errors,[]);
} finally {await browser.close();await rm(assets,{recursive:true,force:true});}
