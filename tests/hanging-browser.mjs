// Use the normal resident on a disposable socket. Force its rare draw. No
// service token, operator action or player write goes to a public address.
import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {chromium,devices,webkit} from 'playwright';
import {createTextworld} from '../server/index.js';
import {residentInk} from '../server/traces.js';

const app=createTextworld({storagePath:':memory:',metricsEnabled:false,gmToken:'fixture',
  gmRandom:()=>.85});
const {port}=await app.listen(0,'127.0.0.1'), w=app.world;
const browser=process.env.ENGINE==='webkit' ? await webkit.launch() :
  await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const shots=process.env.SHOTS, errors=[];
const users=['가을','이슬','파랑'];
async function visit(i) {
  const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:i?390:320,height:i?844:667},
    deviceScaleFactor:2,permissions:['geolocation'],geolocation:{latitude:37.5665,longitude:126.978,accuracy:60},
    locale:'ko-KR',reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(name=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    localStorage.setItem('textworld-profile',JSON.stringify({name,palette:7}));
  },users[i]);
  await p.goto('http://127.0.0.1:'+port+'/');
  await p.waitForFunction(()=>window.textworld?.inspect().connected && textworld.inspect().cursor.x===3492);
  await p.waitForTimeout(250);
  return p;
}
async function snap(p,i) {
  if(!shots)return;
  await mkdir(shots,{recursive:true});
  await p.waitForTimeout(400);
  await p.screenshot({path:shots+'/48-verse-'+i+'.png',scale:process.env.ORIGINALS?'device':'css'});
}
try {
  const words=new Map([['소','리가 들려'],['나','도 창문을 열었어'],['기','다리던 비야']]);
  const pages=[];
  for (const [i] of users.entries()) {
    const p=await visit(i); pages.push(p);
    const dot=p.locator('.reply-dot:not([hidden])');
    try {await dot.waitFor({timeout:i?7000:24000});}
    catch (error) {
      console.log(i,errors,await p.evaluate(()=>{const s=textworld.inspect();return [s.cursor,s.peers,s.discovery.traces]}));
      console.log([...app.hub.subs.values()].map(({actor:a})=>[a.peer.name,a.peer.x,a.peer.y,a.lastHorizon]));
      await snap(p,'stuck-'+i);
      throw error;
    }
    const invitation=[...w.cells.values()].filter(residentInk);
    assert.equal(invitation.filter(c=>c.text==='봇').length,1);
    assert.ok(invitation.every(c=>c.group.includes(':invitation:verse:') && c.y<399));
    const view=await p.evaluate(()=>textworld.inspect().discovery);
    assert.ok(view.traces.some(t=>t.verse && t.resident && !t.kite));
    await snap(p,i);
    const r=await dot.boundingBox();
    await p.touchscreen.tap(Math.round(r.x+7),Math.round(r.y+7));
    await p.locator('#input:focus').waitFor({timeout:1200});
    const {x,y}=await p.evaluate(()=>textworld.inspect().cursor);
    const initial=w.getCell(x-2,y)?.text;
    assert.ok(words.has(initial),String(initial));
    await p.keyboard.insertText(words.get(initial));
    words.delete(initial);
    await p.waitForFunction(n=>textworld.inspect().discovery.traces.some(t=>t.verse &&
      [...t.verse].filter(c=>c==='1').length===n && t.kite===(n===3)),i+1,{timeout:6000});
    assert.ok(invitation.every(c=>w.getCell(c.x,c.y).version===c.version));
  }
  assert.equal(words.size,0);
  await snap(pages[2],'end');
  assert.deepEqual(errors,[]);
  console.log('PASS labelled resident, three hands using one ink, three separate continuations, no early kite');
} finally {await browser.close();await app.close();}
