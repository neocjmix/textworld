// Three people looking from the same side of an unwritten word. Hold
// the outbound gestures until all fingers and keyboards have acted.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {wrap} from '../shared/world.js';
import {app,arrive,context,errors,close,trace} from './meeting-fixture.mjs';
const {world}=app,shots=process.env.SHOTS;
const words=['리가 들려','도 창문을 열었어','다리던 비야'];
async function reader(x,y,i) {
  const ctx=await context(['보리','밀','수수'][i],5,[390,360,320][i]);
  const queue=[];
  let hold=false;
  await ctx.routeWebSocket('**/ws',ws=>{
    const server=ws.connectToServer();
    server.onMessage(data=>ws.send(data));
    ws.onMessage(data=>{
      if(hold && JSON.parse(String(data)).type==='input')queue.push(()=>server.send(data));
      else server.send(data);
    });
  });
  const p=await arrive(ctx,wrap(x,world.width),wrap(y,world.height));
  return {p,ctx,async touch(x,y,n){
    const dot=p.locator('.reply-dot:not([hidden])');
    await dot.waitFor({timeout:3300});
    await p.waitForFunction(()=>!textworld.inspect().cameraActive);
    if(shots)await p.screenshot({path:shots+'/48-'+n+'-'+i+'.png',scale:'css'});
    const b=await dot.boundingBox();
    hold=true;
    await p.touchscreen.tap(Math.round(b.x+b.width/2),Math.round(b.y+b.height/2));
    await p.locator('#input:focus').waitFor({timeout:1500});
    const at=await p.evaluate(()=>textworld.inspect().cursor);
    assert.equal(at.x,wrap(x+2,world.width));
    const row=wrap(at.y-y,world.height);
    assert.ok(row<3);
    await p.keyboard.insertText(words[row]);
    for(let j=0;j<120 && queue.length<2;j++)await p.waitForTimeout(10);
    assert.equal(queue.length,2);
    return row;
  },send(){hold=false;for(const deliver of queue)deliver();}};
}
async function together(x,y,places,n) {
  const c=world.applyWrite({x,y,text:'소\n나\n기',author:'harbour',id:'harbour:input:'+n,epoch:world.epoch}).cells;
  const hands=await Promise.all(places.map(([dx,dy],i)=>reader(x+dx,y+dy,i)));
  await Promise.all(hands.map(async h=>{
    await trace(h.p,{verse:'000'});
    await h.p.waitForFunction(n=>textworld.inspect().peers.length>=n,places.length);
  }));
  await hands[0].p.waitForTimeout(300);
  const turns=await Promise.all(hands.map(h=>h.touch(x,y,n)));
  for (const h of [...hands].reverse())h.send();
  await Promise.all(hands.map(h=>h.p.waitForFunction(()=>!textworld.inspect().pending)));
  await hands[0].p.waitForTimeout(1140);
  const verse=await hands[0].p.evaluate(()=>textworld.inspect().discovery.traces.find(t=>t.verse));
  const lines=[0,1,2].map(d=>Array.from({length:26},(_,i)=>world.getCell(x+i,y+d)?.text||'').join(''));
  console.log(n,turns,lines,verse?.kite);
  if(shots)await hands[0].p.screenshot({path:shots+'/48-'+n+'-all.png',scale:'css'});
  assert.ok(c.every(a=>world.getCell(a.x,a.y).version===a.version));
  for (const h of hands)await h.ctx.close();
  for (const row of turns)assert.equal(lines[row],'소나기'[row]+words[row]);
  return new Set(turns).size===places.length && !!verse && verse.kite===(places.length===3);
}
try {
  if(shots)await mkdir(shots,{recursive:true});
  world.setAuthorPalette('harbour',4);
  const passed=[];
  passed.push(await together(3505,399,[[8,-5],[-4,-6],[0,-8]],1));
  passed.push(await together(110,72,[[-4,7],[8,7]],2));
  passed.push(await together(world.width-1,world.height-1,[[7,5],[10,7],[2,7]],3));
  passed.push(await together(2300,801,[[8,-6],[8,-6],[8,-6]],4));
  assert.deepEqual(errors,[]);
  assert.deepEqual(passed,[true,true,true,true]);
  console.log('PASS simultaneous verse openings, same palette, exact overlap, reversed sends, two seams');
} finally {await close();}
