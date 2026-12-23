import { chromium, devices, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { mkdir } from 'node:fs/promises';

const measure=process.env.MEASURE_PICKS==='1';
const app=createTextworld({storagePath:':memory:',gmToken:'',metricsEnabled:measure,
  // End the sample at teardown even when a phone closes without a frame.
  ...(measure?{metricsToken:'fixture',resumeGraceMs:0}:{})});
const port=(await app.listen(0,'127.0.0.1')).port;
const browser=process.env.ENGINE==='webkit' ? await webkit.launch() : await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots=process.env.SHOTS;
const errors=[];
async function snap(p,name,selector='.trace-mark'){
  if (shots) await mkdir(shots,{recursive:true});
  const pixels=await p.screenshot({...(shots?{path:shots+'/'+name+'.png'}:{}),scale:'css'});
  // An overflowing SVG can have a perfectly normal DOM while WebKit clips
  // everything outside its 1px filter box. Read the actual composited image.
  const colors=await p.evaluate(async ({data,selector})=>{
    const layer=document.querySelector(selector);
    if (!layer) return -1;
    const image=new Image();
    image.src='data:image/png;base64,'+data;
    await image.decode();
    const bounds=layer.getBoundingClientRect();
    const view=layer.viewBox?.baseVal;
    const left=bounds.left-(view?.x||0), top=bounds.top-(view?.y||0);
    const ctx=document.createElement('canvas').getContext('2d');
    const wide=layer.classList.contains('edge') || layer.classList.contains('sprig');
    const x=Math.round(left)-(wide?13:6), y=Math.round(top)-(wide?16:6);
    ctx.drawImage(image,-x,-y);
    const {data:rgba}=ctx.getImageData(0,0,wide?26:10,wide?32:27);
    let count=0;
    for(let i=0;i<rgba.length;i+=4) {
      const r=rgba[i], g=rgba[i+1], b=rgba[i+2];
      if(Math.max(r,g,b)-Math.min(r,g,b)>30) count++;
    }
    return count;
  },{data:pixels.toString('base64'),selector});
  if (shots && process.env.ORIGINALS) {
    await p.waitForTimeout(400);
    await p.screenshot({path:shots+'/'+name+'.png'});
  }
  if (colors<5) throw new Error(name+' did not actually paint a trace ('+colors+' coloured pixels)');
  return colors;
}
async function context(name,palette,width=390) {
  const ctx=await browser.newContext({...devices[process.env.ENGINE==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height:844},screen:{width,height:844},deviceScaleFactor:2,
    locale:'ko-KR',reducedMotion:'reduce'});
  await ctx.addInitScript(profile=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    localStorage.setItem('textworld-profile',JSON.stringify(profile));
  },{name,palette});
  return ctx;
}
async function arrive(ctx,x,y=399) {
  const p=await ctx.newPage(); p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:'+port+'/'+(x==null?'':'#x='+x+'&y='+y));
  await p.waitForFunction(x=>window.textworld?.inspect().connected && (x==null||window.textworld.inspect().cursor.x===x),x);
  return p;
}
const write=async (p,s)=>{
  await p.locator('#input').focus(); await p.keyboard.insertText(s);
  await p.waitForFunction(()=>!window.textworld.inspect().pending);
};
const trace=(p,expected)=>p.waitForFunction(expected=>window.textworld.inspect().discovery.traces.some(
  t=>Object.entries(expected).every(([k,v])=>t[k]===v)),expected,{timeout:5500});

const go=async(p,x,y)=>{
  await p.evaluate(([x,y])=>{
    // Writing moves the hand without changing the URL. Revisit the same
    // address with a distinct hash so the browser dispatches hashchange.
    const hash='#x='+x+'&y='+y;
    location.hash=location.hash===hash?'y='+y+'&x='+x:hash;
  },[x,y]);
  await p.waitForFunction(([x,y])=>{const c=window.textworld.inspect().cursor; return c.x===x && c.y===y;},[x,y]);
};
async function close(){ await browser.close(); await app.close(); }
export { app, context, arrive, go, write, trace, snap, errors, close };
