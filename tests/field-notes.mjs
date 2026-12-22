// PUBLIC_NOTES may name the deployed read-only evidence. No session or location.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createTextworld } from '../server/index.js';
import { run } from '../public/field-timeline.js';
const app=process.env.PUBLIC_NOTES ? null : createTextworld({storagePath:':memory:',gmToken:''});
const url=process.env.PUBLIC_NOTES || 'http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/field-notes.html';
const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots=process.env.SHOTS;
const errors=[];
try {
  const p=await browser.newPage({locale:'ko-KR',deviceScaleFactor:1.5,viewport:{width:1150,height:940},reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('websocket',()=>errors.push('unexpected socket'));
  p.on('response',r=>{if(r.status()>=400 || r.url().includes('/api/')) errors.push(r.url());});
  const r=await p.goto(url);
  assert.ok(r.ok());
  await p.waitForFunction(()=>document.querySelector('#distance')?.textContent?.length>0,null,{timeout:7000});
  if (shots) await mkdir(shots,{recursive:true});
  const snap=async id=>{if(shots) await p.screenshot({path:shots+'/notes-'+id+'.png',scale:'css'});};
  for (const width of [1150,390,320,768,430]) {
    await p.setViewportSize({width,height:width>760?940:844});
    await p.waitForTimeout(180);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if ([1150,390,320].includes(width)) await snap(width);
    assert.ok(await p.locator('canvas').evaluateAll(nodes=>nodes.every(n=>n.width>120 && n.getContext('2d').getImageData(0,0,n.width,n.height).data.some(v=>v>150))));
  }
  for (const era of ['before','after']) {
    await p.click('[data-version="'+era+'"]');
    for (let i=0;i<5;i++) {
      await p.locator('.stops button').nth(i).click();
      const picture=p.locator('#street-photo');
      await picture.evaluate(img=>img.decode());
      assert.ok((await picture.getAttribute('src')).endsWith(era+'-'+i+'.png'));
      assert.equal(await p.locator('.stops [aria-pressed=true]').count(),1);
      await p.click('#enlarge');
      await p.locator('#uncut').evaluate(img=>img.decode());
      assert.equal(await p.locator('#original').isVisible(),true);
      assert.ok(await p.locator('#uncut').evaluate(img=>img.naturalHeight>=2000 && img.height<=innerHeight));
      if (i%2) await p.keyboard.press('Escape'); else await p.click('#original button');
      await p.locator('#original').waitFor({state:'hidden'});
    }
    if (shots) await snap('street-'+era);
  }
  await p.locator('#atlas').evaluate(el=>el.scrollIntoView());
  await snap('atlas');
  await p.locator('#frame').focus();
  await p.keyboard.press('Home');
  for (const [i,s] of run.snapshots.entries()) {
    if (i) await p.keyboard.press('ArrowRight');
    assert.equal(await p.locator('#distance').innerText(),s.distance.toFixed(2)+'칸');
    assert.equal((await p.locator('#world').innerText()).replaceAll(',',''),s.width+' × '+s.height);
    if(i===0)await snap('initial');
  }
  await p.click('#play');
  assert.equal(await p.locator('#frame').inputValue(),'0');
  await p.click('#play');
  await p.click('#next');
  assert.equal(await p.locator('#frame').inputValue(),'1');
  await p.click('#prev');
  for (let i=0;i<5;i++) {
    await p.click('[data-shot="'+i+'"]');
    await p.locator('#photo').scrollIntoViewIfNeeded();
    await p.locator('#photo').evaluate(img=>img.decode());
    assert.equal(await p.locator('#photo').evaluate(img=>img.naturalWidth),390);
    if(i===2) await snap('voice');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS 5 widths, 10 visits with originals, all 10 measured stages, controls, 5 encounter photographs, no socket or API request',url);
} finally {await browser.close();await app?.close();}
