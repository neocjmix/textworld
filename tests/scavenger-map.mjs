// Two real browser contexts, a disposable map and temporary practice ink.
// A body contact must never send a heart, even if a heart is already pinned.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'textworld-visitor-'));
let app,browser;
const errors=[];
try {
  const build=join(dir,'build');
  await buildAssets(root,build);
  app=createTextworld({storagePath:':memory:',gmToken:'local-test-only',visitorRandom:()=>.25,
    staticRelease:await readAssetRelease(root,build)});
  const {port}=await app.listen(0,'127.0.0.1');
  const base='http://127.0.0.1:'+port+'/#x=';
  browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({
    ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'}),
    args:['--enable-unsafe-swiftshader']});
  async function arrive(x,pinned) {
    const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},
      reducedMotion:pinned?'reduce':'no-preference'});
    page.setDefaultTimeout(10000);
    const scenes=[],sent=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('websocket',ws=>{
      ws.on('framesent',({payload})=>{
        if(typeof payload==='string' && JSON.parse(payload).type==='heart')sent.push(JSON.parse(payload));
      });
      ws.on('framereceived',({payload})=>{
        if(typeof payload!=='string')return;
        const m=JSON.parse(payload);
        if(m.type==='visit')scenes.push(m);
        if(m.type==='error')errors.push(m.code);
      });
    });
    const res=await fetch('http://127.0.0.1:'+port+'/api/gm',{method:'POST',
      headers:{Authorization:'Bearer local-test-only','Content-Type':'application/json'},
      body:JSON.stringify({command:'practice'})});
    assert.equal(res.status,200);
    const {ticket}=await res.json();
    await page.addInitScript(({ticket,pinned})=>{
      sessionStorage.setItem('literally-practice',JSON.stringify({ticket,pinned:'bloom'}));
      sessionStorage.setItem('textworld-intro-seen','1');
      if(pinned)localStorage.setItem('textworld-action','heart');
    },{ticket,pinned});
    await page.goto(base+x+'&y=197');
    return {page,scenes,sent,pinned};
  }
  const enter=async({page})=>{
    await page.evaluate(()=>{location.hash='x=161&y=197';});
    await page.waitForFunction(()=>{
      const s=window.textworld.inspect();
      return s.visitor.length && !s.cameraActive && !s.motionActive;
    });
    await page.waitForSelector('.visitor-bearing small',{state:'hidden'});
  };
  const sign=async({page})=>{
    await page.waitForSelector('.visitor-bearing:not([hidden]) small');
    assert.equal(await page.locator('.visitor-bearing:not([hidden]) small').textContent(),'!');
    assert.ok(await page.isHidden('#map-visitor'));
  };
  const a=await arrive(161,false);
  await a.page.waitForFunction(()=>window.textworld?.inspect().visitor.length);
  const {id,to}=a.scenes.find(m=>m.phase==='rise');
  const b=await arrive(203,true);
  await sign(b);
  assert.equal(b.scenes.length,0);
  const seq=app.world.seq;
  // Inside the screen's outer margin, but not in the feeding rectangle.
  await a.page.evaluate(p=>{location.hash='x='+p.x+'&y='+(p.y+13);},to);
  await sign(a);
  assert.equal(a.scenes.at(-1).phase,'away');
  await Promise.all([enter(a),enter(b)]);
  for(const viewer of [a,b]){
    const {page,scenes,pinned}=viewer;
    assert.equal(scenes.at(-1).id,id);
    // The second player fires a pinned heart without touching the body.
    if (pinned) {
      assert.equal(await page.getAttribute('#action','data-action'),'heart');
      assert.equal(await page.locator('[data-heart-cue]').count(),0);
      continue;
    }
    const body=await page.evaluate(()=>window.textworld.inspect().visitor[0]);
    await page.touchscreen.tap(body.x,body.y);
    await page.waitForSelector('#action[data-action="heart"][data-heart-cue]');
    const cue=await page.evaluate(()=>({
      saved:localStorage.getItem('textworld-action'),
      focus:document.activeElement.id,
      beats:getComputedStyle(document.querySelector('#action .action-icon-heart')).animationName!=='none'}));
    assert.equal(cue.saved,pinned?'heart':null);
    assert.equal(cue.beats,!pinned);
    assert.notEqual(cue.focus,'input');
    if(!pinned)assert.equal(await b.page.locator('#action[data-heart-cue]').count(),0);
  }
  assert.equal(a.sent.length+b.sent.length,0);
  await Promise.all([a,b].map(({page})=>page.tap('#action')));
  for(const {page,sent,pinned,scenes} of [a,b]){
    await page.waitForSelector('#map-visitor[data-phase="escape"]');
    assert.deepEqual(sent.map(m=>m.visitor),[id]);
    assert.deepEqual(scenes.filter(m=>['shock','escape'].includes(m.phase)).map(m=>m.phase),['shock','escape']);
    for(const m of scenes.filter(m=>['shock','escape'].includes(m.phase))) {
      assert.equal(m.fromButton,undefined);
      assert.deepEqual(m.source,{x:161,y:197,width:1});
    }
    assert.equal(await page.getAttribute('#action','data-action'),pinned?'heart':'jump');
    assert.equal(await page.locator('[data-heart-cue]').count(),0);
  }
  assert.equal(app.world.seq,seq);
  assert.deepEqual(errors,[]);
  console.log('PASS off-screen, protected rim, return, local invitation, untouched pinned heart, reduced motion, shared retreat and restored pins');
} finally {
  await browser?.close();await app?.close();
  await rm(dir,{recursive:true,force:true});
}
