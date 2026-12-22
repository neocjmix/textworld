// Return to a question at an offset. The recipient has not seen the
// last word until the rest of the reply comes in from the right.
import assert from 'node:assert/strict';
import {context,arrive,go,write,trace,errors,close,app} from './meeting-fixture.mjs';
import {REPLIES_KEY} from '../public/reply-memory.js';

const seen=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))?.at(-1)?.[2],REPLIES_KEY);
const picture=async (p,name)=>{
  if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+'/'+name+'.png',scale:'css'});
};
const x=3492,y=399;
try {
  const a=await context('여울',4,320),b=await context('솔',6,320);
  const q=await arrive(a,x,y);
  await write(q,'올 거야?');
  assert.equal(await seen(q),0);
  await q.close();
  const r=await arrive(b,x,y+1);
  await write(r,'아홉 시쯤에 갈게');
  const answer=app.world.seq;
  await trace(r,{paired:true});
  await r.close();
  const p=await arrive(a,x-5,y+3);
  await trace(p,{paired:true});
  await picture(p,'53-half');
  await p.waitForTimeout(3180);
  console.log('partial',await seen(p),await p.evaluate(()=>window.textworld.inspect().discovery.traces));
  assert.equal(await seen(p),0,'the last word is still off screen');
  await go(p,x+6,y+3);
  await trace(p,{paired:true,unseen:true,edge:false});
  await picture(p,'53-whole');
  await trace(p,{paired:true,unseen:false,edge:false});
  assert.equal(await seen(p),answer);
  assert.deepEqual(errors,[]);
  console.log('PASS the short answer is recognised only with its last word in sight');
} finally { await close(); }
