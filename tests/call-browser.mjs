// Two independent GPS landings. Only clocks, native text and a tap are
// supplied. No visit URL, test-only movement or injected world content.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {createTextworld} from '../server/index.js';
import {residentInk,terminal} from '../server/traces.js';
import {gpsToCell} from '../shared/world.js';

const wk=process.env.ENGINE==='webkit';
const tree=process.argv.includes('--tree');
const browser=wk?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const app=createTextworld({storagePath:':memory:',gmToken:'local-call-test',metricsEnabled:false,
  ...(tree?{gmRandom:()=>.1}:{})});
const port=(await app.listen(0,'127.0.0.1')).port;
const errors=[],shots=process.env.SHOTS;
const lat=37.5665,lon=126.978,origin=gpsToCell(lat,lon,app.world);
const state=p=>p.evaluate(()=>window.textworld.inspect());
const ends=()=>[...app.world.cells.values()].filter(c=>residentInk(c)&&terminal(c));
const snap=async(p,id)=>{
  if(shots) {
    await mkdir(shots,{recursive:true});
    await p.waitForTimeout(350);
    await p.screenshot({path:shots+'/'+id+'.png'});
  }
};
async function visit(name,palette) {
  const p=await browser.newPage({...devices[wk?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},
    deviceScaleFactor:2,locale:'ko-KR',permissions:['geolocation'],geolocation:{latitude:lat,longitude:lon,accuracy:40}});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(value=>localStorage.setItem('textworld-profile',JSON.stringify(value)),{name,palette});
  await p.goto('http://127.0.0.1:'+port+'/');
  await p.waitForFunction(at=>{
    const s=window.textworld?.inspect();
    return s?.connected && !s.pending && !s.cameraActive && !s.cursorActive &&
      document.querySelector('#intro').hidden && s.cursor.x===at.x && Math.abs(s.cursor.y-at.y)<=4;
  },origin);
  return p;
}
async function write(p,letters) {
  await p.touchscreen.tap(195,373);
  for (const text of letters) {
    await p.keyboard.insertText(text);
    await p.waitForFunction(()=>!window.textworld.inspect().pending);
    await p.waitForTimeout(120);
  }
}
try {
  const a=await visit('마루',7);
  const start=(await state(a)).cursor;
  await write(a,tree?['나','무']:['안','녕']);
  assert.equal(app.world.getCell(start.x+2,start.y).text,tree?'무':'녕');
  const began=performance.now();
  await snap(a,tree?'50-tree':'33-alone');
  await a.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(t=>t.resident && !t.paired),null,{timeout:32000});
  const delay=performance.now()-began;
  assert.ok(delay>9700,delay.toFixed());
  assert.equal(ends().length,1);
  assert.equal(ends()[0].y,start.y+1);
  assert.equal(app.world.getCell(start.x,start.y+1).text,'봇');
  assert.equal(await a.locator('#connection').isHidden(),true);
  await snap(a,tree?'50-shade':'34-call');
  const b=await visit('소리',5);
  const next=(await state(b)).cursor;
  console.log({start,next,delayMs:Math.round(delay)});
  await snap(b,tree?'50-seat':'35-listener');
  assert.deepEqual(next,{x:start.x,y:start.y+2});
  const greeting=[...app.world.cells.values()].filter(c=>c.version===ends()[0].version).map(c=>c.text).join('');
  if (tree)assert.ok(greeting.includes('그늘'));
  const answer=tree?'반쯤 읽은 책':greeting.includes('파도')?'도시':greeting.includes('별')?'고래자리':greeting.includes('역')?'은하수역':'파도마을';
  await write(b,[answer]);
  await a.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(t=>t.paired && t.bridge && t.lines===2 && !t.flower),null,{timeout:6000});
  assert.equal(app.world.getCell(start.x,start.y+2).text,answer[0]);
  await b.waitForFunction(()=>window.textworld.inspect().peers.some(p=>p.name==='마루'));
  assert.ok(await b.locator('#connection').isHidden());
  assert.equal(ends().length,1);
  await snap(b,tree?'50-book':'36-hello');
  await snap(a,tree?'50-two':'37-two');
  if (tree) {
    const c=await visit('초록',2);
    assert.deepEqual((await state(c)).cursor,{x:start.x,y:start.y+3});
    await write(c,['책갈피 대신 단풍잎']);
    await a.waitForFunction(()=>textworld.inspect().discovery.traces.some(t=>t.flower && t.lines===3 && t.bridge),
      null,{timeout:6000});
    await snap(c,'50-leaf');
    assert.equal(ends().length,1);
    assert.equal(app.world.getCell(start.x,start.y).text,'나');
    assert.equal(app.world.getCell(start.x,start.y+3).text,'책');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',greeting,answer);
} finally {await browser.close();await app.close();}
