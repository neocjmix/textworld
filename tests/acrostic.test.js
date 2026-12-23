import assert from 'node:assert/strict';
import test from 'node:test';
import {World} from '../server/world.js';
import {TraceIndex,browserInk} from '../server/traces.js';
import {finishedInitials} from '../server/acrostic.js';
import {chunkOf} from '../shared/regions.js';
import {openingAt,answerShift} from '../public/trace-marks.js';

function sheet(t) {
  let now=100000;
  const w=new World({width:512,height:256,now:()=>now});
  t.after(()=>w.close());
  const index=new TraceIndex(w), seen=new Set();
  function write(author,x,y,text,channel='input') {
    const {cells}=w.applyWrite({x,y,text,layout:2,author,id:author+':'+channel+':'+(w.seq+1),epoch:w.epoch});
    index.changed(cells);
    for(const c of cells)seen.add(chunkOf(c.x,c.y,w.width));
  }
  const read=(id='passer',chunks=seen)=>index.sample(new Map())?.({peer:{id,x:0,y:0},horizon:true},chunks)?.[6]||null;
  return {w,write,read,index,seen,tick:ms=>now+=ms};
}

test('three intact initial syllables at both seams carry only visible endpoints',t=>{
  const {write,read,index,seen,tick}=sheet(t);
  for (const [i,s] of [...'소나기'].entries())write('a',511,255+i,s);
  assert.equal(read(),null);
  tick(1800);
  assert.equal(read('a'),null);
  const starts=[[511,255,1],[511,0,2],[511,1,3]];
  assert.deepEqual(read(),[starts,[null,null,null],1]);
  for (const i of seen) assert.equal(read('b',new Set([...seen].filter(k=>k!==i))),null);
  write('b',1,255,'리가 들려');
  assert.equal(read('a')[2],2);
  write('b',1,0,'도 들려');
  assert.equal(read()[2],2);
  write('c',1,1,'다리던 비');
  assert.equal(read()[2],3);
  assert.deepEqual(read()[1][2],[[1,1,6],[8,1,6]]);
  const page=read();
  index.reset();
  assert.deepEqual(read(),page);
  write('d',3,1,'뭐');
  assert.equal(read(),null);
  write('d',0,0,'x');
  assert.equal(read(),null);
});

test('one writer may paste a word, but a late passer is needed for a join',t=>{
  const {write,read,tick}=sheet(t);
  write('a',12,9,'밤\n바\n다');
  tick(1700);
  assert.equal(read()?.[2],1);
  write('a',14,9,'이면');
  assert.equal(read(),null);
  write('b',14,10,'람이 분다');
  assert.equal(read()?.[2],2);
  write('a',14,11,'시 만나요');
  assert.equal(read()?.[2],2);
});

test('skip lists, mixed hands, older suffixes, solitary pictures and old vertical words',t=>{
  for (const word of ['나무','개나리꽃','가나다','하하하','물꽃집','ABC','나?비','숲1길']) {
    const {write,read,tick}=sheet(t);
    write('a',32,16,[...word].join('\n'));
    tick(2000);
    assert.equal(read(),null,word);
  }
  const {write,read,tick}=sheet(t);
  write('a',1,1,'소');
  write('b',1,2,'나');
  write('a',1,3,'기');
  write('b',52,1,'예전');
  write('a',50,1,'소\n나\n기');
  write('a',31,4,'소\n나\n기','play');
  tick(2000);
  assert.equal(read(),null);
  write('a',101,4,'소\n나\n기');
  tick(2000);
  assert.equal(read()?.[2],1);
  tick(900000);
  assert.equal(read(),null);
});

