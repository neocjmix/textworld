import {strict as assert} from 'node:assert';
import {app,context,arrive,write,go,snap,errors,close} from './meeting-fixture.mjs';

const count=(p,n)=>p.waitForFunction(n=>document.querySelectorAll('svg.thread').length===n,n,{timeout:6000});
const users=await Promise.all([context('소리',6),context('파랑',7),context('아침',2)]);
const w=app.world;
try {
  const a=await arrive(users[0],3492);
  await write(a,'파도');
  const b=await arrive(users[1],3492,400);
  await write(b,'도시');
  await count(a,1);
  await a.waitForTimeout(550);
  await snap(a,'24-wave');
  const c=await arrive(users[2],3492,401);
  await write(c,'시계');
  if(process.env.INSPECT) {
    await c.waitForTimeout(1400);
    for(const [i,p] of [a,b,c].entries()) {
      console.log(i,await p.evaluate(()=>({markup:[...document.querySelectorAll('.thread')].map(el=>el.style.transform),marks:window.textworld.inspect().discovery.traces})));
      await p.screenshot({path:process.env.SHOTS+'/chain-user'+i+'.png',scale:'css'});
    }
  }
  await Promise.all([a,b,c].map(p=>count(p,2)));
  await c.waitForTimeout(550);
  await snap(c,'25-clock');
  await go(a,3492,400);
  await write(a,'편지');
  await Promise.all([a,b,c].map(p=>count(p,0)));
  await a.close();await b.close();await c.close();
  w.weathering.automaticAuthors.add('fixture');
  w.applyWrite({author:'fixture',id:'fixture:invitation:1',x:3544,y:399,text:'봇·서울→울산→산…',epoch:w.epoch});
  const d=await arrive(users[0],3547,400);
  await write(d,'산책');
  await count(d,1);
  const e=await arrive(users[1],3547,401);
  await write(e,'책방');
  await count(e,2);
  await e.waitForTimeout(550);
  await snap(e,'26-walk');
  await d.close();await e.close();
  const f=await arrive(users[2],3551,402);
  await count(f,2);
  assert.ok(!(await f.evaluate(()=>window.textworld.inspect().discovery.traces.some(m=>m.flower))));
  assert.deepEqual(errors,[]);
  console.log('PASS three voices, two syllable joins, overwrite, a resident start, two real hands, later reader');
} finally {await close();}
