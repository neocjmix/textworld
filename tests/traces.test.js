import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { TraceIndex, browserInk, readTrace } from '../server/traces.js';
import { chunkOf } from '../shared/regions.js';
import { traceMarks } from '../public/trace-marks.js';

function fixture(t) {
  const w = new World({ width:1024, height:512 });
  t.after(() => w.db.close());
  const index = new TraceIndex(w);
  let i = 0;
  const write = (who, x, y, text, kind='input') => {
    const result = w.applyWrite({ author:who,id:who+':'+kind+':'+(++i),epoch:w.epoch,x,y,text });
    index.changed(result.cells);
    return result.cells;
  };
  return {w,index,write};
}

test('a question survives wrap and same author does not complete it', t => {
  const {w,write} = fixture(t);
  const q = write('a',1019,511,'어디로?').at(-1);
  assert.ok(browserInk(q));
  assert.equal(readTrace(w,q).anchor.x,1019);
  w.setAuthorPalette('a', 6);
  write('a',1019,0,'여기');
  assert.equal(readTrace(w,q).reply,null);
  write('b',1019,0,'저기');
  assert.equal(readTrace(w,q).reply.author,'b');
  write('c',1019,0,'동쪽','play');
  assert.equal(readTrace(w,q).reply,null);
});

test('a resident ellipsis accepts an inline ending while automated chatter is not a destination', t => {
  const {w,write} = fixture(t);
  const q = write('gm',35,36,'그때 나는…','invitation').find(c=>c.text==='…');
  assert.ok(readTrace(w,q).resident);
  write('a', q.x+q.width,36,'바람이었지');
  assert.equal(readTrace(w,q).reply.author,'a');
  const junk = write('api',40,40,'누구?','agent').at(-1);
  assert.equal(readTrace(w,junk),null);
  assert.equal(readTrace(w,write('b',4,7,'?')[0]),null);
});

test('outside a subscription only a bin and palette travel, inside only current cells, punctuation alone cannot retract a sprout', t => {
  const {w,index,write} = fixture(t);
  const q = write('a',64,35,'바람이 불까요?').at(-1);
  const actor = {peer:{x:5,y:35,id:'reader'}};
  const key = chunkOf(q.x,q.y,w.width);
  assert.deepEqual(index.sample()(actor,new Set()), [[],[[key,0]]]);
  assert.equal(index.sample()({peer:{...actor.peer,id:'a'}},new Set()),null);
  write('b',65,36,'불어요');
  assert.equal(index.sample()(actor,new Set()),null);
  const traces = index.sample()(actor,new Set([key]));
  const state = {world:w,camera:{x:58,y:25},cell:{width:9,height:26},size:{width:390,height:844},regions:{versions:new Map(),chunks:new Map()},
    cells:w.cells,cursor:{x:66,y:42}};
  assert.ok(traceMarks(state,traces,[],[])[0].paired);
  write('b',q.x,q.y,'!');
  assert.equal(traceMarks(state,traces,[],[])[0].colors.length,2);
  assert.equal(index.sample()(actor,new Set([key]))[2].length,1);
  write('b',65,36,'    ');
  assert.equal(traceMarks(state,traces,[],[]).length,0);
});

test('a reply invitation still has a bearing when only one end of the line is subscribed', t=>{
  const {w,index,write}=fixture(t);
  const q=write('a',90,33,'하늘은 무슨 색이야?').at(-1);
  const actor={peer:{x:18,y:33,id:'walker'},horizon:true};
  const first=chunkOf(90,33,w.width), last=chunkOf(q.x,q.y,w.width);
  assert.notEqual(first,last);
  const sample=index.sample();
  assert.deepEqual(sample(actor,new Set([last])),[[],[[first,0]]]);
  assert.deepEqual(sample(actor,new Set([first])),[[],[[last,0]]]);
  assert.deepEqual(sample(actor,new Set()),[[],[[last,0]]]);
  const full=sample(actor,new Set([first,last]));
  assert.equal(full[0].length,1);
  assert.equal(full[1].length,0);
  assert.equal(sample({peer:{...actor.peer,id:'a'},horizon:true},new Set()),null);
  assert.equal(sample({peer:{...actor.peer,x:320},horizon:true},new Set()),null);
});

