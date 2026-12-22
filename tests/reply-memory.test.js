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
  assert.equal(index.sample(),null,'overwriting the middle full stop removes the indexed ending');
  assert.equal(readTrace(w,put('a',2,2,'...').at(-1)),null);
});
