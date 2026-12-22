import { strict as assert } from 'node:assert';
import test from 'node:test';
import { World } from '../server/world.js';
import { TraceIndex } from '../server/traces.js';
import { createReplyMemory } from '../public/reply-memory.js';
import { traceMarks, answerShift } from '../public/trace-marks.js';
import { chunkOf } from '../shared/regions.js';

function setup(t) {
  const w=new World({width:1024,height:512});
  t.after(()=>w.close());
  const index=new TraceIndex(w), viewer={peer:{x:2,y:0,id:'reader'},horizon:true};
  const keys=new Set();
  const write=(author,x,y,text,kind='input')=>{
    const cells=w.applyWrite({author,id:[author,kind,w.seq+1].join(':'),epoch:w.epoch,x,y,text}).cells;
    for (const c of cells) keys.add(chunkOf(c.x,c.y,w.width));
    index.changed(cells);
    return cells;
  };
  const sample=(chunks=keys)=>index.sample()?.(viewer,chunks) ?? null;
  const state={world:w,camera:{x:1006,y:501},cell:{width:9,height:26},size:{width:390,height:844},
    regions:{versions:new Map(),chunks:keys},cells:w.cells,cursor:{x:4,y:5}};
  return {w,index,write,sample,state};
}
test('alternating voices cross both seams, rooms bloom only with a third hand and retract on overwrite',t=>{
  const {write,index,sample,state}=setup(t);
  write('a',1023,510,'하나');
  write('b',0,511,'둘');
  assert.equal(sample(),null);
  write('a',1,0,'셋');
  const group=sample();
  assert.equal(group[2][0][0].length,3);
  assert.equal(group[2][0][1],0);
  assert.equal(sample(new Set()),null);
  assert.equal(sample(new Set([0])),null);
  assert.equal(traceMarks(state,group,[],[])[0].colors.length,3);
  write('c',1022,1,'넷');
  const bloomed=sample();
  assert.equal(bloomed[2].length,1);
  assert.equal(bloomed[2][0][1],1);
  assert.equal(traceMarks(state,bloomed,[],[])[0].flower,true);
  index.reset();
  assert.deepEqual(sample(),bloomed);
  state.cursor={x:1020,y:511};
  assert.equal(traceMarks(state,bloomed,[],[]).length,0);
  state.cursor={x:2,y:5};
  write('e',1020,510,'옆');
  assert.equal(traceMarks(state,bloomed,[],[]).length,0);
  write('e',1020,510,'   ');
  write('b',0,511,'  ');
  assert.equal(traceMarks(state,bloomed,[],[]).length,0);
  assert.equal(sample(),null);
});
test('one hand, older ink, nonbrowser ink and distant alignments never leave a flower',t=>{
  const {write,sample}=setup(t);
  for (let y=0;y<6;y++) write('a',1,y,'이리');
  assert.equal(sample(),null);
  write('b',1,3,'저리');
  assert.equal(sample(),null);
  write('gm',1,4,'저기','invitation');
  write('c',1,5,'달빛');
  assert.equal(sample(),null);
  write('b',1,10,'종이');
  write('c',6,11,'날다');
  write('d',1,12,'슥');
  assert.equal(sample(),null);
});
test('a later layer supersedes the brace and preserves an unread response without sending a name',t=>{
  const {write,sample,state}=setup(t);
  const end=write('very_private',0,0,'누구?').at(-1);
  const reply=write('friend',0,1,'나야')[0];
  write('third',0,2,'그리고 나');
  const packet=sample();
  assert.equal(JSON.stringify(packet).includes('very_private'),false);
  const marks=traceMarks(state,packet,[],[],{own:()=>true,waiting:()=>true});
  assert.equal(marks.length,1);
  assert.equal(marks[0].flower,true);
  assert.deepEqual(marks[0].note,[end.version,reply.version]);
});

