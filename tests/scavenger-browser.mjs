// Only the page under test is opened. Fail if a map socket or API call leaks in.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';

let app, browser, url=process.env.SCAVENGER_URL;
const errors=[];
try {
  if(!url){
    const root=fileURLToPath(new URL('..',import.meta.url));
    await buildAssets(root);
    app=createTextworld({storagePath:':memory:',staticRelease:await readAssetRelease(root)});
    const {port}=await app.listen(0,'127.0.0.1');
    url='http://127.0.0.1:'+port+'/scavenger.html';
  }
  browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:2,reducedMotion:'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('websocket',ws=>errors.push(ws.url()));
  page.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(req.method()!=='GET'||!/^\/(assets\/|scavenger\.html$|favicon\.)/.test(path))errors.push(req.url());
  });
  const phase=name=>page.waitForSelector('#frame[data-phase="'+name+'"]',{timeout:20000});
  await page.goto(url);
  await phase('watch');
  await page.tap('#pause');
  await page.tap('#map');
  assert.ok(await page.isVisible('#paper'));
  await page.tap('#large');
  assert.ok(await page.isHidden('#paper'));
  await page.fill('#word','산책');
  await page.tap('#feed');
  await phase('eat');await phase('rest');
  await page.tap('#pause');
  // The only remaining ink is now on the belly.
  const pixels=await page.evaluate(()=>{
    const c=document.querySelector('#ink'),g=c.getContext('2d');
    const bytes=g.getImageData(0,0,c.width,c.height).data;
    let inside=0,outside=0;
    for(let i=3;i<bytes.length;i+=4)if(bytes[i]>100){
      if((i>>2)%c.width < c.width*.64)inside++;else outside++;
    }
    return {inside,outside};
  });
  assert.ok(pixels.inside>10 && !pixels.outside, JSON.stringify(pixels));
  await page.tap('#restart');await phase('rise');await phase('watch');
  await page.tap('#heart');
  await page.waitForFunction(()=>document.getElementById('state').textContent.includes('하트'));
  await page.tap('#heart');await page.tap('#heart');
  await phase('escape');await phase('under');
  await phase('rise');await phase('watch');
  assert.deepEqual(errors,[]);
  console.log('PASS isolated preview, size, pause, custom text, amber, heart recoil, retreat, return');
} finally { await browser?.close();await app?.close(); }
