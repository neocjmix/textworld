import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { TraceIndex, browserInk } from '../server/traces.js';
import { LINE_LIFE, shortLine } from '../shared/short-line.js';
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

test('a fresh exact pair can be followed while the reader is alone and both writers have gone',t=>{
  const {w,write,read,advance}=scene(t);
  write('안녕',78,32,'a');write('반가워요',78,33,'b');
  const k=chunkOf(78,32,w.width);
  assert.equal(read([],['a']),null);
  assert.equal(read([],['b']),null);
  assert.equal(read([],[],false),null);
  assert.deepEqual(read(),[[],[[k,0,0]]]);
  assert.equal(read([k])[2][0][2],1);
  advance(LINE_LIFE);
  assert.equal(read(),null);
  assert.equal(read([k])[2][0][2],0);
});

test('decorations and a coincidental loose alignment stay local',t=>{
  const {write,read}=scene(t);
  write('나무 꽃',78,32,'a');write('어디에',78,33,'b');
  write('보라',62,28,'c');write('전주에서',64,29,'d');
  assert.equal(read(),null);
});

test('a question, a fresh pair or an isolated human line wins over unattended resident prompts',t=>{
  for(const kind of ['single','pair','question']) {
    const {w,write,read}=scene(t);
    const k=chunkOf(70,32,w.width),gm=chunkOf(39,32,w.width);
    write('봇·어디?',39,32,'gm','invitation');
    assert.deepEqual(read(),[[],[[gm,0]]]);
    write(kind==='question'?'지금 뭐해?':'안녕',70,32,'a');
    if (kind==='pair')write('너도 왔네',70,33,'b');
    const wanted=[[],[kind==='pair'?[k,0,0]:[k,0]]];
    assert.deepEqual(read(),wanted);
    assert.deepEqual(read([gm]),wanted);
    assert.equal(read([gm,k])[0].length,kind==='question'?1:0);
    assert.ok(!JSON.stringify(read([gm,k])).includes('안녕'));
  }
});

test('a paused hand invites only other readers who already see both the ink and the hand',t=>{
  let now=200000;
  const w=new World({width:1024,height:512,now:()=>now});
  t.after(()=>w.close());
  const say=(x,text)=>w.applyWrite({author:'writer',id:'writer:input:'+w.seq,x,y:0,text,epoch:w.epoch});
  const first=say(1020,'안').seq, last=say(1022,'녕').seq;
  const i=chunkOf(1020,0,w.width);
  const idx=new TraceIndex(w);
  const speaker={peer:{x:0,y:0,id:'writer'},horizon:true,settledAt:now,lastInkAt:now,lastInkSequence:last};
  const reader={peer:{x:12,y:4,id:'reader'},horizon:true};
  const visitors=new Map([['reader',reader],['writer',speaker]]);
  const read=(who=reader,list=[i,0])=>idx.sample(visitors)(who,new Set(list),false);
  now+=899;
  assert.equal(read(),null);
  now++;
  const packet=read();
  assert.deepEqual(packet,[[],[],[],[],[[1020,0,first],[1022,0,last],1]]);
  assert.equal(read(reader,[i]),null);
  assert.equal(read(reader,[0]),null);
  assert.equal(read(speaker),null);
  const state={world:w,camera:{x:30,y:495},cell:{width:9,height:26},size:{width:390,height:844},
    regions:{versions:new Map(),chunks:new Map()},cells:w.cells,cursor:reader.peer};
  assert.deepEqual(traceMarks(state,packet,[],[]),[],'a live hand needs no separate ink bearing');
  speaker.lastInkSequence=first;
  assert.equal(read(),null);
  speaker.lastInkSequence=last;
  speaker.settledAt++;
  assert.equal(read(),null);
  speaker.settledAt--;
  now+=45000;
  assert.equal(read(),null);
});