test('a clipped end keeps a short horizontal cue only on a free edge until the whole line arrives',t=>{
  const {write,sample,state}=setup(t);
  write('a',1018,0,'하늘은 무슨 색이야?');
  const packet=sample();
  const marks=(holes=[],memory)=>traceMarks(state,packet,[],holes,memory);
  state.camera.x=2;
  const left=marks()[0];
  assert.ok(left.edge && left.cut);
  assert.equal(left.angle,Math.PI);
  assert.equal(marks([],{own:()=>true}).length,0);
  assert.equal(marks([{left:0,right:44,top:0,bottom:844}]).length,0);
  write('b',2,1,'잉크');
  assert.ok(marks()[0].y<left.y);
  write('b',2,511,'잉크');
  assert.equal(marks().length,0);
  state.camera.x=981;
  assert.equal(marks()[0].angle,0);
  state.camera.x=1000;
  assert.equal(marks()[0].edge,undefined);
});

test('two quiet lines can meet without punctuation, a third advances the same drawing',t=>{
  const {write,sample,state}=setup(t);
  write('a',1023,511,'너는 바다에');
  assert.equal(sample(),null);
  write('b',0,0,'나');
  assert.equal(sample(),null);
  write('b',2,0,'는 모래에');
  const packet=sample();
  assert.equal(packet[2][0][0].length,2);
  assert.equal(sample(new Set([0])),null);
  const [mark]=traceMarks(state,packet,[],[]);
  assert.equal(mark.colors.length,2);
  assert.ok(mark.paired && !mark.flower);
  const withPeer={...state,peers:new Map([['c',{x:1022,y:1}]]),labels:[]};
  assert.equal(traceMarks(withPeer,packet,[],[]).length,1);
  withPeer.labels=[mark.box];
  assert.equal(traceMarks(withPeer,packet,[],[]).length,0);
  write('third',0,1,'발자국 두 개');
  const after=traceMarks(state,sample(),[],[]);
  assert.equal(after.length,1);
  assert.equal(after[0].flower,true);
});
test('keep one margin when a pair already has a question or a third row is unrelated',t=>{
  const {write,sample,state}=setup(t);
  write('a',2,0,'너는 어디에?');
  write('b',2,1,'나는 여기에');
  assert.equal(sample()[2],undefined);
  const [answer]=traceMarks(state,sample(),[],[]);
  assert.equal(answer.colors,undefined);
  assert.equal(answer.paired,true);
});

test('a fresh flowering verse or a two-word relay can be found without a view of its words',t=>{
  const {w,write,index,sample,state}=setup(t);
  const a=write('writer-1',53,0,'파도')[0];
  const b=write('writer-2',53,1,'도시')[0];
  const k=chunkOf(a.x,a.y,w.width);
  const outside=new Set([0]), guest={peer:{x:0,y:0,id:'writer-2'},horizon:true};
  const coarse=[[k,w.authorColorAt(a.author,a.version),w.authorColorAt(b.author,b.version)]];
  assert.deepEqual(sample(outside),[[],coarse]);
  assert.equal(index.sample()(guest,outside),null);
  assert.equal(sample()[2][0][2],1);
  const mark=traceMarks(state,sample(),[],[]).find(p=>p.edge);
  assert.ok(mark.paired);
  const at=w.now();w.now=()=>at+46*60000;
  assert.equal(sample(outside),null);
  assert.equal(sample()[2][0][2],0);
  write('writer-3',53,2,'빛나는 창가');
  assert.equal(sample(outside)[1].length,1);
  write('writer-4',53,1,'    ');
  assert.equal(sample(outside),null);
});

test('a plain pair, two alternating people and questions get different priority',t=>{
  const {write,sample}=setup(t);
  const none=new Set();
  write('a',31,13,'별이');
  write('b',31,14,'빛난다');
  write('a',31,15,'새벽에');
  assert.equal(sample(none),null);
  write('c',31,16,'너와 나');
  assert.equal(sample(none)[1][0].length,3);
  write('d',59,0,'지금 몇 시?');
  assert.equal(sample(none)[1][0].length,2);
});

