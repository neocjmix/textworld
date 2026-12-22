// Two clients, the production sampling loop and an accelerated clock. No writes to the public world.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { gpsToCell } from '../shared/world.js';
import { addressOf, readAddress } from '../shared/geography.js';
import { REGIONAL } from '../server/regional-density.js';

let now = Date.now();
const app = createTextworld({ storagePath:':memory:', metricsEnabled:false, gmToken:'', now:()=>now });
const w = app.world;
const { port } = await app.listen(0,'127.0.0.1');
const url = 'http://127.0.0.1:' + port + '/';
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots = process.env.SHOTS;
const errors = [];
const state = p => p.evaluate(()=>window.textworld.inspect());
const snap = async (p, id) => {
  if (!shots) return;
  await mkdir(shots,{recursive:true});
  if (process.env.ORIGINALS) await p.waitForTimeout(400);
  await p.screenshot({path:shots+'/'+id+'.png',scale:process.env.ORIGINALS?'device':'css'});
};
const here = [37.5665,126.978], south = [35.1796,129.0756];
const client = async ([latitude,longitude],hash='') => {
  const p = await browser.newPage({...devices['Pixel 7'], viewport:{width:390,height:844},screen:{width:390,height:844},
    reducedMotion:'reduce', deviceScaleFactor:2, locale:'ko-KR', permissions:['geolocation'],geolocation:{latitude,longitude,accuracy:50}});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copied=url;}}});
  });
  await p.goto(url+hash);
  await p.waitForFunction(()=>window.textworld?.inspect().connected && !window.textworld.inspect().pending);
  return p;
};
const ready = (p,expected) => p.waitForFunction(expected=>{
  const s = window.textworld.inspect();
  return expected === s.world.epoch && s.connected && s.pending === 0;
}, expected, {timeout:6000});
const list = char => [...w.cells.values()].filter(c=>c.text===char);
const write = (author, x,y,text) => w.applyWrite({ author,id:author+':input:'+(w.seq+1),epoch:w.epoch,x,y,text });
try {
  assert.ok(app.regional && w.width===4096);
  const at = gpsToCell(...here,w);
  const link = addressOf(at,w);
  const [a,b] = await Promise.all([client(here),client(south)]);
  await a.waitForFunction(at=>window.textworld.inspect().cursor.x===at.x,at);
  await b.waitForFunction(at=>window.textworld.inspect().cursor.x===at.x,gpsToCell(...south,w));
  await a.locator('#input').focus();
  await a.keyboard.insertText('한');
  await ready(a,w.epoch);
  const dev = await a.context().newCDPSession(a);
  await dev.send('Input.imeSetComposition',{text:'글',selectionStart:1,selectionEnd:1});
  assert.equal((await state(a)).composing,true);
  const epoch = w.epoch;
  for (let i=0;i<18;i++) write(i%2 ? 'A' : 'B',3459,405+i*2,'ㄱ'.repeat(10));
  assert.equal(app.regional.observe(),null);
  const load = [...app.regional.ink.bins.values()].map(b=>b.total);
  console.log('sample',load);
  assert.ok(load.some(n=>n>300));
  now+=REGIONAL.warmupMs+1000;
  await Promise.all([ready(a,epoch+1),ready(b,epoch+1)]);
  assert.equal(w.width,4104);
  const draft = await state(a);
  assert.equal(draft.composing,true);
  assert.equal(await a.locator('#input').textContent(),'한글');
  assert.equal(list('한').length,1);
  assert.equal(list('한')[0].x+2,draft.cursor.x);
  await snap(a,'04-draft');
  await dev.send('Input.insertText',{text:'글'});
  await a.waitForFunction(()=>!window.textworld.inspect().pending && !window.textworld.inspect().composing);
  assert.equal(list('글').length,1);
  await a.keyboard.insertText('이 여기까지 들리나요');
  await ready(a,w.epoch);
  await a.click('#share');
  const saved=new URL(await a.evaluate(()=>window.copied));
  const hint=new URLSearchParams(saved.hash.slice(1));
  assert.ok(hint.get('ink'));
  await b.click('#overview-toggle');
  await b.waitForFunction(()=>{const s=window.textworld.inspect().overview;return s.progress>.95 && s.mappedLand;});
  await snap(a,'06-saved');
  const start = w.width;
  for (let i=0; i<3; i++) {
    const epoch = w.epoch;
    now+=REGIONAL.growEveryMs+1000;
    await Promise.all([ready(a,epoch+1),ready(b,epoch+1)]);
    assert.equal((await state(b)).overview.chartEpoch,w.epoch);
    assert.equal(list('한')[0].x+2,list('글')[0].x);
    assert.equal(list('요')[0].x+2,(await state(a)).cursor.x);
  }
  assert.ok(w.width>start);
  await b.waitForFunction(()=>window.textworld.inspect().overview.mappedLand);
  await snap(b,'05-expanded');
  const before=(await state(b)).cursor;
  await b.click('#overview-toggle');
  await b.waitForFunction(()=>window.textworld.inspect().overview.progress===0);
  assert.deepEqual((await state(b)).cursor,before);
  const c=await client(south,'#'+link);
  const target=readAddress(new URLSearchParams(link),w);
  await c.waitForFunction(at=>window.textworld.inspect().cursor.x===at.x,target);
  assert.deepEqual((await state(c)).cursor,target);
  await c.waitForFunction(()=>window.textworld.inspect().cells.some(c=>c.text==='글'));
  await snap(c,'06-return');
  assert.equal(list('글').length,1);
  const end=(await state(a)).cursor;
  const place=readAddress(hint,w);
  assert.notDeepEqual(place,end);
  const d=await client(south,saved.hash);
  const reached=(p,at)=>p.waitForFunction(at=>{
    const s=window.textworld.inspect();
    return s.connected && s.cursor.x===at.x && s.cursor.y===at.y && s.cells.some(c=>c.text==='한');
  },at,{timeout:5500});
  await reached(d,end);
  const fits=async(p,first,last)=>{
    await p.waitForFunction(([first,last])=>{
      const {camera,viewport}=window.textworld.inspect();
      return camera.x<=first.x-1 && camera.x+viewport.cols>last.x+1;
    },[first,last],{timeout:3500});
    const {camera,viewport,cursor}=await state(p);
    console.log('both ends in view',camera.x,first.x,last.x,camera.x+viewport.cols,cursor);
  };
  await fits(d,list('한')[0],end);
  await snap(d,'07-follow');
  const first={x:list('한')[0].x,y:list('한')[0].y};
  await c.evaluate(hash=>location.hash=hash,addressOf(first,w));
  await reached(c,first);
  await c.click('#share');
  const left=new URL(await c.evaluate(()=>window.copied));
  assert.ok(new URLSearchParams(left.hash.slice(1)).has('ink'));
  await d.evaluate(hash=>location.hash=hash,left.hash);
  await reached(d,first);
  await fits(d,list('한')[0],end);
  await snap(d,'07-left');
  write('B',end.x-2,end.y,'봄');
  const e=await client(south,saved.hash);
  await reached(e,place);
  await snap(e,'07-erased');
  console.log('shared, then overwritten',{end,place});
  assert.deepEqual(errors,[]);
  console.log({ epoch:w.epoch, from:at, originalLink:target, ink:[list('한')[0].x,list('한')[0].y], map:w.geography, errors });
} finally { await browser.close(); await app.close(); }
