import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { Invitations, fragments, givesRoom, paperWords } from '../server/invitations.js';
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

test('a short unanswered call in an empty room gets one labelled line with space beneath it',t=>{
  const {invitations,set,put,gm,w}=fixture(t);
  put('안');set(101000);put('녕',3494);
  const a={peer:{x:3496,y:399,id:'a'},settledAt:101000,lastInkAt:101000};
  set(110999);
  assert.equal(invitations.choose([a],area),undefined);
  set(111000);
  const offer=invitations.choose([a],area);
  assert.equal(offer.spot.x,3492);
  assert.equal(offer.spot.y,400);
  assert.ok(offer.spot.text.startsWith('봇·안녕'));
  let end;
  assert.ok(invitations.leave(gm,offer,r=>{end=r.cells.find(terminal);},assert.fail));
  assert.equal(w.getCell(3494,399).text,'녕');
  assert.equal(w.getCell(3492,401),undefined);
  assert.equal(readTrace(w,end).reply,null);
  w.applyWrite({author:'b',id:'b:input:1',x:3492,y:401,text:'은하수역',epoch:w.epoch});
  assert.equal(readTrace(w,end).reply.author,'b');
  set(1250000);
  assert.equal(invitations.choose([a],area),undefined);
});

test('other voices, new typing, changed cells, movements and words inside sentences never solicit a bot',t=>{
  const cases=['안녕하','안녕하세요 친구','안녕 세계','하이킹','도시에 누가','하늘','편지에 안녕','저기 안녕'];
  for (const s of [...cases,'안녕하세요!','여기 누구 있어요?','ㅎㅇ','hi','여기 사람 있나요','반가워요']) {
    const {put,invitations,set,w,gm}=fixture(t);
    put(s);
    const a={peer:{...writePlan(s,3492,399,w).cursor,id:'a'},lastInkAt:100000,settledAt:100000};
    set(111000);
    assert.equal(invitations.choose([a,reader(3440,382)],area),undefined);
    set(118000);
    assert.equal(invitations.choose([{...a,settledAt:102000}],area),undefined);
    const offer=invitations.choose([a],area);
    assert.equal(!!offer,!cases.includes(s),s);
    if (offer) {
      w.applyWrite({text:'반가워',x:3492,y:401,id:'b:input:1',author:'b',epoch:w.epoch});
      assert.equal(invitations.leave(gm,offer,assert.fail,assert.fail),false);
    }
  }
});

test('room under a greeting is left alone if it would cover an old space or a third line',t=>{
  const {put,invitations,set}=fixture(t);
  put(' ',3494,401);
  set(220000);put('안녕');
  set(235000);
  const a={peer:{x:3496,y:399,id:'a'},lastInkAt:220000,settledAt:220000};
  assert.equal(invitations.choose([a],area),undefined);
  set(265000);
  assert.equal(invitations.choose([a],area),undefined);
});

test('leave a reader with a human clue more time without postponing a greeting forever', t=>{
  const {invitations,set}=fixture(t);
  const a={...reader(),sawOtherInkAt:9200};
  set(9500);
  assert.equal(invitations.choose([a],area),undefined);
  a.sawOtherInkAt=21900;
  set(22000);
  assert.ok(invitations.choose([a],area));
  const b={...reader(),settledAt:30000,sawOtherInkAt:35500};
  set(39000);
  assert.ok(invitations.choose([b],area));
});

test('a resident may hang a short word in place of a question, never on the reader',t=>{
  const {w,gm,invitations,put}=fixture(t);
  invitations.random=()=>.85;
  const a=reader(), first=invitations.choose([a],area);
  assert.equal(first.spot.text,'봇·처마 밑\n소\n나\n기\n');
  assert.equal(first.spot.y,a.peer.y-4);
  put(' ',first.spot.x+5,first.spot.y+2);
  assert.equal(invitations.leave(gm,first,assert.fail,assert.fail),false);
  assert.equal(w.seq,1);
  const b=reader(3492,451);
  const spot=invitations.choose([b],area);
  let cells;
  assert.equal(invitations.leave(gm,spot,r=>{cells=r.cells;},assert.fail),true);
  assert.equal(gm.peer.y,b.peer.y);
  assert.ok(cells.length<=21 && cells.every(c=>c.y<b.peer.y && c.group.startsWith('gm:invitation:verse:')));
  assert.equal(w.getCell(b.peer.x,b.peer.y),undefined);
  assert.equal(w.weathering.policy.at(cells[0].x,cells[0].y).source,'automatic');
});
test('an existing human lead, a crowded sheet, or a territorial edge can rule out the hanging word',t=>{
  const {invitations}=fixture(t);
  invitations.random=()=>.97;
  assert.ok(!invitations.choose([{...reader(),sawOtherInkAt:65000}],area)?.spot.label);
  assert.ok(!invitations.choose([reader(3492,385)],area)?.spot.label);
  assert.equal(invitations.choose([reader(),reader(3510,430)],area),undefined);
});