test('a clipped verse keeps the short cue even where its last line runs under the controls',t=>{
  const {write,sample,state}=setup(t);
  write('a',17,0,'굿모닝');
  write('b',17,1,'내일 또 만나');
  write('c',17,2,'같은 곳에서');
  const data=sample();
  state.camera.x=-21;
  const box={left:328,right:381,top:220,bottom:385};
  const cut=traceMarks(state,data,[],[box]).find(p=>p.cut);
  assert.ok(cut && cut.x+11<box.left && cut.angle===0 && cut.paired);
  state.camera.x=0;
  assert.equal(traceMarks(state,data,[],[box]).find(p=>p.cut),undefined);
});

test('a distant bearing hands off to its newly observed ink without blinking or surviving an erasure',t=>{
  const {w,write,state}=setup(t);
  const a=write('a',71,0,'어디?')[0];
  const k=chunkOf(a.x,a.y,w.width);
  state.camera.x=0;
  const chunk={seq:-1,cells:new Set()};
  state.regions.chunks=new Map([[k,chunk]]);
  const edge=()=>traceMarks(state,[[],[[k,6]]],[],[]).some(p=>p.edge);
  assert.equal(edge(),true);
  chunk.seq=0;
  assert.equal(edge(),false);
  chunk.cells.add(a.x+','+a.y);
  state.regions.versions.set(a.version,{palette:6});
  assert.equal(edge(),true);
  state.camera.x=29;
  assert.equal(edge(),true,'the second column of a wide glyph is still clipped');
  state.camera.x=30;
  assert.equal(edge(),false);
  state.camera.x=0;
  write('b',71,0,'   ');
  assert.equal(edge(),false);
});

test('a multi-input question recalls the third line only with matching surviving punctuation and reply',t=>{
  const {write,sample,state}=setup(t);
  const memo=createReplyMemory(null);
  write('a',1022,511,'국수');
  const end=write('a',2,511,'?')[0];
  const b=write('b',1022,0,'한 그릇')[0];
  memo.remember(end.version);
  memo.read(end.version,b.version);
  const c=write('c',1022,1,'두 그릇')[0];
  const data=sample(), marks=()=>traceMarks(state,data,[],[],memo);
  assert.deepEqual(marks()[0].note,[end.version,c.version]);
  write('d',2,511,'?');
  assert.equal(marks()[0].unseen,undefined,'a stale packet cannot borrow a replacement question');
  assert.equal(traceMarks(state,sample(),[],[],memo)[0].unseen,undefined);
});

test('a half-visible row on either rim still has a direction and cannot be read behind a control', t=>{
  const {write,sample,state}=setup(t);
  const start=write('a',0,0,'안녕');
  const packet=[[],[],[],[],[start[0],start[2]].map(c=>[c.x,c.y,c.version])];
  for (const y of [4,840]) {
    state.camera.y=.5-y/26;
    const rim=traceMarks(state,packet,[],[]).find(p=>p.edge);
    assert.ok(rim && Math.sign(rim.angle)===Math.sign(y-422),'a clipped greeting at '+y);
  }
  state.camera.y=-11;
  assert.equal(traceMarks(state,packet,[],[]).length,0);
  const end=write('a',4,0,'?')[0];
  const b=write('b',0,1,'나 여기')[0];
  const memo=createReplyMemory(null);
  memo.remember(end.version);
  const visible=sample();
  assert.deepEqual(traceMarks(state,visible,[],[],memo)[0].note,[end.version,b.version]);
  const hidden=[{left:160,right:202,top:312,bottom:338}];
  assert.equal(traceMarks(state,visible,[],hidden,memo).some(m=>m.note),false);
  state.camera.y=.5-812/26;
  const edge=traceMarks(state,visible,[],[],memo);
  assert.ok(edge.some(m=>m.edge && m.unseen));
  assert.equal(edge.some(m=>m.note),false);
});

