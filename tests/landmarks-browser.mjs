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
  const parts=await tag.evaluate(s=>[...s.closest('.place').querySelectorAll('i, svg, small')].map(el=>el.localName));
  assert.deepEqual(parts,['svg','small'],label);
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
  await see(p,'서울','17-port');
  assert.ok(!(await state(p)).discovery.places.some(q=>q.inside && q.label==='인천'));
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
  const tower=gpsToCell(37.5125,127.1025,world);
  await go(p,tower.x,tower.y);
  await see(p,'경복궁','19-fixed');
  assert.deepEqual((await state(p)).cursor,tower);
  for(const [label,lat,lon,file] of [['광안대교',35.14633,129.12864,'20-bridge'],['첨성대',35.83472,129.219,'21-stars']]) {
    const pt=gpsToCell(lat,lon,world);
    await go(p,pt.x,pt.y); await see(p,label,file);
    assert.deepEqual((await state(p)).cursor,pt);
  }
  for (const [label,lat,lon,art] of [
    ["인천대교",37.413889,126.566667,"cables"],
    ["보통문",39.027222,125.741667,"gate"],
    ["한빛탑",36.376658,127.388047,"hanbit"],
    ["경포대",37.795,128.894389,"pavilion"],
    ["울산바위",38.195743,128.471397,"crags"],
    ["남이섬",37.791667,127.525556,"poplars"],
    ["83타워",35.853389,128.566444,"tower83"],
    ["간절곶",35.3597,129.361611,"cape"],
    ["전동성당",35.81,127.15,"brick"],
    ["무등산",35.134167,126.988889,"columns"],
    ["갓바위",34.791931,126.425714,"rocks"],
    ["오동도",34.74489,127.766111,"wooded"],
  ]) {
    const at=gpsToCell(lat,lon,world);
    await go(p,at.x,at.y);
    await see(p,label,'detail-'+art);
    const svg=p.locator('.place.detail').filter({hasText:label}).locator('svg');
    const box=await svg.boundingBox();
    assert.ok(box && box.width>80 && box.height>70,label);
    assert.deepEqual((await state(p)).cursor,at);
  }
  // Focus on the overview button used to exempt the top controls from fading.
  await p.evaluate(()=>document.activeElement.blur());
  const opacity=()=>p.locator('.top-controls, .action-dock').evaluateAll(
    controls=>controls.map(el=>getComputedStyle(el).opacity));
  for (const [from,to] of [[340,242],[242,340]]) {
    await p.mouse.move(from,320); await p.mouse.down();
    await p.mouse.move(to,320,{steps:8});
    assert.ok(await p.locator('#app[data-panning]').count());
    assert.deepEqual(await opacity(),['1','1']);
    await p.mouse.up();
    await p.waitForFunction(()=>!document.querySelector('#app[data-panning]'));
    assert.deepEqual(await opacity(),['1','1']);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS fixed cities and landmark layers, hit testing, stable position on zoom, steady controls during consecutive pans.');
} finally {await close();}
