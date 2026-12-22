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
  assert.deepEqual(errors,[]);
  console.log('PASS Enter, three original syllables, three completions, a small kite, return and overwrite');
} finally {await close();}
