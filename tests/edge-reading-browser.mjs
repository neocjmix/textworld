// Script the obvious gesture when the sentence itself enters the glass.
// There is no OCR, score or hidden feedback to the hand. Inspect after it
// stops. This tests whether one swipe works, not whether a person tries it.
import assert from 'node:assert/strict';
import { app, context, arrive, go, close, errors } from './meeting-fixture.mjs';
import { mkdir } from 'node:fs/promises';
const x=3512,y=397;
const shots=process.env.SHOTS;
const tests=[
  // starting cell relative to the question, then a single finger motion
  ['right',-13,-3,-155,0],['left',27,-3,160,0],
  ['top',5,14,0,137],['bottom',5,-18,0,-142],
  ['corner',-13,-18,-151,-136],
];
try {
  if(shots) await mkdir(shots,{recursive:true});
  const w=app.world;
  w.setAuthorPalette('r',2);
  w.applyWrite({x,y,id:'r:input:0',author:'r',text:'하늘은 무슨 색이야?',epoch:w.epoch});
  const p=await arrive(await context('연두',4),x-43,y);
  const dev=await p.context().newCDPSession(p);
  const snapshot=async name=>{
    if(shots)await p.screenshot({path:shots+'/55-'+name+'.png',scale:process.env.ORIGINALS?'device':'css'});
    const s=await p.evaluate(()=>{
      const t=window.textworld.inspect();
      return {marks:t.discovery.traces,ring:!!document.querySelector('.reply-dot:not([hidden])')};
    });
    return s;
  };
  await p.waitForFunction(()=>window.textworld.inspect().discovery.traces.some(m=>m.edge),null,{timeout:4800});
  await snapshot('away');
  const records=[];
  for (const [side,dx,dy,ax,ay] of tests) {
    await go(p,x+dx,y+dy);
    await p.waitForTimeout(1260);
    const before=await snapshot(side);
    const at=i=>[{x:186+ax*(i/10-.5),y:436+ay*(i/10-.5),id:1}];
    await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:at(0)});
    for(let i=1;i<=10;i++) {
      await p.waitForTimeout(16);
      await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:at(i)});
    }
    await p.waitForTimeout(120);
    await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await p.waitForTimeout(1180);
    const after=await snapshot(side+'-open');
    const row=[side,before.marks.some(m=>m.edge),before.ring,after.marks.some(m=>m.edge),after.ring];
    records.push(row);console.log(row);
    assert.equal(before.marks.length,0,'the letters are enough on the '+side);
    assert.ok(after.marks.some(m=>!m.edge && !m.paired),'the question is readable on the '+side);
  }
  assert.deepEqual(errors,[]);
  assert.ok(records.every(([,edge,ring,edge2,ring2])=>!edge && !ring && !edge2 && ring2));
} finally {await close(); }
