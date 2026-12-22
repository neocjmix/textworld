import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { decoration, occupiedPatch } from '../server/ambient-space.js';

test('only a sequence of decorative words with movement or wait yields its gap',()=>{
  const run=(...steps)=>decoration({sequence:[{type:'turn'},{type:'move'},...steps,{type:'wait'}]});
  const type=text=>({type:'type',text});
  assert.ok(run(type('나무 나무 나무')));
  assert.ok(run(type('집 꽃'),type('물')));
  assert.ok(!run(type('집에 갈까?')));
  assert.ok(!run(type('나무'),{type:'choose',list:'greet'}));
  assert.ok(!run({type:'special',name:'creature'}));
  assert.ok(!run());
});

test('space crosses both seams, counts a wide tail, ignores erased ink and whitespace',t=>{
  const w=new World({storagePath:':memory:',width:1024,height:512});
  t.after(()=>w.close());
  const p={x:0,y:0};
  const put=(x,y,text)=>w.applyWrite({author:'a',id:'a:input:'+(w.seq+1),x,y,text,epoch:w.epoch});
  assert.equal(occupiedPatch(w,p),false);
  put(0,8,'꽃'); put(13,0,'집');
  assert.equal(occupiedPatch(w,p),false);
  put(1011,505,'글');
  assert.equal(occupiedPatch(w,p),true);
  put(1011,505,'  ');
  assert.equal(occupiedPatch(w,p),false);
});