test('a simultaneous pair can finish bottom first after an older opening in the same column', t=>{
  const {w,write,sample,state}=setup(t);
  let now=50000;
  w.now=()=>now;
  const a=write('a',0,0,'어디서 만날까?')[0];
  now+=60000;
  const c=write('c',0,2,'파란 집')[0];
  now+=5000;
  const b=write('b',0,1,'나무 그늘')[0];
  const data=sample();
  assert.equal(data[2][0][1],1);
  const memo=createReplyMemory(null);
  memo.remember(c.version,false);
  const mark=()=>traceMarks(state,data,[],[],memo)[0];
  assert.deepEqual(mark().note,[c.version,b.version]);
  memo.read(c.version,b.version);
  assert.equal(mark().unseen,undefined);
  const asker=createReplyMemory(null);
  asker.remember(a.version);
  assert.deepEqual(traceMarks(state,data,[],[],asker)[0].note,[a.version,b.version]);
  now+=11000;
  write('e',0,1,'집 앞에서');
  assert.equal(sample()[2],undefined,'a late replacement cannot borrow the earlier row');
});

test('no simultaneous exception for diagonal rows, older foundations, or two writers',t=>{
  for(const kind of ['diagonal','older','same']) {
    const {write,sample}=setup(t);
    if(kind==='older')write('c',0,2,'먼저');
    write('a',0,0,'첫 줄');
    if(kind!=='older')write(kind==='same'?'a':'c',kind==='diagonal'?1:0,2,'다음');
    write('b',0,1,'중간');
    assert.ok(!sample()?.[2]?.some(([rows])=>rows.length>2),kind);
  }
});

test('a compact keyboard view can follow the visible end without consuming a covered reply',t=>{
  const {write,sample,state}=setup(t);
  const stamps=[];
  for(let i=0;i<6;i++)stamps.push(write('abc'[i%3],1022,i,'안녕')[0].version);
  state.camera.y=.5-56/26;
  state.size.height=290;
  const packet=sample();
  const read=(id,holes)=>{
    const memory=createReplyMemory();
    memory.remember(id);
    return traceMarks(state,packet,[],holes,memory).find(m=>m.colors);
  };
  const holes=[{left:8,right:160,top:14,bottom:51}];
  const clipped=read(stamps[0],holes);
  assert.equal(clipped.colors.length,5);
  assert.equal(clipped.note,undefined);
  assert.deepEqual(read(stamps[4],holes).note,[stamps[4],stamps[5]]);
  assert.deepEqual(read(stamps[0],[]).note,[stamps[0],stamps[5]]);
});

test('a keyboard keeps normal words clear of the left dock without chasing a very long row',()=>{
  const start={x:1018,y:9};
  for(const width of [320,390,430]) {
    const cols=width/9;
    const shift=n=>answerShift(start,{x:(start.x+n)%1024,y:9},1024,cols,82/9);
    assert.equal(shift(6),0);
    assert.ok(width/2+9*(shift(16)-16)>=82-.01);
    assert.ok(shift(88)<=cols*.24);
    assert.equal(answerShift(start,{x:34,y:10},1024,cols),0);
  }
});

test('an aligned answer may be a question itself, or a single letter. Keep one mark and the next opening',t=>{
  for (const phrase of ['응','눈이야?','정말…','응!']) {
    const {write,sample,state}=setup(t);
    const a=write('a',1023,511,'먼지')[0];
    const b=write('b',1023,0,phrase)[0];
    const memory=createReplyMemory(null);
    memory.remember(a.version);
    const packet=sample();
    assert.equal(packet[0].length,/[?…]/.test(phrase)?1:0);
    const marks=traceMarks(state,packet,[],[],memory);
    assert.equal(marks.length,1);
    assert.deepEqual(marks[0].note,[a.version,b.version]);
    write('c',1023,1,'아니');
    assert.equal(sample()[2][0][1],1);
  }
});
test('do not infer a short answer from an adjacent scribble, a drawing or an empty punctuation mark',t=>{
  for(const [a,x,b] of [['먼지',1,'응'],['먼지',0,'?'],['먼지',0,'1'],['나무',0,'네'],['가',0,'네']]) {
    const {write,sample}=setup(t);
    write('a',0,0,a);
    write('b',x,1,b);
    assert.ok(!sample()?.[2]?.length);
  }
});