test('the last line of a long exchange stays reachable across subscriptions and the world seam', t=>{
  const {w,index,write}=fixture(t);
  const x=77, y=w.height-23, everyone=new Set();
  for(let i=0;i<60;i++) {
    const row=(y+i)%w.height;
    write(i%2?'two':'one',x,row,'들리니');
    everyone.add(chunkOf(x,row,w.width));
    if(!i)continue;
    const actor={peer:{x:x+6,y:row,id:'three'},horizon:true};
    const pulse=index.sample();
    for(const chunks of [everyone,new Set([...everyone].reverse())]) {
      const paths=pulse(actor,chunks)[2];
      const last=paths.find(([run])=>run.at(-1)[1]===row);
      assert.ok(last,'lost row '+row+' after '+(i+1)+' lines');
      assert.equal(last[0].length,Math.min(i+1,6));
      assert.ok(paths.filter(p=>!p[3]).length<=3);
      const heads=paths.flatMap(([run])=>run.map(c=>c[2]));
      assert.equal(new Set(heads).size,heads.length);
    }
  }
});

test('an older long run cannot hide a new pair in another chunk', t=>{
  const {w,index,write}=fixture(t);
  const chunks=new Set();
  for(let y=1;y<53;y++) {
    write(y%2?'two':'one',32,y,'훨씬 전에');
    chunks.add(chunkOf(32,y,w.width));
  }
  for(const [who,y] of [['three',50],['four',51]])write(who,80,y,'지금');
  chunks.add(chunkOf(80,50,w.width));
  const paths=index.sample()({peer:{x:80,y:52,id:'five'},horizon:true},chunks)[2];
  assert.equal(paths[0][0].length,2);
  assert.equal(paths[0][0][0][0],80);
});

test('a busy chunk keeps the recent reply here, the latest exchange, and a pair by the walking reader', t=>{
  const {w,index,write}=fixture(t);
  const chunks=new Set([chunkOf(2,2,w.width)]);
  const starts=[];
  for (const y of [1,5,9]) for(const x of [3,13,23]) {
    const i=starts.length;
    write('a'+i,x,y,'가자'); write('b'+i,x,y+1,'조금만');
    starts.push([x,y]);
  }
  const sample=index.sample();
  function read(x,y,id) {
    const paths=sample({peer:{x,y,id},horizon:true},chunks)[2];
    assert.equal(paths.length,9);
    const groups=paths.filter(p=>!p[3]);
    assert.equal(groups.length,3);
    return groups.map(([path])=>path[0].slice(0,2));
  }
  const first=read(3,2,'a0');
  assert.ok(first.some(([x,y])=>x===3 && y===1));
  const moved=read(14,6,'a0');
  assert.deepEqual(moved,[[23,9],[3,1],[13,5]]);
  const stranger=read(24,2,'passer');
  assert.ok(stranger.some(([x,y])=>x===23 && y===1));
});

test('a one-cell wobble between two nearby exchanges retains the same reply until a clear move or erasure',t=>{
  const {w,index,write}=fixture(t);
  const chunks=new Set([chunkOf(2,2,w.width)]);
  for (const x of [3,15,26,4]) {
    const y=x===4 ? 10 : 1;
    write('a'+x,x,y,'오늘은'); write('b'+x,x,y+1,'맑아요');
  }
  const reader={peer:{id:'a26',x:3,y:2},horizon:true};
  const local=x=>{
    reader.peer.x=x;
    return index.sample()(reader,chunks)[2].filter(p=>!p[3]).map(([rows])=>rows[0][0]);
  };
  const first=local(3);
  assert.deepEqual(first,[4,26,3]);
  for(const x of [9,10,9,10])assert.deepEqual(local(x),first);
  assert.deepEqual(local(15),[4,26,15]);
  assert.deepEqual(local(8),[4,26,15]);
  write('erase',15,1,'      ');
  assert.deepEqual(local(8),first);
});

test('a five-line flower stays on the paper as the hand moves onto the petals and another reply takes priority',t=>{
  const {w,index,write}=fixture(t);
  const chunks=new Set();
  for(const [x,y,count] of [[9,8,5],[4,5,3],[19,16,2],[2,19,2]]) {
    for(let i=0;i<count;i++) {
      write('writer'+x+'-'+i,x,y+i,'한줄');
      chunks.add(chunkOf(x,y+i,w.width));
    }
  }
  const actor={peer:{id:'reader',x:7,y:12},horizon:true};
  const sample=y=>{
    actor.peer.y=y;
    const groups=index.sample()(actor,chunks)[2];
    assert.equal(groups.filter(g=>!g[3]).length,3);
    return groups.find(([rows])=>rows[0][0]===9);
  };
  const flower=sample(12);
  assert.equal(flower[1],1);
  assert.equal(flower[3],undefined);
  assert.deepEqual(sample(8),[flower[0],1,0,1]);
  assert.deepEqual(sample(12),flower);
  write('erase',9,8,'    ');
  assert.ok(!sample(8)?.[0].some(row=>row[2]===flower[0][0][2]));
});
