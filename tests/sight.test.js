import test from 'node:test';
import assert from 'node:assert/strict';
import {trail,decide} from '../experiments/sight/reader.mjs';

const view={w:390,h:844,pitch:26,lines:[],marks:[]};
const spot=(x,y,w=2,h=2,n=4)=>({x,y,w,h,n});
const line=(text,y,x=101)=>({text,x:x/view.w,y:y/view.h,w:.3,h:16/view.h});
test('the picture reader follows dots in the margin, including around a control',()=>{
  const cut=[spot(7.5,409,3,6,6),spot(13,409),spot(18,409)];
  const arrow=[spot(69,59,5,5,9),spot(71,64),spot(73,69),spot(75,74)];
  const sliced=trail({...view,marks:cut});
  assert.equal(sliced.n,2);
  assert.equal(sliced.angle,Math.PI);
  assert.equal(trail({...view,marks:arrow}).n,3);
  assert.equal(trail({...view,marks:[...cut.slice(0,2),...arrow.slice(0,2)]}),undefined);
  assert.equal(trail({...view,marks:cut.map(m=>({...m,x:m.x+190}))}),undefined);
});
test('the response is chosen only from the most recent readable row on the glass',()=>{
  const read=(...lines)=>decide({...view,lines});
  assert.equal(read(line('파도',110)).text,'도시');
  const next=read(line('도시',136),line('파도',110));
  assert.deepEqual([next.text,next.x,next.y],['시계',105,170]);
  assert.equal(read(line('모르는 글',136),line('파도',110)).action,'occupied');
  assert.equal(read(line('다음 역은…',136,4)).reason,'margin');
  assert.equal(read(line('모르는 글',136)).action,'lost');
  assert.equal(decide({...view,pitch:null,lines:[line('파도',110)]}).action,'lost');
});

test('the close reader uses an isolated row only above a matching hollow dot',()=>{
  const v={...view,lines:[line('하늘은 무슨 색이야?',110)],letters:[line('노을빛',136)],rings:[spot(109,170)]};
  const action=decide(v);
  assert.deepEqual([action.aim,action.x,action.y,action.text],['ring',109,170,'곧 별이 뜨겠다']);
  assert.equal(decide({...v,rings:[spot(209,170)]}).aim,undefined);
  assert.equal(decide({...v,lines:[],letters:[]}).action,'lost');
  assert.equal(decide({...v,marks:[spot(323,124,5,8,20),spot(318,124),spot(313,124)],lines:[],letters:[]}).action,'sweep');
});
