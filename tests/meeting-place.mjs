import {strict as assert} from 'node:assert';
import {context,app,arrive,write,errors,close} from './meeting-fixture.mjs';
import {district} from '../server/regional-density.js';
import {reshapeRegion} from '../server/regional-resize.js';
import {gpsToCell} from '../shared/world.js';

const w=app.world;
const arriveDenied=async()=>{
  const phone=await context('우연히',4);
  await phone.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition(_,reject){setTimeout(()=>{reject({code:1});window.denied=true;},100);}
  }}));
  const p=await arrive(phone,null);
  await p.waitForFunction(()=>window.denied && !window.textworld.inspect().pending);
  return p;
};
const state=p=>p.evaluate(()=>window.textworld.inspect());
try {
  const p=await arriveDenied();
  const start=(await state(p)).cursor;
  assert.deepEqual(start,gpsToCell(0,0,w));
  await write(p,'여기서?');
  await p.context().close();
  await new Promise(resolve=>setTimeout(resolve,250));
  const key=district(start);
  for(let i=0;i<12;i++){
    const res=await reshapeRegion(w,()=>[],app.regional,{key,delta:8});
    assert.ok(res.changed);
  }
  const q=await arriveDenied();
  const view=await state(q), at=view.cursor;
  const anchor=gpsToCell(0,0,w),letter=[...w.cells.values()].find(c=>c.text==='여');
  const distance=a=>Math.round(Math.hypot(a.x-letter.x,a.y-letter.y)*10)/10;
  console.log({start,mid:{x:w.width/2,y:w.height/2},at,anchor,shift:distance(at),oldShift:distance({x:w.width/2,y:w.height/2})});
  assert.equal(anchor.x,at.x);
  assert.ok(Math.abs(anchor.y-at.y)<=4);
  assert.ok(distance(at)<=8);
  assert.ok(view.localCells.some(c=>c.text==='여'));
  await q.locator('#gps').click();
  await q.waitForFunction(()=>document.querySelector('#notice').textContent.includes('얻지 못했습니다'));
  assert.deepEqual((await state(q)).cursor,at);
  assert.deepEqual(errors,[]);
  console.log('PASS permission denied, same meeting place after twelve regional expansions, no movement on a denied retry.');
} finally {await close();}