test('a returning reader sees all of a short reply even when the cue has no room',t=>{
  for (const [first,n] of [['안녕',2],['올 거야?',2],['저녁에?',3]]) {
    const {write,sample,state}=setup(t);
    const start=write('a',1021,0,first)[0];
    if (n===3) write('b',1021,1,'응');
    const end=write('c',1021,n-1,'아홉 시쯤에 갈게')[0];
    const memo=createReplyMemory();
    memo.remember(start.version);
    const data=sample();
    const marks=(holes=[],people=[])=>traceMarks(state,data,people,holes,memo);
    const note=rows=>rows.find(m=>m.note)?.note;
    const room=[start.version,end.version];
    assert.deepEqual(note(marks()),room);
    state.camera.x=-37;
    const crowd=Array.from({length:3},(_,i)=>({x:10,y:10+i*60}));
    assert.ok(marks([],crowd).some(m=>m.paired && !m.edge));
    assert.equal(note(marks([],crowd)),undefined,'no arrow is not proof of a read');
    state.camera.x=-18;
    const top=(11+n-1)*26;
    const box={left:190,right:205,top,bottom:top+26};
    assert.equal(note(marks([box])),undefined,'covered middle');
    assert.deepEqual(note(marks()),room);
  }
});

test('a very long row requires a legible start rather than an impossible fit',t=>{
  const {state,write,sample}=setup(t);
  const a=write('a',0,0,'언제?')[0];
  const b=write('b',0,1,'아침 일찍 출발해서 가다가 잠깐 바다도 들렀다가 갈게')[0];
  state.size.width=320;
  const memo=createReplyMemory();
  memo.remember(a.version);
  const notice=()=>traceMarks(state,sample(),[],[],memo).find(m=>m.note)?.note;
  state.camera.x=-29;
  assert.equal(notice(),undefined);
  state.camera.x=-9;
  assert.deepEqual(notice(),[a.version,b.version]);
});

test('a bot label cannot swallow the last direction at the top or bottom of the page',t=>{
  const {write,state,index}=setup(t);
  write('gm',1017,509,'봇·오늘의 행운은…','invitation');
  const reply=write('a',1,510,'잠깐의 햇살')[0];
  const visitor={horizon:true,peer:{id:'visitor',x:0,y:0}};
  const data=()=>index.sample(new Map())(visitor,state.regions.chunks,true);
  const dots=holes=>traceMarks(state,data(),[],holes);
  assert.equal(data()[4][0][2],reply.version);
  for(const y of [2,842,853]) {
    state.camera.y=510.5-y/26;
    const turn=dots([]).find(m=>m.cut);
    assert.ok(turn,'at '+y+' '+JSON.stringify(dots([])));
    assert.equal(turn.edge,true);
    assert.equal(Math.sign(Math.sin(turn.angle)),Math.sign(y-422));
    assert.equal(!!dots([{left:0,right:390,top:0,bottom:844}]).find(m=>m.cut),false);
    assert.ok(!dots([]).some(m=>m.note));
  }
  state.camera.y=510.5;
  const dock={left:245,right:306,top:60,bottom:205};
  const under=dots([dock]).find(m=>m.cut);
  assert.ok(under.angle<0 && Math.cos(under.angle)>.5);
  state.camera.y=500;
  assert.equal(dots([]).some(m=>m.cut),false);
  write('b',1,511,'산책 중이야');
  state.camera.x=-34;
  state.camera.y=511.5-850/26;
  const corner=dots([]).find(m=>m.cut);
  assert.ok(corner?.paired && corner.angle>0 && corner.angle<Math.PI/2);
});
