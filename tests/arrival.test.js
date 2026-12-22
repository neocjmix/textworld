import test from 'node:test';
import assert from 'node:assert/strict';
import { chunksIn } from '../shared/regions.js';
import { arrival, replyArrival } from '../server/arrival.js';
import { World } from '../server/world.js';
import { connect } from './ws-client.js';
import { createTextworld } from '../server/index.js';
import { WIRE_VERSION } from '../shared/wire.js';

test('a clear cell stays exact, a line spanning the seam and a neighbour leave room on the next row', t=>{
  const w=new World({width:128,height:64}), target={x:127,y:63};
  t.after(()=>w.close());
  assert.equal(arrival(w,target,[]),target);
  w.applyWrite({x:126,y:63,text:'기다려?',author:'a',id:'a:input:1',epoch:1});
  assert.deepEqual(arrival(w,target,[]),{x:127,y:0});
  assert.deepEqual(arrival(w,target,[{x:2,y:0}]),{x:127,y:62});
});

test('same-place arrivals occupy nearby rows in order, exact links and the GPS button still address the original ink',async t=>{
  const app=createTextworld({storagePath:':memory:',gmToken:''});
  const {port}=await app.listen(0,'127.0.0.1');
  t.after(()=>app.close());
  const {world:w}=app;
  w.applyWrite({x:9,y:10,text:'남긴 글',author:'a',id:'a:input:1',epoch:1});
  const join=async (nearby,sequence=1)=>{
    const c=connect('ws://127.0.0.1:'+port+'/ws');
    await c.next(v=>v.type==='snapshot');
    c.send({type:'hello',wireVersion:WIRE_VERSION,horizon:true});
    c.send({type:'input',sequence,id:'goto',epoch:1,action:{kind:'goto',x:10,y:10,nearby}});
    const seen=await c.next(v=>v.id==='goto' && v.type==='ack');
    return {c,seen};
  };
  const arrivals=await Promise.all([join(true),join(true),join(true),join(true)]);
  assert.deepEqual(arrivals.map(a=>a.seen.cursor.y).sort((a,b)=>a-b),[8,9,11,12]);
  for (const {c,seen} of arrivals) {
    assert.deepEqual(seen.placement.cursor,seen.cursor);
    c.send({type:'input',sequence:2,id:'write',epoch:1,action:{kind:'type',text:'안녕'}});
    await c.next(v=>v.id==='write' && v.type==='ack');
    assert.equal(w.getCell(10,seen.cursor.y).text,'안');
  }
  const {c,seen}=await join(false);
  assert.deepEqual(seen.cursor,{x:10,y:10});
  assert.equal(seen.placement,undefined);
  c.send({type:'input',sequence:2,id:'explicit',epoch:1,action:{kind:'goto',x:10,y:10,nearby:true}});
  const ack=await c.next(v=>v.id==='explicit' && v.type==='ack');
  assert.deepEqual(ack.cursor,{x:10,y:10});
  assert.equal(w.getCell(9,10).text,'남');
});

test('first placement continues two real lines even after both authors left and across a seam',t=>{
  const w=new World({width:128,height:64}),target={x:127,y:63};
  t.after(()=>w.close());
  const write=(x,y,author)=>w.applyWrite({x,y,text:'같이 걸을래',author,id:author+':input:1',epoch:1});
  assert.deepEqual(arrival(w,target,[target,{x:0,y:0}]),{x:127,y:1});
  write(127,63,'a');
  write(0,0,'b');
  assert.deepEqual(arrival(w,target,[]),{x:127,y:1});
  write(126,1,'c');
  assert.deepEqual(arrival(w,target,[]),{x:127,y:2});
  const far={x:24,y:63};
  assert.equal(arrival(w,far,[]),far);
});

test('a visitor and a resident leave an open row for a second visitor, ordinary decorations do not',t=>{
  for (const kind of ['invitation','background']) {
    const w=new World({width:128,height:64}), target={x:32,y:30};
    t.after(()=>w.close());
    w.applyWrite({...target,text:'안녕',author:'a',id:'a:input:1',epoch:1});
    w.applyWrite({x:32,y:31,text:kind==='invitation'?'봇·안녕. 다음 역은…':'꽃',author:'gm',id:'gm:'+kind+':1',epoch:1});
    assert.deepEqual(arrival(w,target,[]),{x:32,y:kind==='invitation'?32:29});
  }
});

test('only a verified on-paper reply can offer up to two adjacent and subscribed empty rows',t=>{
  const w=new World({width:128,height:64}),target={x:127,y:0};
  t.after(()=>w.close());
  const put=(x,y,text,id)=>w.applyWrite({x,y,text,author:id,id:id+':input:1',epoch:1});
  put(127,63,'누구 있어?', 'a');
  const version=w.getCell(127,63).version;
  const chunks=chunksIn({x:123,y:60,cols:18,rows:9},128,64);
  const picks=[];
  const ask=(people,room=2,area=chunks,v=version)=>replyArrival(w,target,{version:v,room},people,area,s=>picks.push(s));
  assert.equal(ask([]),target);
  assert.equal(ask([target],3),target);
  assert.equal(ask([target],1,chunks,version+1),target);
  assert.equal(ask([target],1,new Set()),target);
  assert.equal(ask([target],1,new Set([...chunks].filter(k=>k!==0))),target);
  assert.deepEqual(ask([target]),{x:127,y:1});
  put(127,0,'여기','b');
  assert.deepEqual(ask([{x:0,y:1}]),{x:127,y:2});
  put(8,1,'강','c');
  assert.equal(ask([],1),target);
  assert.deepEqual(ask([]),{x:127,y:2});
  put(127,2,'건너','d');
  assert.equal(ask([]),target);
  assert.deepEqual(picks,[version]);
});
