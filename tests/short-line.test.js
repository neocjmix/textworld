import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { TraceIndex, browserInk } from '../server/traces.js';
import { LINE_LIFE, shortLine } from '../server/short-line.js';
import { chunkOf } from '../shared/regions.js';
import { traceMarks } from '../public/trace-marks.js';

function scene(t) {
  let now=1234567;
  const w=new World({width:1024,height:512,now:()=>now});
  t.after(()=>w.close());
  const idx=new TraceIndex(w);
  const write=(text,x=63,y=32,author='writer',kind='input')=>{
    const result=w.applyWrite({author,id:author+':'+kind+':'+(w.seq+1),epoch:w.epoch,x,y,text});
    idx.changed(result.cells);
    return w.getCell(x,y);
  };
  const read=(chunks=[],active=[],alone=true)=>{
    const view={horizon:true,peer:{x:16,y:32,id:'visitor'}};
    return idx.sample(new Set(active))?.(view,new Set(chunks),alone)??null;
  };
  return {w,write,read,advance:ms=>{now+=ms;}};
}

test('a short line leaves only a rough bearing after its author leaves',t=>{
  const {w,write,read,advance}=scene(t);
  const a=write('안녕');
  const i=chunkOf(63,32,w.width),j=chunkOf(65,32,w.width);
  assert.notEqual(i,j);
  assert.equal(read([],['writer']),null);
  assert.equal(read([],[],false),null);
  assert.deepEqual(read([i]),[[],[[j,0]]]);
  assert.deepEqual(read([j]),[[],[[i,0]]]);
  const local=read([i,j]);
  assert.deepEqual(local,[[],[],[],[],[[63,32,a.version],[65,32,a.version]]]);
  const state={world:w,camera:{x:46,y:19},cell:{width:9,height:26},size:{width:390,height:844},
    regions:{versions:new Map(),chunks:new Map()},cells:w.cells,cursor:{x:57,y:31}};
  assert.deepEqual(traceMarks(state,local,[],[]),[]);
  state.camera.x=10;
  assert.ok(traceMarks(state,local,[],[])[0].edge);
  advance(LINE_LIFE);
  assert.equal(read(),null);
});

test('the fallback ignores decorations, columns, short scraps, overwrites, agent and numeric rows',t=>{
  const {w,write,read}=scene(t);
  for(const [i,phrase] of ['나무 꽃 집','집','나무','자동차','.......','1','2026','맨 끝에…','무엇이?','abcdefghijklmnopqrstuvwxyzabcdefghijk'].entries()) {
    const a=write(phrase,440,80+3*i);
    assert.equal(shortLine(w,a,browserInk),undefined,phrase);
  }
  write('안녕',63,32,'bot','play');
  assert.equal(read(),null);
  write('반가워');
  write('오늘',64,31);
  assert.equal(read(),null);
  write('    ',64,31);
  assert.ok(read());
  write('도',65,32,'intruder');
  assert.equal(read(),null);
  const seam=write('바람 부는 밤',1021,500);
  assert.equal(shortLine(w,seam,browserInk).text,'밤');
});

test('a question or multi-hand work takes priority over a lone line',t=>{
  const {w,write,read}=scene(t);
  write('파도',47);
  write('바람 불어?',84);
  assert.deepEqual(read(),[[],[[chunkOf(84,32,w.width),0]]]);
  write('          ',84);
  write('파도',84,32,'a');
  write('도시',84,33,'b');
  assert.deepEqual(read(),[[],[[chunkOf(84,32,w.width),0,0]]]);
});
