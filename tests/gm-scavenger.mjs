// Exercise the operator UI, authenticated HTTP, and the ordinary shared map.
// Only this disposable fixture gets an operator key or test writing.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,mkdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium,webkit,devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';
import { addressOf } from '../shared/geography.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const build=await mkdtemp(join(tmpdir(),'summon-'));
const gmToken=randomUUID(),webkitMode=process.env.ENGINE==='webkit';
const errors=[],events=[];
let app,browser;
try {
  await buildAssets(root,build);
  app=createTextworld({storagePath:':memory:',gmToken,visitorRandom:()=>.25,
    staticRelease:await readAssetRelease(root,build)});
  const {port}=await app.listen(0,'127.0.0.1');
  const base='http://127.0.0.1:'+port;
  browser=webkitMode?await webkit.launch():await chromium.launch({
    ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'}),
    args:['--enable-unsafe-swiftshader']});
  const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844}});
  context.setDefaultTimeout(13000);
  context.on('page',p=>{
    p.on('pageerror',e=>errors.push(e.message));
    p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      if(typeof payload==='string' && JSON.parse(payload).type==='visit')events.push(JSON.parse(payload));
    }));
  });
  await context.addInitScript(origin=>{
    if(location.origin===origin)sessionStorage.setItem('textworld-intro-seen','1');
  },base);
  const gm=await context.newPage();
  const control=id=>gm.locator('#'+id);
  const waitState=state=>gm.waitForSelector('#call-status[data-state="'+state+'"]');
  const shot=async (name,page=gm)=>{
    if(!process.env.GM_SHOTS)return;
    await mkdir(process.env.GM_SHOTS,{recursive:true});
    await page.screenshot({path:join(process.env.GM_SHOTS,name+'.png'),scale:'css'});
  };
  const fits=async()=>assert.ok(await gm.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await gm.goto(base+'/gm.html#scavenger');
  await control('key').fill(gmToken);
  await control('connect').tap();
  await control('summon').waitFor();
  assert.equal(await control('key').inputValue(),'');
  assert.equal(await control('call-place').inputValue(),'seoul');
  assert.ok(!await control('feed').isChecked());
  await gm.setViewportSize({width:320,height:640});
  await fits();
  await gm.setViewportSize({width:390,height:844});
  await gm.locator('[name=kind][value=bloom]').tap();
  await shot('console');
  await control('call-place').selectOption('custom');
  await control('call-address').fill('999999,999999');
  await control('summon').tap();
  await gm.getByText(/현재 지도 안의/).waitFor();
  await control('call-address').fill(base+'/?burrow=inkafterdark&cast=lens#x=112&y=49');
  await control('summon').tap();
  await waitState('waiting');
  await fits();
  await shot('waiting');
  assert.ok(await control('summon').isHidden());
  const mapLink=await control('call-map').getAttribute('href');
  assert.match(mapLink,/^\/#x=112&y=49&at=/);
  const [map]=await Promise.all([context.waitForEvent('page'),control('call-map').tap()]);
  await map.waitForFunction(()=>window.textworld?.inspect().visitor.length);
  const rise=events.find(m=>m.phase==='rise');
  assert.equal(rise.kind,'bloom');
  assert.equal(rise.preview,false);
  assert.deepEqual([rise.to.x,rise.to.y],[112,49]);
  assert.ok(!map.url().includes(gmToken));
  await waitState('active');
  await shot('active');
  await map.waitForFunction(()=>window.textworld?.inspect().visitor.length && document.querySelector('#map-visitor:not([hidden])'));
  await shot('world',map);
  await gm.bringToFront();
  await control('dismiss').tap();
  await waitState('dismissed');
  await map.waitForFunction(()=>!window.textworld?.inspect().visitor.length);
  assert.ok(events.some(m=>m.phase==='leave'));
  assert.ok(!events.some(m=>m.phase==='ate'));
  await map.close();
  const token=new URLSearchParams(addressOf({x:62,y:38},app.world)).get('at');
  await gm.evaluate(at=>{localStorage.setItem('textworld-last-place','v3:'+at);},token);
  await control('resident-tab').tap();
  await control('activity').waitFor();
  await control('scavenger-tab').tap();
  await control('call-place').selectOption('last');
  await control('feed').check();
  assert.ok((await control('summon').textContent()).includes('식사'));
  await control('summon').tap();
  await waitState('waiting');
  assert.match(await control('call-map').getAttribute('href'),/^\/#x=62&y=38&at=/);
  await control('dismiss').tap();
  await waitState('cancelled');
  assert.ok(!await control('feed').isChecked());
  assert.ok(!await gm.evaluate(key=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage),location.href].some(v=>v.includes(key)),gmToken));
  await gm.locator('[name=kind][value=bloom]').tap();
  const [practice]=await Promise.all([context.waitForEvent('page'),control('practice').tap()]);
  await practice.waitForFunction(()=>window.textworld?.inspect().visitor.length);
  assert.equal(events.filter(e=>e.phase==='rise').at(-1).preview,true);
  assert.equal(events.filter(e=>e.phase==='rise').at(-1).kind,'bloom');
  assert.equal(new URL(practice.url()).search,'');
  assert.ok(await practice.evaluate(()=>!window.opener && !sessionStorage.getItem('literally-practice')));
  await practice.close();
  assert.deepEqual(errors,[]);
  console.log(webkitMode?'WebKit':'Chrome','GM summon, public sighting, return, bookmark and pending cancellation passed');
} finally {
  await browser?.close();
  await app?.close();
  await rm(build,{recursive:true,force:true});
}
