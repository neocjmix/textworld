// Only the page under test is opened. Fail if a map socket or API call leaks in.
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';

let labDir, app, browser, url=process.env.SCAVENGER_URL;
const errors=[];
try {
  if(!url){
    const root=fileURLToPath(new URL('..',import.meta.url));
    labDir=await mkdtemp(join(tmpdir(),'literally-study-'));
    await buildAssets(root,labDir,{labs:true});
    app=createTextworld({storagePath:':memory:',staticRelease:await readAssetRelease(root,labDir)});
    const {port}=await app.listen(0,'127.0.0.1');
    url='http://127.0.0.1:'+port+'/scavenger.html';
  }
  browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:2,reducedMotion:'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{
    if(msg.type()==='error'&&/shader|webglprogram/i.test(msg.text()))errors.push(msg.text());
  });
  page.on('websocket',ws=>errors.push(ws.url()));
  page.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(req.method()!=='GET'||!/^\/(assets\/|scavenger\.html$|favicon\.)/.test(path))errors.push(req.url());
  });
  const phase=name=>page.waitForSelector('#frame[data-phase="'+name+'"]',{timeout:20000});
  await page.goto(url);
  await phase('watch');
  const finalists=['먹실','와작','아른'];
  const visibleCast=()=>page.locator('#cast a:visible').allTextContents();
  assert.deepEqual(await visibleCast(),finalists);
  await page.tap('#pause');
  await page.tap('#map');
  assert.ok(await page.isVisible('#paper'));
  await page.tap('#large');
  assert.ok(await page.isHidden('#paper'));
  await page.fill('#word','산책');
  await page.tap('#feed');
  await phase('jump');await phase('eat');
  await phase('jump');
  assert.equal(await page.getAttribute('#frame','data-swallowed'),'산');
  await phase('eat');await phase('rest');
  await page.tap('#pause');
  assert.equal(await page.getAttribute('#frame','data-swallowed'),'책');
  // The last glyph is now a texture on the 3D mesh. The paper is empty.
  assert.ok(await page.evaluate(()=>{
    const c=document.querySelector('#ink'),g=c.getContext('2d');
    return !g.getImageData(0,0,c.width,c.height).data.some(byte=>byte);
  }));
  await page.tap('#restart');await phase('rise');await phase('jump');
  await page.tap('#heart');
  await page.waitForFunction(()=>document.getElementById('state').textContent.includes('하트'));
  await page.tap('#heart');await page.tap('#heart');
  await phase('escape');await phase('under');
  await phase('rise');await phase('watch');
  for(const kind of ['bloom','lens','fold','som','eclipse']){
    await page.tap('#pause');
    const study=['fold','som','eclipse'].includes(kind);
    if(study)await page.evaluate(id=>{location.hash=id;},kind);
    else await page.tap('#cast a[href="#'+kind+'"]');
    await page.waitForSelector('#cast a[href="#'+kind+'"][aria-current="true"]');
    assert.equal((await visibleCast()).length,study?4:3);
    const flat=kind==='eclipse'||kind==='bloom';
    assert.equal(await page.isVisible('#illustration'),flat);
    assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('lens')),kind==='lens');
    if(kind==='lens'){
      await page.tap('#map');await page.tap('#large');
      assert.equal(await page.getAttribute('#pause','aria-pressed'),'true');
    }
    assert.equal(await page.isVisible('#model'),!flat);
    assert.equal(await page.inputValue('#word'),'산책');
    assert.equal(await page.getAttribute('#pause','aria-pressed'),'true');
    await page.fill('#word','산책');
    await page.tap('#feed');
    await phase('jump');await phase('eat');await phase('rest');
    assert.equal(await page.getAttribute('#frame','data-swallowed'),'책');
    for(let i=0;i<3;i++)await page.tap('#heart');
    await phase('escape');await phase('under');await phase('watch');
  }
  await page.tap('#cast a[href="#silk"]');await phase('rise');
  assert.deepEqual(await visibleCast(),finalists);
  assert.ok(await page.isVisible('#model'));
  assert.deepEqual(errors,[]);
  console.log('PASS three finalists, three archived links, size, pause, two jumps, custom text, cleared paper, heart recoil, retreat, return');
} finally {
  await browser?.close();
  await app?.close();
  if (labDir) await rm(labDir,{recursive:true,force:true});
}
