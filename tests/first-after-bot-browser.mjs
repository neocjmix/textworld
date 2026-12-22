// An ordinary traveller types once below an idle invitation. Nobody
// else is there. Can a second human find that person's line and respond?
import { strict as assert } from 'node:assert';
import { REPLIES_KEY } from '../public/reply-memory.js';
import { app, context, arrive, write, go, trace, close, errors } from './meeting-fixture.mjs';
const x=3508,y=399;
const seen=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key))||[],REPLIES_KEY);
const photo=async (page,id)=>{
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/54-'+id+'.png',scale:process.env.ORIGINALS?'device':'css'});
};
const dot=p=>p.locator('.reply-dot:not([hidden])');
const inspect=p=>p.evaluate(()=>window.textworld.inspect().discovery.traces);
const record=[];
try {
  const {world}=app;
  world.weathering.automaticAuthors.add('automatic');
  world.applyWrite({author:'automatic',id:'automatic:invitation:dawn',text:'봇·오늘의 행운은…',x:x-3,y:y-1,epoch:world.epoch});
  const a=await context('노을',5,390),b=await context('바다',2,320);
  const first=await arrive(a,x,y);
  await trace(first,{resident:true,paired:false});
  await photo(first,'before');
  await write(first,'막차에 딱 한 자리');
  const start=world.seq;
  await trace(first,{resident:true,paired:true});
  await first.waitForTimeout(2600);
  await photo(first,'first');
  const stored=(await seen(first)).some(([n])=>n===start);
  await first.close();
  const second=await arrive(b,x+92,y+4);
  await second.waitForTimeout(1720);
  const edge=(await inspect(second)).some(m=>m.edge);
  await photo(second,'far');
  // Revisit at the known location even on a miss, to separate the tests.
  await go(second,x+5,y+5);
  await second.waitForTimeout(1460);
  await photo(second,'close');
  const open=!!await dot(second).count();
  if (open) {
    const q=await dot(second).boundingBox();
    await second.touchscreen.tap(q.x+q.width/2,q.y+q.height/2);
    await second.waitForTimeout(250);
    await second.keyboard.insertText('옆에 앉아도 돼?');
    await second.waitForFunction(()=>!window.textworld.inspect().pending);
  } else {
    await go(second,x,y+1);
    await write(second,'옆에 앉아도 돼?');
  }
  const answer=world.seq;
  await second.waitForTimeout(1400);
  await photo(second,'second');
  // A focused keyboard may be covering the margin. Measure the actual
  // marks after the writing hand leaves and the margin is open.
  await second.close();
  const again=await arrive(a,x+6,y+4);
  await again.waitForTimeout(1480);
  const paired=(await inspect(again)).some(t=>t.lines===2 && !t.flower);
  const fresh=(await inspect(again)).some(t=>t.lines===2 && t.unseen);
  await photo(again,'again');
  record.push({stored,edge,open,paired,fresh});
  console.log(record);
  assert.deepEqual(record,[{stored:true,edge:true,open:true,paired:true,fresh:true}]);
  await trace(again,{lines:2,unseen:false});
  assert.ok((await seen(again)).some(([n,,to])=>n===start && to===answer));
  assert.deepEqual(errors,[]);
  console.log('PASS a lone answer under a bot reaches another hand, and only the human answer lights up');
} finally {await close();}
