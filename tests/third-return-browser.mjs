// A and B never learn C's version until returning to the same neighbourhood.
// In particular the question was entered in pieces, as with a Korean IME.
import {strict as assert} from 'node:assert';
import {context,arrive,go,write,trace,snap,errors,close,app} from './meeting-fixture.mjs';
import {REPLIES_KEY} from '../public/reply-memory.js';
const memory=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),REPLIES_KEY);
const waitSeat=async p=>{
  await p.locator('.reply-dot:not([hidden])').waitFor({timeout:3600});
  await p.waitForFunction(()=>!window.textworld.inspect().cameraActive);
  const b=await p.locator('.reply-dot').boundingBox();
  await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);
  await p.locator('#input:focus').waitFor({timeout:1200});
};
const x=3505,y=399;
try {
  const a=await context('첫 눈',7),b=await context('파도',5),c=await context('산책',2);
  const first=await arrive(a,x,y);
  await write(first,'뭐 먹을');
  const start=app.world.seq;
  await write(first,'까?');
  const end=app.world.seq;
  await trace(first,{paired:false,edge:false});
  assert.notEqual(start,end);
  assert.equal((await memory(first))[0][0],end);
  await first.close();
  const answer=await arrive(b,x+9,y+4);
  await waitSeat(answer);
  await write(answer,'따뜻한');
  const second=app.world.seq;
  await write(answer,' 국수');
  await trace(answer,{paired:true,edge:false});
  assert.deepEqual((await memory(answer))?.map(r=>r[0]),[second]);
  await answer.close();
  const before=await arrive(a,x+3,y+3);
  await trace(before,{unseen:true});
  await snap(before,'51-after-soup');
  await trace(before,{unseen:false});
  assert.equal((await memory(before))[0][2],second);
  await before.close();
  const third=await arrive(c,x+12,y);
  await waitSeat(third);
  await write(third,'두 그릇 주세요');
  const added=app.world.seq;
  await trace(third,{flower:true,unseen:false});
  await third.close();
  const [one,two]=await Promise.all([arrive(a,x-26,y),arrive(b,x-26,y)]);
  await Promise.all([trace(one,{edge:true,unseen:true}),trace(two,{edge:true,unseen:true})]);
  await snap(two,'52-another-line');
  await Promise.all([go(one,x+5,y+3),go(two,x+9,y+5)]);
  for(const p of [one,two])await trace(p,{flower:true,unseen:true});
  await snap(two,'44-on-return');
  await Promise.all([trace(one,{flower:true,unseen:false}),trace(two,{flower:true,unseen:false})]);
  for(const [p,own] of [[one,end],[two,second]]) {
    const records=await memory(p);
    assert.deepEqual(records.map(([from,,to])=>[from,to]),[[own,added]]);
    await p.close();
  }
  const later=await arrive(b,x+9,y+5);
  await trace(later,{flower:true,unseen:false});
  await later.waitForTimeout(400);
  assert.equal(await later.locator('.fresh-reply').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS question ending and reply start both notice the third hand once');
} finally {await close();}
