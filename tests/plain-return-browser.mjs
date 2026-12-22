// I left a phrase with no question mark. Two separate sessions passed
// through and nobody was there when I came back.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {context,arrive,go,write,trace,snap,errors,close,app} from './meeting-fixture.mjs';
import {REPLIES_KEY} from '../public/reply-memory.js';
const memory=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))||[],REPLIES_KEY);
const x=3492,y=399;
const paint=p=>p.evaluate(()=>{
  const leaf=document.querySelector('.trace-mark.sprig path[fill-opacity]');
  const style=getComputedStyle(leaf);
  return [parseFloat(style.strokeWidth),Number(style.fillOpacity)];
});
try {
  const a=await context('편집',7),b=await context('녹음',5),c=await context('자막',2);
  const page=await arrive(a,x,y);
  await write(page,'렌');
  const start=app.world.seq;
  await write(page,'더');
  await write(page,'링');
  const end=app.world.seq;
  assert.ok(start<end);
  await page.waitForTimeout(3150);
  assert.deepEqual((await memory(page)).map(([n,,seen])=>[n,seen]),[[start,-1]]);
  if (process.env.SHOTS) {
    await mkdir(process.env.SHOTS,{recursive:true});
    await page.screenshot({path:process.env.SHOTS+'/51-alone.png',scale:process.env.ORIGINALS?'device':'css'});
  }
  await page.close();
  const next=await arrive(b,x,y+1);
  await write(next,'아직 87%');
  await trace(next,{lines:2,unseen:false});
  await next.close();
  const last=await arrive(c,x,y+2);
  await write(last,'다 되면 깨워 줘');
  const answer=app.world.seq;
  await trace(last,{flower:true});
  await last.close();
  const back=await arrive(a,x+5,y+4);
  await trace(back,{flower:true});
  await trace(back,{unseen:true,flower:true});
  const fresh=await paint(back);
  const before=await snap(back,'51-render');
  await trace(back,{unseen:false,flower:true});
  const quiet=await paint(back);
  const after=await snap(back,'51-after');
  console.log('ink and fill with reduced motion',fresh,quiet,'coloured pixels',before,after);
  assert.ok(before>after,'the new ink must be visible in the composited image');
  assert.ok(fresh[0]>quiet[0] && fresh[1]>quiet[1],'a new answer must look different even if animation is disabled');
  assert.deepEqual((await memory(back)).map(([n,,seen])=>[n,seen]),[[start,answer]]);
  await back.close();
  const again=await arrive(a,x+6,y+4);
  await trace(again,{unseen:false,flower:true});
  await go(again,x-100,y);
  await write(again,'나무');
  await again.waitForTimeout(3100);
  assert.equal((await memory(again)).length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS first stamp, plain line, two arrivals, one glow, no saved drawing');
} finally {await close();}
