// Read back the real map canvas while an otherwise normal connection holds a
// small view across the torus seam, then expands it to the requested viewport.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';

const app = createTextworld({storagePath: ':memory:', now: () => 1000});
const {port} = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
try {
  await mkdir('artifacts', {recursive:true});
  const page = await browser.newPage({...devices['iPhone 13'], deviceScaleFactor:2});
  await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen','1'));
  let upstream, requested;
  await page.routeWebSocket('**/ws', route => {
    upstream = route.connectToServer();
    route.onMessage(raw => {
      const msg = JSON.parse(raw);
      if (msg.type === 'hello') { requested = msg.view; msg.view = {cols:14,rows:8}; }
      if (msg.type === 'view') { requested = {cols:msg.cols,rows:msg.rows}; Object.assign(msg,{cols:14,rows:8}); }
      upstream.send(JSON.stringify(msg));
    });
  });
  await page.goto('http://127.0.0.1:'+port+'/#x=1&y=1');
  await page.waitForFunction(() => {
    const s = window.textworld?.inspect();
    return s?.cursor.x === 1 && s.observedView?.cols === 14 && !s.cameraActive;
  });
  await page.waitForTimeout(250); // Initial navigation may also have revealed dots.
  await page.evaluate(() => {
    const s = window.textworld.inspect(), canvas = document.querySelector('#field'), ctx = canvas.getContext('2d');
    // At default zoom dot centers are 26 CSS pixels apart along both axes.
    const right = Math.floor((s.camera.x*9 + innerWidth-20)/26)*26;
    const y = Math.round((s.camera.y*26 + innerHeight/2)/26)*26;
    const px = Math.round((right-s.camera.x*9)*devicePixelRatio), py = Math.round((y-s.camera.y*26)*devicePixelRatio);
    window.sampleHalo = () => {
      const side=20, pixels=ctx.getImageData(px-side/2,py-side/2,side,side).data;
      let ink=0;
      for(let i=0;i<pixels.length;i+=4) ink += 255-pixels[i];
      return ink;
    };
    window.dotGap = ctx.getImageData(px+15,py+15,1,1).data[0];
  });
  assert.equal(await page.evaluate(()=>window.dotGap),255,'paper between pending dots stays white');
  await page.screenshot({path:'artifacts/fetch-dots-pending.png'});
  await page.evaluate(()=>{
    window.samples=[];
    const end=performance.now()+1000;
    function record() {
      window.samples.push(window.sampleHalo());
      if(performance.now()<end) requestAnimationFrame(record);
    }
    record();
  });
  upstream.send(JSON.stringify({type:'view',...requested}));
  await page.waitForFunction(cols=>window.textworld.inspect().observedView.cols === cols, requested.cols);
  await page.waitForTimeout(300);
  const samples = await page.evaluate(()=>window.samples);
  const pending=samples[0], clear=samples.at(-1);
  assert.ok(clear>0 && pending>clear*1.5, 'a normal crisp dot remains after arrival');
  assert.ok(samples.some(n=>n>clear+50 && n<pending-50), 'shadow fades through intermediate pixels');
  await page.screenshot({path:'artifacts/fetch-dots-settled.png'});
  console.log({pending,clear,intermediate:new Set(samples).size-2});
} finally {await browser.close(); await app.close();}
