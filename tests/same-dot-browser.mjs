// Two or three independent mobile pages see the same empty dot. Withhold
// their inputs until each has typed, then deliver in a controlled order
// on real WebSockets. No participant can see the others' move early.
import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {app,arrive,context,errors,close,go} from './meeting-fixture.mjs';
import {wrap,writePlan} from '../shared/world.js';
import {createServerDecoder} from './server-message.js';
const {world}=app,shots=process.env.SHOTS;
const profiles=[['바다',7,'바닷가'],['노을',5,'나무 아래'],['발걸음',2,'골목길']];
const state=p=>p.evaluate(()=>window.textworld.inspect());
async function visitor(x,y,i) {
  const [name,palette,words]=profiles[i];
  const ctx=await context(name,palette);
  const queue=[],receipts=[];
  let holding=false;
  await ctx.routeWebSocket('**/ws',ws=>{
    const server=ws.connectToServer(),decode=createServerDecoder();
    server.onMessage(data=>{
      for(const m of decode(data)) {
        if(m.type==='error')errors.push(m);
        if(m.type==='ack')receipts.push(m);
      }
      ws.send(data);
    });
    ws.onMessage(data=>{
      const m=JSON.parse(String(data));
      if(holding && m.type==='input')queue.push({kind:m.action.kind,send:()=>server.send(data)});
      else server.send(data);
    });
  });
  const p=await arrive(ctx,wrap(x+[8,-2,11][i],world.width),wrap(y+[7,5,-4][i],world.height));
  return {ctx,p,words,queue,receipts,async tap(){
    const dot=p.locator('.reply-dot:not([hidden])');
    await dot.waitFor({timeout:3800});
    await p.waitForFunction(()=>!window.textworld.inspect().cameraActive);
    const b=await dot.boundingBox();
    holding=true;
    await p.touchscreen.tap(Math.round(b.x+b.width/2),Math.round(b.y+b.height/2));
    await p.locator('#input:focus').waitFor({timeout:1200});
    await p.keyboard.insertText(words);
    for(let j=0;j<100 && queue.length<2;j++)await p.waitForTimeout(10);
    assert.equal(queue[0]?.kind,'move');
    assert.equal(queue[1]?.kind,'native');
  },async deliver(){
    const n=receipts.length;
    queue.shift().send();
    for(let j=0;j<100 && receipts.length===n;j++)await p.waitForTimeout(10);
    assert.equal(receipts.length,n+1);
  },release(){holding=false;}};
}
async function together(x,y,count,order) {
  const lead='어디서 만날까?';
  const original=world.applyWrite({author:'winter',id:'winter:input:'+world.seq,x,y,text:lead,epoch:world.epoch}).cells;
  const hands=await Promise.all(profiles.slice(0,count).map((_,i)=>visitor(x,y,i)));
  await Promise.all(hands.map(h=>h.tap()));
  if(order==='ink'){
    for(const h of hands){await h.deliver();await h.deliver();}
  } else {
    for(const h of hands)await h.deliver();
    for(const h of order==='reverse'?[...hands].reverse():hands)await h.deliver();
  }
  for(const h of hands)h.release();
  for(const h of hands)await h.p.waitForFunction(()=>!window.textworld.inspect().pending);
  await hands[0].p.waitForTimeout(1160);
  const textAt=row=>{
    let text='';
    for(let i=0;i<16;i++)text+=world.getCell(x+i,y+row)?.text||'';
    return text;
  };
  const lines=hands.map((_,i)=>textAt(i+1));
  const flower=(await state(hands[0].p)).discovery.traces.some(t=>t.flower);
  console.log(order,lines,flower?'bloom':'no bloom',hands.map(h=>h.receipts.filter(r=>r.placement).length));
  if(shots){
    await mkdir(shots,{recursive:true});
    await hands[0].p.screenshot({path:shots+'/45-'+order+'.png',scale:process.env.ORIGINALS?'device':'css'});
  }
  assert.ok(original.every(c=>world.getCell(c.x,c.y).version===c.version));
  assert.deepEqual(lines,hands.map(h=>h.words));
  assert.equal(flower,true,'simultaneous answers still bloom in reverse commit order');
  for(const [i,h] of hands.entries()) {
    const s=await state(h.p);
    const end=writePlan(h.words,x,wrap(y+i+1,world.height),world).cursor;
    assert.deepEqual(s.cursor,end);
    assert.equal(s.lineStartX,x);
    assert.equal(h.receipts.filter(r=>r.placement).length,i?1:0);
    assert.equal(h.queue.length,0);
  }
  // Exact navigation and ordinary typing still overwrite an occupied cell.
  await go(hands[1].p,x,wrap(y+1,world.height));
  await hands[1].p.locator('#input').focus();
  await hands[1].p.keyboard.insertText('집');
  await hands[1].p.waitForFunction(()=>!window.textworld.inspect().pending);
  assert.equal(world.getCell(x,y+1).text,'집');
  for(const h of hands)await h.ctx.close();
}
try {
  await together(3505,399,2,'forward');
  await together(111,83,2,'ink');
  await together(world.width-1,world.height-1,3,'reverse');
  assert.deepEqual(errors,[]);
  console.log('PASS coincident taps on one dot, edits before receipt, two seams and explicit overwrite');
} finally {await close();}
