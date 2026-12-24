import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplyMemory, REPLIES_KEY } from '../public/reply-memory.js';
import { TraceIndex, readTrace } from '../server/traces.js';
import { World } from '../server/world.js';

test('only eight numeric receipts survive for a day, without cursors, words, app profiles or network state',()=>{
  let now=1000, raw='bad';
  const storage={getItem:()=>raw,setItem:(k,v)=>{assert.equal(k,REPLIES_KEY);raw=v;},removeItem:()=>{raw=null;}};
  const memo=createReplyMemory(storage,()=>now);
  for(let n=1;n<=12;n++) memo.remember(n);
  assert.equal(JSON.parse(raw).length,8);
  assert.deepEqual(JSON.parse(raw).at(-1),[12,1000,0]);
  assert.equal(memo.own(4),false);
  assert.equal(memo.waiting(12,14),true);
  const reenter=createReplyMemory(storage,()=>now);
  reenter.read(12,14);
  assert.equal(reenter.waiting(12,14),false);
  assert.equal(reenter.waiting(12,20),true);
  now+=86400000;
  assert.equal(createReplyMemory(storage,()=>now).own(12),false);
  assert.equal(raw,null);
  const temp=createReplyMemory({getItem(){throw Error();},setItem(){throw Error();}},()=>now);
  temp.remember(14);assert.equal(temp.waiting(14,15),true);
});

test('an unvisited pair can be discovered as two colours. No location inside the chunk, version or name leaves it',t=>{
  const w=new World({width:4096,height:2048});
  t.after(()=>w.close());
  const put=(author,x,y,text)=>w.applyWrite({author,x,y,text,epoch:1,id:author+':input:'+w.seq}).cells;
  w.reserveAuthor('a',6);w.reserveAuthor('b',9);
  const q=put('a',401,180,'저쪽엔...').at(-1);
  assert.ok(readTrace(w,q));
  const next=put('b',401,181,'또 다른 문');
  const index=new TraceIndex(w);
  const viewer={peer:{x:349,y:181,id:'c'},horizon:true};
  const trace=readTrace(w,q);
  assert.equal(trace.reply.version,next[0].version);
  assert.deepEqual(index.sample()(viewer,new Set()),[[],[[trace.index,6,9]]]);
  index.changed(put('b',q.x-1,q.y,'!'));
  assert.equal(readTrace(w,q),null);
  assert.equal(index.sample()(viewer,new Set([trace.index]))[2][0][0].length,2,'the two starts survive');
  assert.equal(readTrace(w,put('a',2,2,'...').at(-1)),null);
});

test('only joined lines are promoted, the latest of my own rows matters, and a solo draft expires',()=>{
  let raw='',now=10;
  const memo=createReplyMemory({getItem:()=>raw,setItem:(k,v)=>raw=v,removeItem:()=>raw=''},()=>now);
  memo.remember(3,false);
  assert.equal(raw,'');
  assert.equal(memo.together([2,4]),undefined);
  assert.equal(raw,'');
  assert.deepEqual(memo.together([3,4]).note,[3,4]);
  assert.deepEqual(JSON.parse(raw),[[3,10,0]]);
  memo.read(3,4);
  assert.equal(memo.together([3,4]).note,null);
  memo.remember(6,false);
  assert.equal(memo.together([3,4,6]).note,null);
  assert.deepEqual(memo.together([3,4,6,7]).note,[6,7]);
  memo.remember(9,false);
  now+=86400000;
  assert.equal(memo.together([9,10]),undefined);
  assert.ok(!memo.own(3));
  assert.ok(!memo.own(9));
});

test('one quiet line may wait, never displacing questions. A second hand makes its place permanent for the day',()=>{
  let raw='',now=10;
  const storage={getItem:()=>raw,setItem:(k,v)=>raw=v,removeItem:()=>raw=''};
  const open=()=>createReplyMemory(storage,()=>now);
  const memo=open();
  const line=(n,text='밤')=>{
    const cells=new Map([['0,0',{version:n,x:0,y:0,width:2,text}],
      ['1,0',{version:n,x:1,y:0,width:0,leadX:0}],
      ['2,0',{version:n+1,x:2,y:0,width:2,text:'길'}],
      ['3,0',{version:n+1,x:3,y:0,width:0,leadX:2}]]);
    memo.rested(n+1,{x:4,y:0},{width:256,height:128},cells);
  };
  for(let n=1;n<=20;n++) memo.remember(n,false);
  line(1);line(3);
  assert.deepEqual(JSON.parse(raw),[[3,now,-1]]);
  line(5,'?');
  assert.deepEqual(JSON.parse(raw),[[3,now,-1]]);
  const later=open();
  assert.deepEqual(later.together([3,21]).note,[3,21]);
  assert.deepEqual(JSON.parse(raw),[[3,now,0]]);
  line(7);
  for(let n=30;n<37;n++) later.remember(n);
  line(9);
  const saved=JSON.parse(raw);
  assert.deepEqual(saved.map(([n])=>n),[3,30,31,32,33,34,35,36]);
  now+=86400000;
  assert.equal(open().own(3),false);
  line(11);
  assert.equal(raw,'');
});
