import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import { context,arrive,go,errors,close } from './meeting-fixture.mjs';
import {gpsToCell} from '../shared/world.js';

const world={width:4096,height:2048};
const shots=process.env.SHOTS;
const state=p=>p.evaluate(()=>window.textworld.inspect());
async function see(p,label,image) {
  await p.waitForFunction(label=>window.textworld.inspect().discovery.places.some(q=>q.inside && q.mode==='drawing' && q.label===label),label,{timeout:4000});
  const tag=p.locator('.place:not(.rim) small').filter({hasText:label}).first();
  await tag.waitFor({state:'visible'});
  const hit=await tag.evaluate(s=>{
    const b=s.getBoundingClientRect();
    return [b.width,document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.id];
  });
  assert.equal(hit[1],'field');
  assert.ok(hit[0]>10);
  if (shots) {
    await mkdir(shots,{recursive:true});
    await p.screenshot({path:shots+'/'+image+'.png',scale:process.env.ORIGINALS?'device':'css'});
  }
}

try {
  const person=await context('지나가다',6);
  const seoul=gpsToCell(37.5665,126.978,world);
  const p=await arrive(person,seoul.x,seoul.y);
  await see(p,'서울','17-seoul');
  const port=gpsToCell(37.4781,126.6403,world);
  await go(p,port.x,port.y);
  await see(p,'인천','17-port');
  if(await p.locator('#overview-toggle').isVisible()) {
    await p.click('#overview-toggle');
    await p.waitForFunction(()=>window.textworld.inspect().overview.locality==='인천',null,{timeout:5000});
    await p.click('#overview-toggle');
    await p.waitForFunction(()=>window.textworld.inspect().overview.progress===0);
    assert.deepEqual((await state(p)).cursor,port);
  }
  await go(p,seoul.x,seoul.y);
  await see(p,'서울','17-return');
  if (process.env.ENGINE!=='webkit') {
    const dev=await person.newCDPSession(p);
    const touch=(type,n)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:n?
      [{x:195-n,y:376,id:1},{x:195+n,y:376,id:2}]:[]});
    await touch('touchStart',60);
    for(let i=1;i<=6;i++) await touch('touchMove',60+10*i);
    await touch('touchEnd');
  } else {
    for(let i=0;i<8;i++) await p.locator('#field').dispatchEvent('wheel',{deltaY:-10,ctrlKey:true});
  }
  await see(p,'경복궁','18-detail');
  assert.deepEqual((await state(p)).cursor,seoul);
  for(const [label,lat,lon,file] of [['롯데월드타워',37.5125,127.1025,'19-tower'],['광안대교',35.14633,129.12864,'20-bridge'],['첨성대',35.83472,129.219,'21-stars']]) {
    const pt=gpsToCell(lat,lon,world);
    await go(p,pt.x,pt.y); await see(p,label,file);
    assert.deepEqual((await state(p)).cursor,pt);
  }
  await p.mouse.move(340,320); await p.mouse.down();
  await p.mouse.move(242,320,{steps:8});
  assert.ok(await p.locator('#app[data-panning]').count());
  await p.mouse.up();
  await p.waitForFunction(()=>!document.querySelector('#app[data-panning]'));
  assert.equal(await p.locator('.top-controls').evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.deepEqual(errors,[]);
  console.log('PASS city and four landmarks, hit testing, stable position on zoom, HUD return.');
} finally {await close();}
