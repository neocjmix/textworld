import {strict as assert} from 'node:assert';
import {app,context,arrive,write,go,snap,trace,errors,close} from './meeting-fixture.mjs';

const {world}=app, x=3492, y=399;
const state=p=>p.evaluate(()=>textworld.inspect());
const users=await Promise.all([context('다래',6),context('물결',7),context('구름',2,320)]);
const offer=async(p,mask,i)=>{
  await trace(p,{verse:mask});
  const dot=p.locator('.reply-dot:not([hidden])');
  await dot.waitFor({timeout:4000});
  await p.waitForFunction(()=>!textworld.inspect().cameraActive && !textworld.inspect().cursorActive);
  await snap(p,'47-'+i+'-verse');
  const b=await dot.boundingBox();
  await p.touchscreen.tap(Math.round(b.x+b.width/2),Math.round(b.y+b.height/2));
  await p.locator('#input:focus').waitFor({timeout:1400});
  assert.deepEqual((await state(p)).cursor,{x:x+2,y:y+i});
};
const words=['리가 들려','도 창문을 열었어','다리던 비야'];
const row=i=>Array.from({length:26},(_,n)=>world.getCell(x+n,y+i)?.text||'').join('');
try {
  const a=await arrive(users[0],x,y);
  for(const [i,s] of [...'소나기'].entries()) {
    if(i) await a.keyboard.press('Enter');
    await write(a,s);
  }
  assert.deepEqual([0,1,2].map(row),[...'소나기']);
  const b=await arrive(users[1],x+9,y-4);
  await offer(b,'000',0);
  assert.equal(await a.locator('.reply-dot:not([hidden])').count(),0);
  await write(b,words[0]);
  await offer(a,'100',1);
  await write(a,words[1]);
  const c=await arrive(users[2],x+11,y+6);
  await offer(c,'110',2);
  await write(c,words[2]);
  if (process.env.INSPECT) {
    await c.waitForTimeout(1500);
    console.log([0,1,2].map(row),errors);
    for (const [i,p] of [a,b,c].entries()) {
      const s=await state(p);
      console.log(i,s.discovery.traces,s.cursor);
      await p.screenshot({path:process.env.SHOTS+'/47-look'+i+'.png',scale:'css'});
    }
    console.log([...app.hub.subs.values()].map(({actor})=>actor.lastHorizon));
  }
  await Promise.all([a,b,c].map(p=>trace(p,{verse:'111',kite:true})));
  await snap(c,'47-3-verse');
  assert.deepEqual([0,1,2].map(row),words.map((s,i)=>'소나기'[i]+s));
  for (const p of [a,b,c])assert.equal(await p.locator('.reply-dot:not([hidden])').count(),0);
  await Promise.all([a,b,c].map(p=>p.close()));
  const d=await arrive(users[0],x+8,y+4);
  await trace(d,{verse:'111',kite:true});
  await snap(d,'47-4-verse');
  await go(d,x,y+1);
  await write(d,'눈');
  await d.waitForFunction(()=>!textworld.inspect().discovery.traces.some(m=>m.verse),null,{timeout:3500});
  assert.equal(row(1),'눈'+words[1]);
  await d.close();

  // All three positions to the right are under the tools. Keep the short
  // cue on the paper and point to the initial, never to a button above it.
  world.setAuthorPalette('maker',5);
  world.applyWrite({x:2315,y:690,text:'소\n나\n기',author:'maker',id:'maker:input:1',epoch:world.epoch});
  const e=await arrive(await context('원주',9,412),2300,700);
  await e.setViewportSize({width:412,height:869});
  await trace(e,{edge:true,cut:true});
  await snap(e,'47-5-cut');
  const cue=await e.locator('svg.trace-mark.edge').boundingBox();
  const bar=await e.locator('.map-actions').boundingBox();
  assert.ok(cue.x<bar.x-20,'the tip ends before the word');
  assert.equal(await e.locator('.reply-dot:not([hidden])').count(),0);
  await go(e,2314,700);
  await e.locator('.reply-dot:not([hidden])').waitFor({timeout:4500});
  assert.equal(await e.locator('.trace-mark.edge').count(),0);
  // A little lower on glass the thread itself fits too. Keep both.
  await go(e,2302,700);
  await trace(e,{verse:'000'});
  await trace(e,{edge:true,cut:true});
  await snap(e,'47-6-thread','.trace-mark.edge');
  await e.context().close();

  // The last syllable of the lower sentence fits in the subscription.
  // The twelfth cell of the middle opening does not. Read before writing.
  const ink=(x,y,text,author)=>world.applyWrite({x,y,text,author,
    id:author+':input:'+world.seq,epoch:world.epoch});
  world.setAuthorPalette('rain',2);
  world.setAuthorPalette('dawn',7);
  ink(3635,390,'소\n나\n기','maker');
  ink(3637,390,words[0],'rain');
  ink(3637,392,words[2],'dawn');
  const f=await arrive(await context('인천',3),3621,393);
  await trace(f,{verse:'101'});
  await trace(f,{edge:true,cut:true});
  assert.equal(await f.locator('.reply-dot:not([hidden])').count(),0);
  await snap(f,'47-7-broken','.trace-mark.edge');
  await go(f,3635,393);
  await f.locator('.reply-dot:not([hidden])').waitFor({timeout:4200});
  assert.equal(await f.locator('.trace-mark.edge').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Enter, three original syllables, three completions, a small kite, return and overwrite');
} finally {await close();}
