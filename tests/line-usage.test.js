import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { World } from '../server/world.js';
import { TraceIndex } from '../server/traces.js';
import { noteLines, notePick } from '../server/line-usage.js';
import { createTextworld } from '../server/index.js';
import { chunksIn } from '../shared/regions.js';
import { WIRE_VERSION } from '../shared/wire.js';
import { USAGE_SAMPLE } from '../server/usage-patterns.js';
import { usageReport } from '../scripts/usage-report.mjs';
import { connect } from './ws-client.js';

test('a gap over the resident is not a human reply and departing and distant hands are not counted as live',t=>{
  const w=new World({width:1024,height:512});
  t.after(()=>w.close());
  const put=(y,author,text,source='input')=>w.applyWrite({author,id:author+':'+source+':'+w.seq,x:12,y,text,epoch:w.epoch}).cells[0];
  const chunks=chunksIn({x:7,y:3,cols:28,rows:20},w.width,w.height);
  const intro=put(9,'a','안녕'),bot=put(10,'resident','봇·안녕, 누가?','invitation:reply:4:13');
  const b=put(11,'b','파도');
  const p=c=>[c.x,c.y,c.version];
  const flags={};
  const live=new Map([['a',{peer:{id:'a',x:11,y:9}}]]);
  const lines=[[[p(bot),p(bot),p(b),1,p(intro)],[p(intro),p(intro),p(b),0]],[],[[[p(intro),p(b)],0,0]]];
  noteLines(w,lines,'b',live,chunks,flags);
  assert.deepEqual(flags,{resident:true});
  put(12,'c','도시');
  put(13,'d','시계');
  put(14,'e','계절');
  const packet=new TraceIndex(w).sample()({peer:{x:12,y:10,id:'speaker'},horizon:true},chunks);
  const view=id=>{
    const flags={};
    noteLines(w,packet,id,live,chunks,flags);
    return flags;
  };
  assert.deepEqual(view('c'),{joined:true});
  assert.deepEqual(view('d'),{joined:true,third:true});
  assert.deepEqual(view('e'),{joined:true});
  live.set('b',{peer:{id:'b',x:715,y:47}});
  assert.deepEqual(view('c'),{joined:true});
  live.get('b').peer={id:'b',x:11,y:12};
  assert.deepEqual(view('c'),{joined:true,live:true});
});

test('a WebSocket A-B-A-C, a resident reply, a silent reader and a solo writer yield closed aggregate flags only',async t=>{
  const app=createTextworld({storagePath:':memory:',gmToken:'',metricsToken:'fixture'});
  t.after(()=>app.close());
  const {port}=await app.listen(0,'127.0.0.1');
  const participants=[];
  async function open(_,index){
    const c=connect('ws://127.0.0.1:'+port+'/ws');
    await c.next(m=>m.type==='snapshot');
    participants[index]=c;
    c.send({type:'hello',horizon:true,wireVersion:WIRE_VERSION});
    let sequence=0;
    const action=async a=>{
      c.send({type:'input',epoch:app.world.epoch,id:'act'+(++sequence),sequence,action:a});
      await c.next(m=>m.type==='ack' && m.inputSequence===sequence);
    };
    return async (x,y,text)=>{
      await action({kind:'goto',x,y});
      if(text)await action({kind:'type',text});
    };
  }
  const [a,b,c,r,d,s]=await Promise.all(Array.from({length:6},open));
  await a(80,60,'어디서 만나요?');
  await b(80,61,'돌다리');
  await a(80,62,'거기서 봐요');
  await c(80,63,'같이 가요');
  await r(84,64);
  const w=app.world;
  w.applyWrite({x:270,y:69,text:'봇·다음 역은…',author:'gm',id:'gm:invitation:1',epoch:w.epoch});
  await d(270,70,'은행나무역');
  await s(492,179,'문득 혼자');
  await Promise.all(participants.slice(0,4).map(p=>p.next(m=>Array.isArray(m) && m[0]==='horizon' && m[4]?.[2]?.some(([rows])=>rows.length===4),0,4200)));
  // Additional pulses and actions in the same session must not count twice.
  await b(81,67);
  await delay(1050);
  await Promise.all(participants.map(async c=>{const done=once(c.socket,'close');c.socket.close(1000);await done;}));
  await delay(80);
  const m=app.measurements;
  m.record(USAGE_SAMPLE);
  m.flush();
  const rows=m.read({period:86400});
  const totals=usageReport(rows,{period:86400,since:0,before:Date.now()}).totals;
  assert.equal(totals.length,1);
  const result=totals[0].sources.public_ws.lines;
  assert.deepEqual(result,{writers:5,joined:3,live:3,again:1,third:1,resident:1});
  // Every stroke was made by navigating to an address. None picked a dot.
  assert.deepEqual(totals[0].sources.public_ws.picks,{writers:5,visitor:0,resident:0});
  const earlier=rows.filter(r=>!r.metric.includes('.picks.'));
  const legacy=usageReport(earlier,{period:86400,since:0,before:Date.now()}).totals[0].sources.public_ws;
  assert.deepEqual(legacy.lines,result);
  assert.equal(legacy.picks,null);
  const raw=JSON.stringify(rows);
  for(const str of ['은행나무역','문득 혼자','돌다리',...participants.map(c=>c.state.selfId)])assert.ok(!raw.includes(str));
  const old=rows.filter(row=>!row.metric.includes('.lines.'));
  assert.equal(usageReport(old,{period:86400,since:0,before:Date.now()}).totals[0].sources.public_ws.lines,null);
});

test('only ink at the chosen caret under a surviving start counts, across both wraps',t=>{
  const w=new World({width:128,height:64});
  t.after(()=>w.close());
  const at={x:127,y:0};
  const put=(y,author,text,source='input')=>w.applyWrite({author,id:author+':'+source+':'+w.seq,x:127,y,text,epoch:w.epoch}).cells;
  const [q]=put(63,'a','어디?');
  const picked=(version,cells,here=at)=>{
    const flags={};
    notePick(w,version,here,'b',cells,flags);
    return flags;
  };
  assert.deepEqual(picked(q.version,put(0,'b',' ')),{});
  const ink=put(0,'b','여기');
  assert.deepEqual(picked(q.version,ink),{visitor:true});
  assert.deepEqual(picked(q.version,ink,{x:0,y:0}),{});
  assert.deepEqual(picked(q.version,undefined),{});
  const [self]=put(63,'b','어디?');
  assert.deepEqual(picked(q.version,ink),{});
  assert.deepEqual(picked(self.version,ink),{});
  const [bot]=put(63,'gm','봇·오늘은…','invitation');
  assert.deepEqual(picked(bot.version,ink),{resident:true});
});
