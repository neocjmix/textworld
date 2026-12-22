// Both travellers stay in the same view. Neither needs to know a keyword,
// move the other's cursor, type a question mark or leave the browser.
import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {context,arrive,write,go,trace,errors,app,close} from './meeting-fixture.mjs';
const save=async(p,name)=>{
  if(process.env.SHOTS) {
    await mkdir(process.env.SHOTS,{recursive:true});
    await p.screenshot({path:process.env.SHOTS+'/'+name+'.png',scale:process.env.ORIGINALS?'device':'css'});
  }
};
const dot=p=>p.locator('.reply-dot:not([hidden])');
const respond=async (p,name,s)=>{
  await dot(p).waitFor({timeout:4800});
  await p.waitForFunction(()=>!window.textworld.inspect().cameraActive);
  await save(p,name);
  const r=await dot(p).boundingBox();
  await p.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
  await p.locator('#input:focus').waitFor({timeout:1200});
  await p.keyboard.insertText(s);
  await p.waitForFunction(()=>!window.textworld.inspect().pending);
};
const line=(x,y)=>{
  let answer='';
  for(let i=0;i<16;i++)answer+=app.world.getCell(x+i,y)?.text||'';
  return answer;
};
try {
  const x=3505,y=399;
  const first=await arrive(await context('오후',7),x,y);
  const other=await arrive(await context('구름',5),x+9,y+5);
  await write(first,'안');
  await other.waitForTimeout(1500);
  assert.equal(await dot(other).count(),0);
  await write(first,'녕');
  await other.waitForTimeout(450);
  assert.equal(await dot(other).count(),0,'a pause short enough for another syllable is not an invitation');
  await other.waitForTimeout(1690);
  await save(other,'46-say-hi');
  console.log('visible response after a pause',await dot(other).count());
  assert.equal(await dot(first).count(),0);
  await respond(other,'47-hello','안녕, 여긴');
  await trace(first,{lines:2});
  await respond(first,'48-and-you','비가 와');
  await trace(other,{lines:3,flower:false});
  const third=await arrive(await context('수영',2),x-3,y+7);
  await respond(third,'49-third','같이 걸을래');
  await trace(first,{lines:4,flower:true});
  await save(first,'50-walk');
  assert.deepEqual([0,1,2,3].map(i=>line(x,y+i)),['안녕','안녕, 여긴','비가 와','같이 걸을래']);
  // An unrelated lone drawing still has no cue under it.
  await Promise.all([go(first,41,122),go(other,50,127)]);
  await write(first,'나무 꽃');
  await other.waitForTimeout(2250);
  assert.equal(await dot(other).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS live unpunctuated conversation, a pause, no self dot, two hands, third arrival, quiet drawings');
} finally {await close();}
