import assert from 'node:assert/strict';
import { gpsToCell } from '../shared/world.js';
import { usageReport } from '../scripts/usage-report.mjs';
import { USAGE_SAMPLE } from '../server/usage-patterns.js';

process.env.MEASURE_PICKS='1';
const {app,context,arrive,write,trace,go,close,errors}=await import('./meeting-fixture.mjs');
const {world:w,measurements:m}=app;
const start=(x,y,bot=false)=>w.applyWrite({x,y,author:'first',epoch:w.epoch,
  id:'first:'+(bot?'invitation':'input')+':'+(w.seq+1),text:bot?'봇·다음 역은…':'뭐 먹을까?'});
async function read() {
  await new Promise(resolve=>setTimeout(resolve,160));
  m.record(USAGE_SAMPLE);
  m.flush();
  return usageReport(m.read({period:86400}),{period:86400,since:0,before:Date.now()}).totals[0].sources.public_ws;
}

try {
  // The first browser did nothing to select a place below the question.
  const gps={latitude:37.5665,longitude:126.978,accuracy:40};
  const at=gpsToCell(gps.latitude,gps.longitude,w);
  start(at.x,at.y);
  const ctx=await context('봄',2);
  await ctx.grantPermissions(['geolocation']);
  await ctx.setGeolocation(gps);
  const p=await arrive(ctx);
  await p.waitForFunction(at=>{
    const s=window.textworld.inspect();
    return s.cursor.x===at.x && s.cursor.y===at.y+1 && !s.pending;
  },at,{timeout:5400});
  await write(p,'나무');
  await trace(p,{paired:true});
  await ctx.close();
  const first=await read();
  assert.equal(first.lines.joined,1);
  assert.deepEqual(first.picks,{writers:1,visitor:0,resident:0});
  console.log('automatic',first.lines,first.picks);
  let writers=1,visitor=0,resident=0;
  for(const [i,mode] of ['tap only','move','replace','visitor','resident'].entries()) {
    // A recent human trace would suppress the bot in the same neighbourhood.
    const x=640+384*i,y=402;
    start(x,y,mode==='resident');
    const tab=await arrive(await context('여름',4),x+5,y);
    const dot=tab.locator('.reply-dot:not([hidden])');
    await dot.waitFor({timeout:5400});
    const r=await dot.boundingBox();
    await tab.touchscreen.tap(Math.round(r.x+r.width/2),Math.round(r.y+r.height/2));
    await tab.waitForFunction(({x,y})=>{
      const s=window.textworld.inspect();
      return s.cursor.x===x && s.cursor.y===y+1 && !s.pending;
    },{x,y},{timeout:2400});
    if(mode==='move') {
      await go(tab,x,y+2);
      await go(tab,x,y+1);
    }
    if(mode==='replace')start(x,y);
    if(mode!=='tap only') {
      writers++;
      await write(tab,mode==='resident'?'은행나무역':'따뜻한 국수');
      assert.equal(w.getCell(x,y+1).text, mode==='resident'?'은':'따');
    }
    if(mode==='visitor')visitor++;
    if(mode==='resident')resident++;
    await tab.context().close();
    const {picks}=await read();
    console.log(mode,picks);
    assert.deepEqual(picks,{writers,visitor,resident});
  }
  assert.deepEqual(errors,[]);
} finally { await close(); }
