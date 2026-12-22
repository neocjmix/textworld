// First paint, a delayed handshake and an early touch use fresh tabs, not
// the intro bypass used by most interaction fixtures.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {createTextworld} from '../server/index.js';
import {gpsToCell} from '../shared/world.js';
const wk=process.env.ENGINE==='webkit', baseline=!!process.env.BASELINE;
const app=createTextworld({storagePath:':memory:',metricsEnabled:false,gmToken:''});
const port=(await app.listen(0,'127.0.0.1')).port;
const browser=wk?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const errors=[], results=[], dir=process.env.SHOTS;
if(dir)await mkdir(dir,{recursive:true});
const geo={latitude:37.5665,longitude:126.978,accuracy:32};
const at=gpsToCell(geo.latitude,geo.longitude,app.world);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function open(mode) {
  const page=await browser.newPage({...devices[wk?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},
    deviceScaleFactor:2,locale:'ko-KR',geolocation:geo,permissions:['geolocation'],reducedMotion:mode==='still'?'reduce':'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  if(mode==='late')await page.routeWebSocket('**/ws',async ws=>{
    await pause(1650);ws.connectToServer();
  });
  await page.addInitScript(()=>{
    const t=window.openTimes={};
    const step=()=>{
      const intro=document.getElementById('intro'),cursor=document.getElementById('cursor'),now=Math.round(performance.now());
      if (intro && !intro.hidden) t.first??=now;
      if (cursor && !cursor.hidden) t.cursor??=now;
      if (intro?.hasAttribute('data-handoff')) t.flight??=now;
      if (t.first!=null && intro.hidden) {t.paper=now;return;}
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const snap=async suffix=>{if(dir)await page.screenshot({path:dir+'/open-'+mode+'-'+suffix+'.png',scale:'css'});};
  try {
    await page.goto('http://127.0.0.1:'+port+'/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.openTimes.first!=null);
    if(mode==='fast')await snap('first');
    await page.waitForFunction(q=>{const s=window.textworld?.inspect();return s?.connected && s.cursor.x===q.x && s.cursor.y===q.y && !s.pending;},at,{timeout:8200});
    if(mode==='touch') {
      await page.touchscreen.tap(170,380);
      await page.keyboard.insertText('첫 문장');
      await page.waitForFunction(()=>!window.textworld.inspect().pending);
      assert.equal(app.world.getCell(at.x,at.y)?.text,'첫');
    }
    if(mode==='fast' && !baseline) {
      await page.waitForFunction(()=>window.openTimes.flight!=null,null,{timeout:3200});
      await page.waitForTimeout(165);
      await snap('handoff');
    }
    await page.waitForFunction(()=>window.openTimes.paper!=null,null,{timeout:5000});
    const t=await page.evaluate(()=>window.openTimes);
    const elapsed=t.paper-t.first, covered=t.paper-t.cursor;
    const result={mode,...t,elapsed,covered};
    console.log(result);results.push(result);
    await snap('paper');
    if(!baseline) {
      assert.ok(covered<1850,mode+' waited too long over a ready map');
      if(mode==='late')assert.ok(t.paper>=t.cursor && covered<1100);
      if(mode==='still' || mode==='touch')assert.ok(!t.flight);
    }
    if(mode==='fast'){
      await page.reload();
      await page.waitForFunction(()=>window.textworld?.inspect().connected);
      assert.ok(await page.locator('#intro').isHidden());
    }
  } finally { await page.close(); }
}
try {
  for (const mode of ['fast','late','still','touch']) await open(mode);
  assert.deepEqual(errors,[]);
  if(dir)await writeFile(dir+'/opening.json',JSON.stringify(results,null,2));
} finally { await browser.close();await app.close(); }
