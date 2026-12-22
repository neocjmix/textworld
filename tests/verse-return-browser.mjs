// Leave as soon as the last initial has been acknowledged, before the
// next neighbourhood sample. Nobody else has even opened the page yet.
import assert from 'node:assert/strict';
import {REPLIES_KEY} from '../public/reply-memory.js';
import {context,arrive,go,write,trace,snap,errors,close,app} from './meeting-fixture.mjs';
const slides=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))||[],REPLIES_KEY);
const x=3505,y=399;
try {
  const seed=await context('항구',5), second=await context('너울',2), third=await context('갈매기',7);
  const a=await arrive(seed,x,y);
  for (const c of '밤바다') {
    if(c!=='밤')await a.keyboard.press('Enter');
    await write(a,c);
  }
  const first=app.world.seq, before=await slides(a);
  await a.close();
  const b=await arrive(second,x+2,y+1);
  await write(b,'람이 불어');
  const answer=app.world.seq;
  await trace(b,{verse:'010',unseen:false});
  await b.close();
  const a2=await arrive(seed,x-26,y);
  await a2.waitForTimeout(1390);
  console.log('on return',before.length,await a2.evaluate(()=>textworld.inspect().discovery.traces));
  assert.deepEqual(before.map(([n,,to])=>[n,to]),[[first,0]]);
  await trace(a2,{edge:true,unseen:true});
  await snap(a2,'49-edge');
  await a2.waitForTimeout(3010);
  assert.equal((await slides(a2))[0][2],0,'the bearing does not read the line');
  await go(a2,x+6,y+4);
  await trace(a2,{verse:'010',unseen:true});
  await snap(a2,'49-open');
  await trace(a2,{verse:'010',unseen:false});
  assert.deepEqual((await slides(a2)).map(([n,,to])=>[n,to]),[[first,answer]]);
  await a2.close();
  const c=await arrive(third,x+2,y);
  await write(c,'새 부는');
  await go(c,x+2,y+2);
  await write(c,'시 돌아와');
  const last=app.world.seq;
  await trace(c,{kite:true,unseen:false});
  await c.close();
  const a3=await arrive(seed,x+9,y+3);
  await trace(a3,{kite:true,unseen:true});
  await snap(a3,'49-kite');
  await trace(a3,{kite:true,unseen:false});
  assert.deepEqual((await slides(a3)).map(([n,,to])=>[n,to]),[[first,last]]);
  await a3.close();
  const a4=await arrive(seed,x+8,y+1);
  await trace(a4,{kite:true,unseen:false});
  assert.equal(await a4.locator('.fresh-reply').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS early departure, edge dwell, two later visits and quiet after reading');
} finally {await close();}
