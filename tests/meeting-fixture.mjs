import { chromium, devices, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { mkdir } from 'node:fs/promises';

const app=createTextworld({storagePath:':memory:',gmToken:'',metricsEnabled:false});
const port=(await app.listen(0,'127.0.0.1')).port;
const browser=process.env.ENGINE==='webkit' ? await webkit.launch() : await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots=process.env.SHOTS;
const errors=[];
async function snap(p,name){
  if (!shots)return;
  await mkdir(shots,{recursive:true});
  await p.screenshot({path:shots+'/'+name+'.png',scale:'css'});
}
async function context(name,palette) {
  const ctx=await browser.newContext({...devices[process.env.ENGINE==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:2,
    locale:'ko-KR',reducedMotion:'reduce'});
  await ctx.addInitScript(profile=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    localStorage.setItem('textworld-profile',JSON.stringify(profile));
  },{name,palette});
  return ctx;
}
async function arrive(ctx,x,y=399) {
  const p=await ctx.newPage(); p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:'+port+'/#x='+x+'&y='+y);
  await p.waitForFunction(x=>window.textworld?.inspect().connected && window.textworld.inspect().cursor.x===x,x);
  return p;
}
const write=async (p,s)=>{
  await p.locator('#input').focus(); await p.keyboard.insertText(s);
  await p.waitForFunction(()=>!window.textworld.inspect().pending);
};
const trace=(p,expected)=>p.waitForFunction(expected=>window.textworld.inspect().discovery.traces.some(
  t=>Object.entries(expected).every(([k,v])=>t[k]===v)),expected,{timeout:5500});

const go=async(p,x,y)=>{
  await p.evaluate(([x,y])=>{location.hash='x='+x+'&y='+y;},[x,y]);
  await p.waitForFunction(([x,y])=>{const c=window.textworld.inspect().cursor; return c.x===x && c.y===y;},[x,y]);
};
async function close(){ await browser.close(); await app.close(); }
export { context, arrive, go, write, trace, snap, errors, close };
