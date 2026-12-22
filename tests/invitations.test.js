import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { Invitations, fragments, givesRoom } from '../server/invitations.js';
import { browserInk, readTrace, terminal } from '../server/traces.js';
import { ParticipantPolicy } from '../server/participant-policy.js';
import { attachWeathering } from '../server/weathering/runtime.js';
import { writePlan } from '../shared/world.js';

const area={x0:3464,x1:3538,y0:383,y1:467};
const reader=(x=3492,y=399)=>({peer:{x,y},settledAt:0});
function fixture(t) {
  let now=100000;
  const w=new World({width:4096,height:2048,now:()=>now});
  t.after(()=>w.close());
  attachWeathering(w);
  w.reserveAuthor('gm',4);
  w.weathering.automaticAuthors.add('gm');
  const gm={peer:{x:3500,y:450,id:'gm'},writing:{reset(){}}};
  gm.policy=new ParticipantPolicy({world:w,peer:gm.peer,now:()=>now,isVisible:()=>true});
  const invitations=new Invitations(w,()=>0);
  const put=(text,x=3492,y=399)=>w.applyWrite({author:'a',id:'a:input:'+(w.seq+1),x,y,text,epoch:w.epoch});
  return {w,gm,invitations,put,set:v=>{now=v;}};
}

test('all fragments fit a small phone and accept the first real word on the row below', t=>{
  const {w,gm,invitations,set,put}=fixture(t);
  for (const s of fragments) {
    assert.ok(s.startsWith('봇·'));
    assert.ok(writePlan(s,0,0,w).cursor.x<=21);
  }
  const a=reader();
  const offer=invitations.choose([a],area);
  assert.ok(offer);
  assert.equal(offer.spot.y,a.peer.y-1);
  let emitted;
  assert.ok(invitations.leave(gm,offer,result=>{emitted=result;},()=>{}));
  const end=emitted.cells.find(terminal);
  assert.ok(!browserInk(end));
  assert.equal(w.weathering.policy.at(end.x,end.y).source,'automatic');
  assert.equal(readTrace(w,end).reply,null);
  assert.equal(w.getCell(a.peer.x,a.peer.y),undefined);
  put('거울역');
  const trace=readTrace(w,end);
  assert.ok(trace.resident);
  assert.equal(trace.reply.text,'거');
  assert.equal(new Invitations(w).choose([reader(3510,455)],area),undefined);
  set(200000);
  assert.equal(invitations.choose([reader()],area),undefined);
  assert.equal(invitations.choose([a],area),undefined);
  assert.ok(invitations.choose([reader(3510,455)],area));
});

test('an idle participant gets time alone and activity or an existing call takes priority', t=>{
  const {invitations,set,put}=fixture(t);
  const choose=(...people)=>invitations.choose(people,area);
  set(8000);
  assert.equal(choose(reader()),undefined);
  set(9500);
  assert.equal(choose(reader(100)),undefined);
  assert.equal(choose(reader(),reader(3520)),undefined);
  assert.equal(choose({...reader(),lastInkAt:9000}),undefined);
  put('어디 갈래?',3480,393);
  set(200000);
  assert.equal(choose(reader()),undefined);
  assert.equal(givesRoom({sequence:[{type:'type'}]},reader().peer,[reader()]),true);
  assert.equal(givesRoom({sequence:[{type:'move'}]},reader().peer,[reader()]),false);
  assert.equal(givesRoom({sequence:[{type:'special'}]},reader(3510,464).peer,[reader()]),false);
});

test('neither old spaces nor a new wide continuation can be overwritten by an invitation',t=>{
  const {invitations,gm,set,put,w}=fixture(t);
  put(' ',3498,399);
  set(200000);
  assert.equal(invitations.choose([reader()],area),undefined);
  const offer=invitations.choose([reader(3492,450)],area);
  assert.ok(offer);
  const {x,y}=offer.spot;
  put('한',x-1,y);
  assert.equal(invitations.leave(gm,offer,assert.fail,assert.fail),false);
  assert.equal(w.getCell(x,y).leadX,x-1);
});
