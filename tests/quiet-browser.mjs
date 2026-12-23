// Reproduce a passive first visit and a reply on disposable public-protocol sockets.
// Only the service's own automatic resident is present, with its default budgets.
import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium,devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { residentInk, terminal } from '../server/traces.js';
import { gpsToCell } from '../shared/world.js';

let now = Date.now();
const app=createTextworld({gmToken:'invitation-test',gmRandom:()=>.25,storagePath:':memory:',now:()=>now});
const {port}=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const errors=[],shots=process.env.SHOTS;
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const story=()=>[...app.world.cells.values()].filter(c=>residentInk(c) && terminal(c));
const snap=async (p,id)=>{
  if (!shots) return;
  await mkdir(shots,{recursive:true});
  await p.screenshot({path:shots+'/'+id+'.png',scale:'css'});
};
const visit=async (lat,lon,name,palette) => {
  const p=await browser.newPage({...devices['Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:2,
    locale:'ko-KR',permissions:['geolocation'],geolocation:{latitude:lat,longitude:lon,accuracy:50}});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(profile=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    localStorage.setItem('textworld-profile',JSON.stringify(profile));
  },{name,palette});
  await p.goto('http://127.0.0.1:'+port);
  await p.waitForFunction(q=>{
    const s=window.textworld?.inspect();return s?.connected && !s.pending && s.cursor.x===q.x && Math.abs(s.cursor.y-q.y)<=4;
  },gpsToCell(lat,lon,app.world));
  return p;
};
const control = async command=>{
  const r=await fetch('http://127.0.0.1:'+port+'/api/gm',{method:'POST',
    headers:{authorization:'Bearer invitation-test','content-type':'application/json'},body:JSON.stringify({command})});
  assert.ok(r.ok); return r.json();
};
try {
  const [reader,peer]=await Promise.all([visit(37.5665,126.978,'해진',8),visit(37.54,127.1,'강',5)]);
  await reader.waitForFunction(()=>window.textworld.inspect().peers.some(p=>p.name==='강'));
  now+=11000;
  await wait(3500);
  assert.equal(story().length,0);
  await control('manual');
  await peer.close();
  await reader.waitForFunction(()=>!window.textworld.inspect().peers.some(p=>p.name==='강'));
  now+=16000;
  await wait(2700);
  assert.equal(story().length,0);
  const start=performance.now();
  await control('auto');
  await reader.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(t=>t.resident && !t.paired),null,{timeout:15000});
  const delay=performance.now()-start;
  assert.equal(story().length,1);
  assert.ok(await reader.locator('#connection').isHidden());
  await snap(reader,'07-invitation');
  const at=await reader.evaluate(()=>window.textworld.inspect().cursor);
  assert.ok(!app.world.getCell(at.x,at.y)?.text);
  await reader.touchscreen.tap(195,375);
  await reader.keyboard.insertText('잠들지 않는 마을');
  await reader.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(t=>t.paired && t.resident),null,{timeout:7000});
  assert.equal(app.world.getCell(at.x,at.y)?.text,'잠');
  await reader.waitForTimeout(450);
  await snap(reader,'08-reply');
  await reader.keyboard.insertText('에서 만나자');
  await reader.waitForFunction(()=>!window.textworld.inspect().pending && !window.textworld.inspect().cameraActive);
  await reader.waitForTimeout(300);
  await snap(reader,'09-long-reply');
  const after=await reader.evaluate(()=>window.textworld.inspect().discovery);
  assert.ok(after.traces.some(t=>t.paired && t.resident));
  const end=story()[0], c=app.world.getCell(at.x,at.y);
  assert.notEqual(app.world.authorColorAt(end.author,end.version),app.world.authorColorAt(c.author,c.version));
  await reader.keyboard.press('ArrowDown');
  await reader.waitForFunction(()=>{const s=window.textworld.inspect();return !s.cameraActive &&
    Math.abs(s.cursor.x+.5-s.camera.x-s.viewport.cols/2)<.01;});
  assert.equal(story().length,1);
  assert.deepEqual(errors,[]);
  console.log({paired:true,delayAfterAuto:Math.round(delay),automaticInk:story().length,errors});
} finally {await browser.close();await app.close();}
