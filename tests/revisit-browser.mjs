import { strict as assert } from 'node:assert';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { REPLIES_KEY } from '../public/reply-memory.js';
import { mkdir } from 'node:fs/promises';

const app=createTextworld({storagePath:':memory:',gmToken:'',metricsEnabled:false});
const port=(await app.listen(0,'127.0.0.1')).port;
const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots=process.env.SHOTS;
const errors=[];
async function snap(p,name){
  if (!shots)return;
  await mkdir(shots,{recursive:true});
  await p.screenshot({path:shots+'/'+name+'.png',scale:'css'});
}
async function context(name,palette) {
  const ctx=await browser.newContext({...devices['Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:2,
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
const memory=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),REPLIES_KEY);
const write=async (p,s)=>{
  await p.locator('#input').focus(); await p.keyboard.insertText(s);
  await p.waitForFunction(()=>!window.textworld.inspect().pending);
};
const trace=(p,expected)=>p.waitForFunction(expected=>window.textworld.inspect().discovery.traces.some(
  t=>Object.entries(expected).every(([k,v])=>t[k]===v)),expected,{timeout:5500});
try {
  const a=await context('바람',7),b=await context('물결',5);
  const writer=await arrive(a,3505);
  await write(writer,'다음 역은...');
  await trace(writer,{paired:false,edge:false});
  const at=await memory(writer);
  assert.equal(at.length,1);
  assert.equal(at[0][2],0);
  const firstId=await writer.evaluate(()=>window.textworld.inspect().selfId);
  await writer.close();
  const answer=await arrive(b,3505,400);
  await write(answer,'달맞이역');
  await trace(answer,{paired:true,edge:false,unseen:false});
  assert.equal(await memory(answer),null);
  await answer.close();
  const returning=await arrive(a,3479);
  assert.notEqual(await returning.evaluate(()=>window.textworld.inspect().selfId),firstId);
  await trace(returning,{edge:true,paired:true,unseen:true});
  await snap(returning,'11-two-inks');
  await returning.evaluate(()=>{location.hash='x=3511&y=401';});
  await trace(returning,{edge:false,paired:true,unseen:true});
  await snap(returning,'12-second-visit');
  await trace(returning,{paired:true,unseen:false});
  assert.ok((await memory(returning))[0][2]>at[0][0]);
  await returning.close();
  const again=await arrive(a,3511,401);
  await trace(again,{paired:true,unseen:false});
  const third=await arrive(b,3505,400);
  await write(third,' ' .repeat(10));
  await trace(again,{paired:false});
  assert.deepEqual(errors,[]);
  console.log('PASS two sockets closed before the third visit, a two-colour bearing, visible & seen, no repeat, removal.');
} finally {await browser.close();await app.close();}