test('a lone stranger may follow an unfinished word, only nearby and only while fresh',t=>{
  const {w,write,tick,seen,index}=sheet(t);
  const read=(id='c',alone=true,chunks=new Set(),x=32)=>index.sample(new Map())?.({horizon:true,peer:{id,x,y:12}},chunks,alone);
  w.setAuthorPalette('a',7);
  w.setAuthorPalette('b',5);
  write('a',93,12,'소\n나\n기');
  tick(1800);
  const initial=chunkOf(93,12,w.width);
  assert.deepEqual(read(),[[],[[initial,7]]]);
  assert.ok(!read('a'));
  assert.ok(!read('c',false));
  assert.ok(!read('c',true,new Set(),329));
  assert.equal(read('c',true,seen)[6][3],1);
  write('b',95,12,'리가 들려');
  assert.deepEqual(read(),[[],[[initial,7,5]]]);
  assert.equal(read('b',true,seen)[6][3],undefined);
  assert.equal(read('c',false,seen)[6][3],undefined);
  assert.deepEqual(read('c',true,new Set([initial])),[[],[[initial+1,7,5]]]);
  tick(900000);
  assert.ok(!read());
  assert.equal(read('c',true,seen)[6][3],undefined);
  write('a',95,13,'도 그래');
  write('b',95,14,'다리던 비야');
  assert.ok(!read());
  assert.equal(read('c',true,seen)[6][3],undefined);
});

test('the resident is never counted, and an erased or out of view caption retracts the word',t=>{
  const {write,seen,index,w,read}=sheet(t);
  write('resident',30,15,'봇·막차\n밤\n바\n다','invitation:verse:7');
  const prompt=read();
  assert.deepEqual(prompt?.[4],[30,15,7]);
  assert.equal(prompt[2],0);
  assert.equal(prompt[3],0);
  const withoutLabel=new Set(seen);
  withoutLabel.delete(chunkOf(35,15,w.width));
  assert.equal(read('reader',withoutLabel),null);
  write('b',32,17,'람이 불어');
  assert.equal(read()[2],1);
  write('a',32,16,'기차에');
  write('a',32,18,'시 만나');
  assert.equal(read()[2],2);
  index.reset();
  assert.equal(read()[2],2);
  write('c',32,15,' ');
  assert.equal(read(),null);
});

test('only a newly finished intact vertical word earns a receipt before publication',t=>{
  const {w,write,read}=sheet(t);
  const received=(x,y,id='a',seq=w.seq)=>finishedInitials(w,{x,y,id},seq,browserInk);
  write('a',511,255,'밤\n바\n다');
  assert.equal(received(1,1),true);
  assert.equal(read(),null);
  assert.equal(received(1,1,'b'),false);
  assert.equal(received(1,1,'a',w.seq-1),false);
  write('a',2,10,'가\n나\n다');
  assert.equal(received(4,12),false);
  write('a',2,20,'밤바다');
  assert.equal(received(8,20),false);
  write('a',2,30,'밤\n바\n다','play');
  assert.equal(received(4,32),false);
  write('a',4,40,'물');
  write('a',2,40,'밤\n바\n다');
  assert.equal(received(4,42),false);
});

test('hold the initial and thread when writing a long continuation across a seam, never a neighbouring row',t=>{
  const {w,write,read,tick}=sheet(t);
  write('a',511,22,'밤\n바\n다');
  tick(1800);
  const packet=[[],[],[],[],null,[],read()];
  const at=(x,y)=>openingAt({world:w,cells:w.cells,cursor:{x,y}},packet);
  const start=at(1,22);
  assert.deepEqual(start,{x:511,y:22});
  assert.equal(at(2,22),undefined);
  assert.equal(at(1,25),undefined);
  assert.equal(answerShift(start,{x:6,y:22},w.width,320/9),0);
  assert.ok(answerShift(start,{x:15,y:22},w.width,320/9)>0);
  write('b',511,23,'달');
  assert.equal(at(1,22),undefined);
});

test('nearby acrostics do not swap back and forth at the midpoint',t=>{
  const {write,tick,index,seen}=sheet(t);
  write('a',6,8,'소\n나\n기');
  write('b',22,8,'눈\n사\n람');
  tick(1800);
  const actor={peer:{id:'reader',x:6,y:8},horizon:true};
  const word=x=>{
    actor.peer.x=x;
    return index.sample(new Map())(actor,seen)[6][0][0][0];
  };
  assert.deepEqual([6,14,15,14,15,22,14,13].map(word),[6,6,6,6,6,22,22,22]);
});
