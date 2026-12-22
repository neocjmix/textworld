import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { context,arrive,go,write,errors,close } from './meeting-fixture.mjs';
import { PROFILE_COLORS } from '../shared/profile-colors.js';
const shots=process.env.SHOTS;
const waitFor=(p,on)=>p.waitForFunction(on=>{
  const s=window.textworld.inspect();
  return !s.pending && !s.cameraActive && !s.cursorActive &&
    document.querySelector('#cursor').hasAttribute('data-together')===on;
},on,{timeout:4000});
const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16));
async function capture(p,id,own,other) {
  if(shots) await mkdir(shots,{recursive:true});
  const image=await p.screenshot(shots?{path:shots+'/'+id+'.png'}:{});
  const counts=await p.evaluate(async ([data,a,b])=>{
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const rect=document.getElementById('cursor').getBoundingClientRect();
    const ctx=document.createElement('canvas').getContext('2d'), scale=img.width/innerWidth;
    ctx.drawImage(img,-rect.left*scale,-rect.top*scale);
    const w=Math.round(rect.width*scale),h=Math.round(rect.height*scale);
    const bytes=ctx.getImageData(0,0,w,h).data;
    let top=0,bottom=0,crease=0;
    for(let y=2;y<h-4;y++) for(let x=2;x<w-2;x++){
      const at=4*(w*y+x);
      const like=v=>v.every((k,i)=>Math.abs(k-bytes[at+i])<=4);
      if(y<h/2 && like(a)) top++;
      if(y>h/2 && like(b)) bottom++;
      if(y>h*.22 && y<h*.82 && like([255,255,255])) crease++;
    }
    return [top,bottom,crease];
  },[image.toString('base64'),rgb(PROFILE_COLORS[own].cursor),rgb(PROFILE_COLORS[other].cursor)]);
  assert.ok(counts[0]>75 && counts[1]>75 && counts[2]>9,JSON.stringify(counts));
  return counts;
}

try {
  const a=await arrive(await context('여름',7),3505,400);
  const b=await arrive(await context('바다',5),3505,400);
  await Promise.all([a,b].map(p=>waitFor(p,true)));
  console.log('joined',await capture(a,'29-together',7,5),await capture(b,'30-together',5,7));
  await a.locator('#action').click();
  await a.locator('#cursor[data-jumping]').waitFor();
  await a.locator('#cursor[data-jumping]').waitFor({state:'detached'});
  await go(b,3505,401);await waitFor(a,false);
  await write(a,'바람');
  for(const x of [3505,3506]) {
    await go(a,x,400);await go(b,x,400);
    await waitFor(a,false);await waitFor(b,false);
    await a.waitForFunction(x=>window.textworld.inspect().peers.every(q=>q.x===x),x);
    assert.equal(await a.locator('[data-together]').count(),0);
  }
  await b.close();await go(a,3505,402);
  const c=await arrive(await context('구름',7),3505,402);
  await waitFor(a,true);await waitFor(c,true);
  console.log('shared palette',await capture(a,'31-twins',7,7));
  await c.close();await waitFor(a,false);
  assert.deepEqual(errors,[]);
  console.log('PASS same cell, reversed shades, same palette, jumping, real ink, tail, departure');
} finally {await close();}
