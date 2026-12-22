import { strict as assert } from 'node:assert';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { gpsToCell } from '../shared/world.js';
import { createServerDecoder } from './server-message.js';

const app=createTextworld({storagePath:':memory:',gmToken:''});
const {port}=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const latitude=37.5665,longitude=126.978;
const origin=gpsToCell(latitude,longitude,app.world);
app.world.applyWrite({author:'first',id:'first:input:1',epoch:app.world.epoch,...origin,text:'다음 역은?'});
const errors=[];
try {
  const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},
    deviceScaleFactor:2,locale:'ko-KR',permissions:['geolocation'],geolocation:{latitude,longitude,accuracy:50}});
  let waiting=false,release=false;
  const held=[];
  await context.routeWebSocket('**/ws',ws=>{
    const server=ws.connectToServer(), decode=createServerDecoder();
    server.onMessage(data=>{
      for (const m of decode(data)) {
        if (m.type==='error') errors.push(m);
        if (m.placement) waiting=true;
      }
      if (waiting && !release) held.push(()=>ws.send(data));
      else ws.send(data);
    });
  });
  const p=await context.newPage();
  p.on('pageerror',err=>errors.push(err.message));
  await p.addInitScript(()=>sessionStorage.setItem('textworld-intro-seen','1'));
  await p.goto('http://127.0.0.1:'+port);
  await p.waitForFunction(q=>window.textworld?.inspect().cursor?.x===q.x,origin);
  for (let i=0;i<100 && !waiting;i++) await p.waitForTimeout(25);
  assert.ok(waiting);
  await p.locator('#input').focus();
  await p.keyboard.insertText('달맞이');
  await p.waitForFunction(()=>window.textworld.inspect().pending===1);
  const dev=await context.newCDPSession(p);
  await dev.send('Input.imeSetComposition',{text:'역',selectionStart:1,selectionEnd:1});
  release=true;
  for (const send of held) send();
  await p.waitForFunction(q=>{
    const s=window.textworld.inspect();return s.pending===0 && s.cursor.y===q.y+1 && s.composing;
  },origin,{timeout:4000});
  await dev.send('Input.insertText',{text:'역'});
  await p.waitForFunction(()=>!window.textworld.inspect().pending && !window.textworld.inspect().composing);
  const {x,y}=origin;
  assert.equal(app.world.getCell(x,y).text,'다');
  assert.equal(app.world.getCell(x,y+1).text,'달');
  assert.equal(app.world.getCell(x+6,y+1).text,'역');
  assert.equal([...app.world.cells.values()].filter(c=>c.text==='달').length,1);
  await p.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(t=>t.paired));
  await p.waitForTimeout(550);
  if (process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+'/10-landing.png',scale:'css'});
  await p.click('#gps');
  await p.waitForFunction(q=>{const s=window.textworld.inspect();return s.cursor.y===q.y && s.cursor.x===q.x;},origin);
  assert.deepEqual(errors,[]);
  console.log('PASS delayed seat assignment rebases one committed word and one Hangul draft. GPS still returns exactly.');
} finally {await browser.close();await app.close();}
