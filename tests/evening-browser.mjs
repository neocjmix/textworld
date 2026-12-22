// Three separate keyboards stay open. Nobody scrolls or types a keyword.
// Replay the available glass, never an OS keyboard or a real conversation.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {context,arrive,errors,app,close} from './meeting-fixture.mjs';
const {SHOTS}=process.env;
const height=Number(process.env.GLASS||398),width=Number(process.env.PANE||390),x=3505,y=409;
const lines=['그쪽도 들려','뭐가 들려','기차 소리','여긴 빗소리','창문 열어봐','열었어','좀 멀리','아 들린다',
  '나도 탈래','어디 갈까','종점까지','자리 남아','창가 하나','난 서 갈게','같이 앉자','지금 몇 시야','곧 출발해','기다려'];
if(process.env.LONG)lines.splice(0,5,'그쪽도 들리나요','뭐가 들리는데요','멀리 기차 소리요','여기는 비가 와요','창문 좀 열어봐요');
const turns=[0,1,0,1,0,1,0,1,2,0,1,2,1,0,1,2,0,2];
const keyboard=(p,h)=>p.evaluate(height=>{
  Object.defineProperty(visualViewport,'height',{value:height,configurable:true});
  visualViewport.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
},h);
const snap=async(p,name)=>{
  if(!SHOTS)return;
  await mkdir(SHOTS,{recursive:true});
  await p.screenshot({path:SHOTS+'/evening-'+name+'.png',scale:process.env.ORIGINALS?'device':'css',
    clip:{x:0,y:0,width,height}});
};
try {
  const people=[await arrive(await context('다래',7,width),x,y),await arrive(await context('차장',5,width),x+9,y+5)];
  for(const [i,text] of lines.entries()){
    if(i===8)people.push(await arrive(await context('미루',2,width),x+5,y+i-1));
    const p=people[turns[i]];
    if(i) {
      const dot=p.locator('.reply-dot:not([hidden])');
      try {await dot.waitFor({timeout:4800});}
      catch(e) {await snap(p,'miss-'+i);throw e;}
      await p.waitForTimeout(160);
      if([2,9,13,17].includes(i))await snap(p,i);
      const r=await dot.boundingBox();
      const glass=await p.evaluate(()=>visualViewport.height);
      assert.ok(r && r.y>=0 && r.y+r.height<=glass,'visible dot on turn '+i);
      await p.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
    } else await p.locator('#input').focus();
    await p.locator('#input:focus').waitFor({timeout:1000});
    if(i<2||i===8)await keyboard(p,height);
    await p.waitForTimeout(300);
    const {cursor:c,keyboardVisible}=await p.evaluate(()=>{
      const {cursor,keyboardVisible}=window.textworld.inspect();
      return {cursor,keyboardVisible};
    });
    if(height<844)assert.ok(keyboardVisible);
    assert.deepEqual([c.x,c.y],[x,y+i],'turn '+i);
    await p.keyboard.insertText(text);
    await p.waitForFunction(()=>!window.textworld.inspect().pending);
    assert.equal(app.world.getCell(x,y+i)?.text,text[0]);
  }
  for(const [i,text] of lines.entries()) {
    let ink='';
    for(let j=0;j<22;j++)ink+=app.world.getCell(x+j,y+i)?.text||'';
    assert.equal(ink,text);
  }
  const last=people[turns.at(-1)];
  await last.waitForTimeout(1000);
  await snap(last,'end');
  await keyboard(last,844);
  await last.waitForFunction(()=>!window.textworld.inspect().keyboardVisible);
  assert.deepEqual(errors,[]);
  console.log('PASS three open keyboards, region seam, 18 intact lines, available glass',width,height);
} finally {await close();}
