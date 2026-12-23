import assert from 'node:assert/strict';
import {app, context, arrive, go, write, close, errors} from './meeting-fixture.mjs';
import {mkdir} from 'node:fs/promises';

const shots=process.env.SHOTS;
const see=(page,text,x=1200)=>page.waitForFunction(({text,x})=>{
  const s=textworld.inspect();
  return !s.pending && s.cells.some(c=>c.x===x&&c.y===399&&c.text===text);
},{text,x},{timeout:5500});
try {
  const a=await context('먼저',2), b=await context('다음',5);
  const p=await arrive(a,1200), q=await arrive(b,1200);
  async function snap(name) {
    if(!shots) return;
    await mkdir(shots,{recursive:true});await q.waitForTimeout(450);
    await q.screenshot({path:shots+'/'+name+'.png',scale:'css'});
  }
  await write(p,'오래'); await see(q,'오');
  const before=app.world.getCell(1200,399);
  await snap('1-before');
  await q.touchscreen.tap(180,345);
  await q.keyboard.insertText('잠깐'); await see(p,'잠'); await snap('2-over');
  await q.keyboard.press('Backspace'); await see(p,'래',1202);await see(q,'래',1202);
  await snap('3-one');
  await q.keyboard.press('Backspace'); await see(p,'오'); await see(q,'오');
  assert.deepEqual(app.world.getCell(1200,399),before);
  await snap('4-back');
  await write(q,'꽃'); await see(p,'꽃');
  await go(p,1200,399); await write(p,'달'); await see(q,'달');
  const version=app.world.getCell(1200,399).version;
  await q.keyboard.press('Backspace');
  await q.waitForFunction(()=>{const s=textworld.inspect();return !s.pending&&s.cursor.x===1200},null,{timeout:5000});
  await see(q,'달'); await see(p,'달'); assert.equal(app.world.getCell(1200,399).version,version);
  assert.deepEqual(errors,[]);
  console.log('PASS both screens, native Backspace in reverse, conflicting writer protected');
} finally {await close()}