test('a crowd offers at most four local lines, nearest first, excluding the reader and unknown chunks',t=>{
  let now=1000;
  const w=new World({width:1024,height:512,now:()=>now});
  t.after(()=>w.close());
  const people=new Map();
  for (const x of [2,10,18,26,34,42,50,62]) {
    const id='writer'+x;
    const {seq,cursor}=w.applyWrite({author:id,id:id+':input:1',x,y:3,text:'안녕',epoch:1});
    people.set(id,{peer:{...cursor,id},horizon:true,settledAt:now,lastInkAt:now,lastInkSequence:seq});
  }
  now+=1000;
  const idx=new TraceIndex(w), reader=people.get('writer2');
  const packet=idx.sample(people)(reader,new Set([0,1]));
  assert.deepEqual([packet[4],...packet[5]].map(s=>s[0][0]),[10,18,26,34]);
  const single=idx.sample(people)(reader,new Set([1]));
  assert.deepEqual([single[4],...single[5]].map(s=>s[0][0]),[34,42,50]);
  assert.ok(!JSON.stringify(packet).includes('writer'));
});

test('one final space from the same writing hand can finish an ordinary line at the seam',t=>{
  let now=50000;
  const w=new World({width:1024,height:512,now:()=>now});
  t.after(()=>w.close());
  const put=(author,x,text)=>w.applyWrite({author,id:author+':input:'+w.seq,x,y:0,text,epoch:w.epoch}).seq;
  const line=put('writer',1020,'출발');
  const last=put('writer',0,' ');
  const reader={peer:{x:6,y:4,id:'reader'},horizon:true};
  const writer={peer:{x:1,y:0,id:'writer'},horizon:true,settledAt:now,lastInkAt:now,lastInkSequence:last};
  const people=new Map([['reader',reader],['writer',writer]]);
  const read=()=>new TraceIndex(w).sample(people)(reader,new Set([31,0]),false);
  now+=1000;
  assert.deepEqual(read()[4],[[1020,0,line],[1022,0,line],1,last]);
  writer.lastInkSequence=line;
  assert.equal(read(),null);
  writer.lastInkSequence=last;
  put('other',0,' ');
  assert.equal(read(),null);
  writer.lastInkSequence=put('writer',0,'  ');
  writer.peer.x=2;
  assert.equal(read(),null);
});

test('an unattended answer below an idle bot can point to a human line and give way to another',t=>{
  const {w,read,write,advance}=scene(t);
  w.reserveAuthor('gm',3); w.reserveAuthor('a',7); w.reserveAuthor('b',5);
  write('봇·오늘의 행운은…',60,31,'gm','invitation');
  const head=write('막차에 딱 한 자리',63,32,'a');
  const i=chunkOf(63,32,w.width),j=chunkOf(66,32,w.width),z=chunkOf(76,31,w.width);
  assert.equal(read([],['a']),null);
  assert.equal(read([],[],false),null);
  assert.deepEqual(read(),[[],[[j,7]]]);
  assert.deepEqual(read([j]),[[],[[i,7]]]);
  const local=read([i,j,z,chunkOf(60,31,w.width)]);
  assert.equal(local[0][0][3],1);
  assert.deepEqual(local[4][0],[63,32,head.version]);
  assert.ok(!JSON.stringify(local).includes('자리'));
  write('산책할래?',90,32,'b');
  assert.deepEqual(read(),[[],[[chunkOf(90,32,w.width),5]]]);
  write('         ',90,32,'b');
  assert.deepEqual(read(),[[],[[j,7]]]);
  advance(LINE_LIFE);
  assert.equal(read(),null);
});

test('no distant handoff for partial captions, drawings, broken lines or a second row already below',t=>{
  for(const kind of ['label','drawing','mixed','below','bot']) {
    const {w,read,write}=scene(t);
    write('봇·오늘의 행운은…',60,31,'gm','invitation');
    write(kind==='drawing'?'나무 집':'막차에 딱 한 자리',63,32,'a',kind==='bot'?'play':'input');
    if(kind==='label')write(' ',65,31,'b');
    if(kind==='mixed')write('꽃',65,32,'b');
    if(kind==='below')write('1',63,33,'a');
    const candidate=read();
    assert.ok(!candidate || !candidate[1].some(([k])=>k===chunkOf(66,32,w.width)),kind);
  }
});
