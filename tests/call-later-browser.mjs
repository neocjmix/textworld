// Separate visits on the same two devices, with a quiet night between.
// Use the real resident, halo, ink expiry and local storage on loopback.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {createTextworld} from '../server/index.js';
import {gpsToCell} from '../shared/world.js';
import {expire} from '../server/expiration.js';
import {REPLIES_KEY} from '../public/reply-memory.js';

let offset=0;
const minutes=Number(process.env.AWAY||660);
const wk=process.env.ENGINE==='webkit';
const tree=!process.argv.includes('--hello');
const app=createTextworld({storagePath:':memory:',gmToken:'fixture',gmRandom:()=>.1,
  now:()=>Date.now()+offset,metricsEnabled:false,resumeGraceMs:0});
const {world}=app;
const url='http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/';
const gps={latitude:37.5665,longitude:126.978,accuracy:40};
const origin=gpsToCell(gps.latitude,gps.longitude,world);
const browser=wk?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?
  {executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const errors=[],shots=process.env.SHOTS;
const device=(name,palette)=>browser.newContext({...devices[wk?'iPhone 13':'Pixel 7'],
  locale:'ko-KR',reducedMotion:'reduce',geolocation:gps,permissions:['geolocation'],
  viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:2}).then(async ctx=>{
    await ctx.addInitScript(v=>localStorage.setItem('textworld-profile',JSON.stringify(v)),{name,palette});
    return ctx;
  });
const picture=async(p,id)=>{
  if(!shots)return;
  await mkdir(shots,{recursive:true});
  await p.screenshot({path:shots+'/56-'+id+'.png',scale:process.env.ORIGINALS?'device':'css'});
};
const state=p=>p.evaluate(()=>window.textworld.inspect());
const saved=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),REPLIES_KEY);
async function arrive(ctx, savedPlace) {
  const p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(ms=>{const clock=Date.now;Date.now=()=>clock()+ms;},offset);
  await p.goto(url);
  await p.waitForFunction(({at, returning})=>{
    const s=window.textworld?.inspect();
    return s?.connected && !s.pending && !s.cameraActive && !s.cursorActive &&
      document.querySelector('#intro').hidden && s.cursor.x===at.x && Math.abs(s.cursor.y-at.y)<=(returning?0:4);
  },{at:savedPlace || origin,returning:!!savedPlace},{timeout:8500});
  return p;
}
async function write(p,text) {
  await p.touchscreen.tap(195,370);
  for (const syllable of text) {
    await p.keyboard.insertText(syllable);
    await p.waitForFunction(()=>!textworld.inspect().pending);
    await p.waitForTimeout(85);
  }
}
const leave=async p=>{await p.close();await new Promise(r=>setTimeout(r,170));};
const trace=(p,test,timeout=4600)=>p.waitForFunction(test,null,{timeout});
try {
  const first=await device('풀잎',7), second=await device('기차',5);
  const a=await arrive(first);
  await write(a,tree?'나무':'안녕');
  await trace(a,()=>textworld.inspect().discovery.traces.some(t=>t.resident && !t.paired),31000);
  await a.waitForTimeout(470);
  await picture(a,'dusk');
  const last=(await state(a)).cursor;
  const before=await saved(a);
  console.log('before',before.map(([n,,s])=>[n,s]));
  await leave(a);
  offset+=2*60000;
  const b=await arrive(second);
  assert.deepEqual((await state(b)).cursor,{x:origin.x,y:origin.y+2});
  await write(b,tree?'반쯤 읽은 책':'은하수역');
  await trace(b,()=>textworld.inspect().discovery.traces.some(t=>t.paired && t.bridge));
  await b.waitForTimeout(300);
  await picture(b,'reply');
  await leave(b);
  offset=minutes*60000;
  while(expire(world)){}
  const c=await arrive(first,last);
  await c.waitForTimeout(1390);
  const marks=(await state(c)).discovery.traces;
  const ink=Array.from({length:3},(_,i)=>world.getCell(origin.x,origin.y+i)?.text);
  console.log('after',minutes,ink,(await state(c)).cursor,marks.map(t=>[t.bridge,t.unseen,t.lines]));
  await picture(c,'dawn');
  await c.waitForTimeout(3150);
  await picture(c,'read');
  const after=await saved(c);
  console.log('stored',after.map(([n,,s])=>[n,s]));
  await leave(c);
  assert.deepEqual(errors,[]);
  assert.equal(ink[0],tree?'나':'안');
  assert.equal(ink[2],tree?'반':'은');
  assert.ok(marks.some(t=>t.unseen && t.bridge && t.lines===2));
  assert.ok(before.length===1 && after[0][2]>before[0][2]);
} finally {await browser.close();await app.close();}