test('a lone picture can lead into a sentence, only while its author waits in quiet',t=>{
  for(const word of ['나무','집','꽃','물','길','나무 집','우리 집','나는 꽃','집에','꽃!','길이']) {
    const {invitations,w,gm,set,put}=fixture(t);
    const a={peer:{...put(word).cursor,id:'a'},lastInkAt:100000,lastInkSequence:w.seq,settledAt:100000};
    const single=['나무','집','꽃','물','길'].includes(word);
    set(109999);
    assert.ok(!invitations.choose([a],area));
    set(110000);
    assert.ok(!invitations.choose([a,reader(3500,405)],area));
    set(117000);
    assert.ok(!invitations.choose([{...a,sawOtherInkAt:104000}],area));
    const offer=invitations.choose([a],area);
    assert.equal(!!offer,single,word);
    if (!single)continue;
    for(const line of offer.call.story) {
      assert.ok(line.startsWith('봇·'));
      assert.ok(writePlan(line,0,0,w).cursor.x<=21);
    }
    assert.equal(offer.spot.y,400);
    assert.equal(offer.spot.x,3492);
    a.sawOtherInkAt=116000;
    assert.equal(invitations.leave(gm,offer,assert.fail,assert.fail),false);
    assert.equal(w.seq,1);
  }
});

test('even an older line immediately above keeps an isolated drawing quiet',t=>{
  const {invitations,w,set,put}=fixture(t);
  w.applyWrite({author:'b',id:'b:input:0',text:'첫 손',x:3492,y:398,epoch:w.epoch});
  set(190000);
  const a={peer:{...put('나무').cursor,id:'a'},lastInkAt:190000,settledAt:190000};
  set(201000);
  assert.ok(!invitations.choose([a],area));
});

test('two quiet readers can find a word together only after both have had the floor',t=>{
  const {invitations,gm,set,w}=fixture(t);
  const top={...reader(),horizon:true,settledAt:1000};
  const bottom={...reader(3498,401),horizon:true,settledAt:0};
  set(14999);
  assert.equal(invitations.choose([bottom,top],area),undefined);
  set(22000);
  const found=invitations.choose([bottom,top],area);
  assert.equal(found.best,top);
  assert.equal(found.other,bottom);
  assert.equal(found.spot.text,paperWords[0]+'\n');
  assert.ok(found.spot.label);
  assert.ok(invitations.leave(gm,found,()=>{},assert.fail));
  for(const p of [top,bottom]) {
    assert.equal(w.getCell(p.peer.x,p.peer.y),undefined);
    assert.ok(invitations.met.has(p));
  }
  set(1100000);
  assert.equal(invitations.choose([bottom],area),undefined);
  assert.equal(invitations.choose([top],area),undefined);
});
test('no resident joins when writing has started, a clue exists, the hands are far apart or another neighbour is present',t=>{
  for(const kind of ['moving','wrote','ink','visitor','saw','far','closed','outside','third','away','manual']) {
    const {invitations,set,put}=fixture(t);
    const a={...reader(),horizon:true};
    const b={...reader(3493,400),horizon:true};
    set(90000);
    const pair=[a,b];
    if(kind==='moving') b.settledAt=89000;
    if(kind==='wrote') a.lastInkAt=500;
    if(kind==='ink') put('길 잃었니?',3470,395);
    if(kind==='visitor')invitations.met.add(b);
    if(kind==='saw')b.sawOtherInkAt=84000;
    if(kind==='far')b.peer.x+=10;
    if(kind==='closed')b.closed=true;
    if(kind==='outside'){a.peer.x=3464;b.peer.x=3463;}
    if(kind==='third')pair.push({...reader(3520),horizon:true});
    if(kind==='away')pair.push({...reader(b.peer.x+72),horizon:true});
    if(kind==='manual')b.horizon=false;
    assert.equal(invitations.choose(pair,area),undefined,kind);
  }
});
test('both hands and all three rows are rechecked immediately before the shared invitation',t=>{
  for(const kind of ['leave','write','new ink','space']) {
    const {invitations,gm,put}=fixture(t);
    const a={...reader(),horizon:true},b={...reader(3493,401),horizon:true};
    const offer=invitations.choose([a,b],area);
    assert.ok(offer?.other);
    if(kind==='leave')b.detached=true;
    if(kind==='write')b.lastInkAt=100000;
    if(kind==='new ink')put('괜찮아',a.peer.x+8,a.peer.y);
    if(kind==='space')put(' ',offer.spot.x+8,offer.spot.y+1);
    assert.equal(invitations.leave(gm,offer,assert.fail,assert.fail),false,kind);
  }
});

test('a pair leaves an older row intact and finds spare paper below both cursors, waiting until the ink is old',t=>{
  const {invitations,w,gm,put,set}=fixture(t);
  const people=[reader(3492,398),reader(3492,400)].map(a=>({...a,horizon:true}));
  const old=[...put('꽃 집 나무',3483,396).cells,...put('나무 꽃 집',3483,399).cells];
  assert.ok(!invitations.choose(people,area));
  set(3700000);
  const offer=invitations.choose(people,area);
  assert.ok(offer?.spot.y>401);
  assert.ok(invitations.leave(gm,offer,()=>{},assert.fail));
  for (const c of old) assert.equal(w.getCell(c.x,c.y).version,c.version);
});
