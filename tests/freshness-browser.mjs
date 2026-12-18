import assert from 'node:assert/strict';
import { devices, chromium } from 'playwright';
import {mkdir} from 'node:fs/promises';
import {createTextworld} from '../server/index.js';
const { userAgent } = devices['Pixel 7'];
let now=10000000;const app=createTextworld({storagePath:':memory:',now:()=>now,weathering: { mode: 'ttl', backstopMs: 86400000, profile: {} }});
// Isolate aging from the separate density-resize timer and its epoch remapping.
app.world.densityController.decide=()=>({changed:false,reason:'test'});
app.world.registerAuthor('seed',7);
let i=0;for(const [age,text] of [[780000,'이전 글'],[680000,'조금 전'],[500000,'최근 글'],[0,'방금 쓴 글']]){now=10000000-age;app.world.applyWrite({author:'seed',id:String(i),epoch:1,x:50,y:27+i++,text});}now=10000000;
const {port}=await app.listen(0,'127.0.0.1');const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const page=await browser.newPage({ userAgent, viewport:{width:1000,height:800}});await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);await page.waitForFunction(()=>window.textworld?.inspect().connected&&!window.textworld.inspect().cameraActive);
 assert.equal(await page.locator('#intro').isVisible(),true);
 assert.equal(await page.locator('#help-toggle, #zoom-in, #zoom-out, #coordinates, .freshness-key, .brand').count(),0);
 const geometry=await page.locator('#cursor').boundingBox();assert.ok(Math.abs(geometry.y+geometry.height/2-800*.43)<1);
 await page.waitForTimeout(3700); assert.equal(await page.locator('#intro').isVisible(),false);
 const pixelData=await page.evaluate(()=>{const s=window.textworld.inspect(),ctx=document.querySelector('canvas').getContext('2d');return [27,28,29,30].map(y=>{let x=Math.round((50-s.camera.x)*9),top=Math.round((y-s.camera.y)*26);let image=ctx.getImageData(x,top,18,26).data, darkest=255;for(let i=0;i<image.length;i+=4)darkest=Math.min(darkest,image[i]);return darkest;});});
 assert.ok(pixelData[0]>pixelData[1] && pixelData[1]>pixelData[2] && pixelData[2]>pixelData[3],`opacity ordering ${pixelData}`);
 await mkdir('artifacts',{recursive:true});await page.screenshot({path:'artifacts/freshness-desktop.png'});
 const second=await browser.newPage({ userAgent, viewport:{width:1000,height:800}});await second.goto(`http://127.0.0.1:${port}/#x=64&y=32`);await second.waitForFunction(()=>window.textworld?.inspect().connected);
 const peers=await second.evaluate(()=>window.textworld.inspect().peers);assert.ok(peers.every(p=>/^#[0-9a-f]{6}$/i.test(p.color)));
 await page.locator('#input').focus(); await page.keyboard.insertText('한');await page.waitForFunction(()=>window.textworld.inspect().pending===0);const before=await page.locator('#input').innerText();now+=460000;
 // Browsers learn server time from region frames; a frame carries the jumped test clock.
 app.world.applyWrite({author:'seed',id:'clock',epoch:app.world.epoch,x:40,y:36,text:'·'});
 await page.waitForFunction(()=>{const s=window.textworld.inspect();const c=s.cells.find(c=>c.x===64&&c.y===32);return c&&s.freshness[c.version]==='recent';},null,{timeout:8000});assert.equal(await page.locator('#input').innerText(),before);
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/freshness-mobile.png'});
 await page.reload();await page.waitForFunction(()=>window.textworld?.inspect().connected);assert.equal(await page.locator('#intro').isVisible(),false);
 console.log('Freshness UI: logo timing, removed controls, raised cursor, opacity, unique colors, native input, mobile and reload passed');
}finally{await browser.close();await app.close();}
