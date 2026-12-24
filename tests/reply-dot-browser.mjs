import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {app,arrive,context,write,trace,errors,close} from './meeting-fixture.mjs';
const {world:w}=app;
const state=p=>p.evaluate(()=>window.textworld.inspect());
const shots=process.env.SHOTS;
const snap=async(p,name)=>{
  if(!shots)return;
  await mkdir(shots,{recursive:true});
  await p.waitForTimeout(410);
  await p.screenshot({path:shots+'/'+name+'.png'});
};
const locate=async p=>{
  const target=p.locator('.reply-dot:not([hidden])');
  await target.waitFor({timeout:4400});
  await p.waitForFunction(()=>{const s=window.textworld.inspect();return !s.cursorActive && !s.cameraActive;});
  const r=await target.boundingBox();
  return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
};
const send=async(p,pt,text)=>{
  await p.touchscreen.tap(pt.x,pt.y);
  await p.locator('#input:focus').waitFor({timeout:1200});
  await p.keyboard.insertText(text);
  await p.waitForFunction(()=>!window.textworld.inspect().pending);
};
const put=(x,y,text)=>w.applyWrite({x,y,text,epoch:w.epoch,author:'origin',id:'origin:input:'+(w.seq+1)});
const leave=p=>p.context().close();
const read=async(name,palette,x,y)=>arrive(await context(name,palette),x,y);
try {
  const cells=put(3491,434,'뭐 먹을까?').cells;
  const first=await read('산',9,3491,435);
  const quiet=async p=>{
    await p.waitForTimeout(1400);
    assert.deepEqual((await state(p)).discovery.traces,[]);
    assert.equal(await p.locator('.reply-dot:not([hidden])').count(),0);
  };
  await quiet(first);
  await snap(first,'40-first-line');
  await write(first,'따뜻한 국수');
  assert.ok(cells.every(c=>w.getCell(c.x,c.y).version===c.version));
  assert.equal(w.getCell(3491,435).text,'따');
  await trace(first,{paired:true});
  await snap(first,'41-warm');
  await leave(first);
  const second=await read('소리',7,3482,428);
  const b=await locate(second);
  await snap(second,'42-second-dot');
  await send(second,b,'두 그릇 주세요');
  assert.equal(w.getCell(3491,436).text,'두');
  await trace(second,{flower:true,lines:3});
  await snap(second,'43-two-bowls');
  await leave(second);
  // A single unpunctuated start. Its following row crosses a torus seam.
  put(w.width-1,w.height-1,'파도');
  const third=await read('새',6,w.width-1,0);
  await quiet(third);
  await write(third,'도시');
  assert.equal(w.getCell(w.width-1,0).text,'도');
  assert.equal(w.getCell(0,0).width,0);
  await trace(third,{thread:true});
  await leave(third);
  put(3631,477,'여보세요');
  // A readable question can have its first blank below the bottom dock.
  // The ring yields along the row but the answer still uses that first blank.
  const other=(x,y,text)=>w.applyWrite({x,y,text,epoch:w.epoch,author:'guest',id:'guest:input:'+(w.seq+1)});
  const original=other(3631,478,'누구 있어요?').cells;
  const small=await context('해안',5,360);
  const pocket=await arrive(small,3646,465);
  await pocket.setViewportSize({width:360,height:720});
  const e=await locate(pocket);
  await snap(pocket,'44-dock');
  const button=await pocket.locator('#action').boundingBox();
  assert.ok(e.x-22>=button.x+button.width-1 && Math.abs(e.y-button.y-button.height/2)<32);
  await send(pocket,e,'저 여기 있어요');
  assert.equal(w.getCell(3631,479).text,'저');
  assert.ok(original.every(c=>w.getCell(c.x,c.y).version===c.version));
  await leave(pocket);
  // Check a new edit that arrives *between* pointerdown and release.
  other(656,86,'안녕');
  put(656,87,'또 만날까?');
  const last=await read('돌',2,650,80);
  const d=await locate(last),start=(await state(last)).cursor;
  await last.mouse.move(d.x,d.y);
  await last.mouse.down();
  put(659,88,'다른 손');
  await last.locator('.reply-dot').waitFor({state:'hidden',timeout:4000});
  await last.mouse.up();
  assert.deepEqual((await state(last)).cursor,start);
  assert.equal(await last.locator('#input:focus').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS plain paper, question, answer, second answer, two seams and arrival during tap');
} finally {await close();}
