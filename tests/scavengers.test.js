import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World } from '../server/world.js';
import { Scavengers } from '../server/scavengers.js';
import { FeedingGrounds, allowance, appetite, chance, edible, nextBite, pantry } from '../server/scavenger-food.js';
import { attachWeathering } from '../server/weathering/runtime.js';

function setup(t,{preview=false,empty=false}={}) {
  let now=120000;
  const world=new World({width:128,height:64,now:()=>now});
  t.after(()=>world.close());
  attachWeathering(world);
  const peer={x:0,y:12};
  const write=(x,y,text)=>world.applyWrite({x,y,text,author:'one',id:'word-'+world.seq,epoch:world.epoch});
  if (!empty) for (let i=0;i<3;i++) write(119,9+3*i,'바람이불어오는곳으로가자');
  now+=80000;
  const events=[];
  const v=new Scavengers(world,{random:()=>0,send:(socket,m)=>events.push({...m,socket})});
  const actor=()=>({peer:{...peer},source:'public_ws',horizon:true,socket:{readyState:1},observer:{view:{cols:64,rows:32}}});
  const a=actor();
  const rect={x:111,y:4,cols:36,rows:20};
  const sight=(who=a,extra={})=>v.receive(who,{type:'sight',rect,practice:preview,epoch:world.epoch,...extra});
  const tick=(ms=0,actors=[a])=>{now+=ms;for (const e of actors) sight(e);v.tick();};
  const trip=()=>[...v.trips][0];
  const reply=(data,who=a)=>v.receive(who,{type:'witness',epoch:world.epoch,id:trip().id,...data});
  function start(people=[a]) {
    tick(0,people);tick(15000,people);
    assert.equal(trip().phase,'prepare');
    for (const who of people) reply({ready:true},who);
    tick(80,people);assert.equal(trip().phase,'rise');
    for (const who of people) reply({seen:true},who);
    tick(2200,people);assert.equal(trip().phase,'rest');
    tick(trip().nextMeal-now,people);assert.equal(trip().phase,'seek');
    tick(trip().due-now-250,people);
    assert.ok(trip().check);return trip();
  }
  return {world,v,a,actor,sight,tick,trip,reply,start,write,events,rect};
}

test('no opportunity without an active public map and ripe ink',t=>{
  const f=setup(t,{empty:true});
  const {v,world,a}=f;
  f.tick(50000,[]);assert.equal(v.trips.size,0);
  for (const source of ['agent_api','gm','playtest']) f.sight({...a,source});
  assert.equal(v.eyes.size,0);
  f.write(123,12,'이십여명이함께여기를바라봅니다');
  f.tick();f.tick(60000);assert.equal(v.trips.size,0);
  f.tick(5000);assert.equal(v.trips.size,1);
  assert.equal(world.ink,30);
});

test('an unanswered request never retires a glyph, including after a stalled tick',t=>{
  const f=setup(t), trip=f.start(), ink=f.world.ink;
  f.reply({check:'unrelated'});
  f.tick(700);assert.equal(f.world.ink,ink);
  assert.equal(trip.phase,'rest');
  f.tick(trip.nextMeal-f.world.now());assert.equal(trip.phase,'seek');
  f.tick(8000);assert.equal(f.world.ink,ink);
});

test('a proof is specific to the active eye, bite, epoch and foreground rectangle',t=>{
  const f=setup(t),trip=f.start(),ink=f.world.ink;
  const check=trip.check;
  f.reply({check},{...f.a});
  f.reply({check,epoch:0});
  assert.equal(f.v.eyes.get(f.a).proof,undefined);
  f.reply({check});assert.ok(f.v.eyes.get(f.a).proof);
  f.sight(f.a,{rect:null});
  f.tick(250,[]);assert.equal(f.world.ink,ink);assert.equal(f.v.trips.size,0);
  f.sight();f.tick(5000);assert.equal(f.v.trips.size,0);
});

test('confirmed meal erases the whole character, counts once, and respects the site rest and the observer rest',t=>{
  const f=setup(t),trip=f.start(),w=f.world,ink=w.ink;
  const c=trip.targets[0],check=trip.check;
  f.reply({check});f.reply({check});
  f.tick(250);
  assert.equal(w.ink,ink-2);assert.equal(w.getCell(c.x,c.y).text,'');assert.equal(w.getCell(c.x+1,c.y).text,'');
  assert.equal(w.db.prepare("SELECT count(*) AS n FROM history WHERE reason='scavenger'").get().n,2);
  assert.equal(w.db.prepare('SELECT eaten FROM scavenger_meals').get().eaten,1);
  assert.equal(w.weathering.policy.at(c.x,c.y),undefined);
  f.reply({check});f.tick(1200);f.tick(3700);assert.equal(w.ink,ink-2);
  f.v.drop(f.a);f.tick(10,[]);
  const other=f.actor();f.tick(0,[other]);f.tick(30000,[other]);assert.equal(f.v.trips.size,0);
  f.tick(800000);assert.equal(f.v.trips.size,0);
  f.tick(1000,[other]);assert.equal(f.v.trips.size,1);
});

test('real edits, a writer stepping in, a broken connection and a changing map cancel even a valid check',async t=>{
  for (const mode of ['rewrite','typing','socket','epoch','resize','stale']) await t.test(mode,t=>{
    const f=setup(t),trip=f.start(),c=trip.targets[0],w=f.world;
    f.reply({check:trip.check});
    if (mode==='rewrite') f.write(c.x,c.y,'봄');
    if (mode==='typing') { f.a.peer.y=c.y;f.sight(f.a,{writing:true}); }
    if (mode==='socket') f.a.socket.readyState=3;
    if (mode==='epoch') w.resize(130,66,[]);
    if (mode==='resize') w.resizeJob={};
    const before=w.ink;
    f.tick(mode==='stale'?510:250,[]);
    assert.equal(w.ink,before);
    if (mode==='rewrite') assert.equal(w.getCell(c.x,c.y).text,'봄');
    if (mode==='resize') w.resizeJob=null;
  });
});

test('two people share one visit and a second independent heart drives it underground',t=>{
  const f=setup(t),b=f.actor(),trip=f.start([f.a,b]),ink=f.world.ink;
  assert.equal(f.v.trips.size,1);assert.equal(trip.viewers.size,2);
  f.reply({check:trip.check},b);
  f.v.heart(f.a);assert.equal(trip.phase,'shock');
  f.tick(300,[f.a,b]);assert.equal(f.world.ink,ink);
  f.v.heart(b);assert.equal(trip.phase,'escape');
  f.tick(2400);assert.equal(f.v.trips.size,0);assert.equal(f.world.ink,ink);
});

test('a guided button shot interrupts only the selected scene with a local launch point',t=>{
  const f=setup(t),b=f.actor(),trip=f.start([f.a,b]),ink=f.world.ink;
  f.reply({check:trip.check});
  for(const id of [null,'',{},'other']) f.v.heart(f.a,id);
  f.v.heart(f.actor(),trip.id);
  assert.equal(trip.phase,'seek');assert.equal(trip.hits.length,0);
  f.v.heart(f.a,trip.id);
  const reactions=f.events.filter(e=>e.phase==='shock');
  assert.equal(reactions.length,2);
  assert.equal(reactions.find(e=>e.socket===f.a.socket).fromButton,true);
  const other=reactions.find(e=>e.socket===b.socket);
  assert.equal(other.fromButton,undefined);
  assert.deepEqual(other.source,{...f.a.peer,width:1});
  assert.equal(trip.check,null);
  f.tick(400,[f.a,b]);assert.equal(f.world.ink,ink);
  f.v.heart(b);assert.equal(trip.phase,'escape');
  assert.ok(f.events.at(-1).source);assert.equal(f.events.at(-1).fromButton,undefined);
});

test('silk, bloom and lens react to guided hearts without changing the world in rehearsal',t=>{
  for(const pinned of ['silk','bloom','lens']){
    const f=setup(t,{preview:true});
    f.sight(f.a,{pinned});
    const trip=f.start(),seq=f.world.seq;
    assert.equal(trip.kind,pinned);
    for(let i=0;i<3;i++){
      f.v.heart(f.a,trip.id);
      assert.equal(trip.phase,i===2?'escape':'shock');
      f.tick(850);
    }
    assert.equal(f.world.seq,seq);
    assert.equal(f.v.grounds.rows.length,0);
  }
});

test('the third heart in five seconds works solo, and an old heart falls out',t=>{
  const f=setup(t),trip=f.start();
  f.v.heart(f.a);f.tick(5100);
  for (let i=0;i<2;i++) {f.v.heart(f.a);f.tick(820);assert.equal(trip.phase,'shock');}
  f.v.heart(f.a);assert.equal(trip.phase,'escape');
});

test('even the smallest meal has a full visit, a first look, and a walk without bites at the end',t=>{
  for (const [pinned,duration] of [['silk',45000],['bloom',40000],['lens',60000]]) {
    const f=setup(t,{preview:true});
    f.sight(f.a,{pinned});
    const trip=f.start(),born=trip.born,now=()=>f.world.now();
    assert.ok(now()-born>=5400);
    assert.equal(trip.left,4);
    let lastBite,walked=false,leave;
    while(f.v.trips.size && now()-born<duration+1000) {
      if (trip.check) f.reply({check:trip.check});
      if (trip.phase==='seek') lastBite=now();
      if (trip.phase==='leave') leave??=now();
      if (trip.phase==='roam') {
        assert.equal(trip.check,null);
        assert.deepEqual(trip.targets,[]);
        assert.notDeepEqual(trip.from,trip.to);
        if (!trip.left) walked=true;
      }
      f.tick(80);
    }
    assert.equal(trip.left,0);
    assert.equal(trip.missing.length,4);
    assert.ok(walked);
    assert.ok(leave-lastBite>=6600);
    assert.ok(now()-born>=duration && now()-born<=duration+160);
    assert.equal(f.v.trips.size,0);
  }
});

test('an empty pantry does not end the encounter or prevent late rescue',t=>{
  const f=setup(t),trip=f.start(),ink=f.world.ink;
  trip.choices=[];
  for (let i=0;i<200;i++) f.tick(100);
  assert.ok(['rest','roam'].includes(trip.phase));
  assert.equal(f.world.ink,ink);
  for (let i=0;i<3;i++) { f.v.heart(f.a,trip.id); f.tick(900); }
  assert.equal(trip.phase,'escape');
  f.tick(1600);
  assert.equal(f.v.trips.size,0);
});

test('meal sizes can be bolder where stock allows, with the same daily ceiling',()=>{
  const roll=(r,v)=>{const dice=[r,v];return appetite(()=>dice.shift());};
  const ranges=[[0,4,7],[.2,9,14],[.85,16,22]];
  for (const [r,min,max] of ranges) {
    assert.equal(roll(r,0),min);
    assert.equal(roll(r,.9999),max);
  }
  assert.equal(allowance(48,48,0),16);
  assert.equal(allowance(32,48,16),3);
  assert.equal(allowance(29,48,19),0);
});

test('rehearsal exercises the same receipts but cannot affect any glyph or participate in a real meal',t=>{
  const f=setup(t,{preview:true}),t1=f.start(),seq=f.world.seq;
  const ordinary=f.actor();
  f.sight(ordinary,{practice:false});
  f.sight(f.a,{practice:false});
  f.reply({check:t1.check});f.tick(250);
  assert.ok(t1.missing.length);assert.ok(!f.v.eyes.get(ordinary).trip);
  assert.equal(f.world.seq,seq);assert.equal(f.v.grounds.rows.length,0);
  assert.equal(f.a.sawAt,undefined);
});

test('an empty rehearsal draws disposable samples and leaves the map empty',t=>{
  const f=setup(t,{preview:true,empty:true}),trip=f.start();
  assert.ok(trip.targets[0].sample);
  f.reply({check:trip.check});f.tick(250);
  assert.equal(f.world.ink,0);assert.equal(f.world.seq,0);assert.ok(trip.missing.length);
});

test('a connected paper strip can cross the torus seam, while a half-visible or malformed span is inedible',t=>{
  const f=setup(t,{empty:true}),w=f.world;
  f.write(127,12,'봄길흙');f.tick(66000);
  const eye=f.v.eyes.get(f.a);
  const food=()=>pantry(w,{center:f.a.peer,used:0,peak:0},[eye],[],w.now()).choices;
  assert.equal(food().length,3);
  const trip={kind:'bloom',left:4,choices:food(),to:f.a.peer};
  const meal=nextBite(w,trip,[eye],[],w.now(),()=>0);
  assert.deepEqual(meal.map(c=>c.x),[127,1]);
  f.sight(f.a,{rect:{x:123,y:10,cols:5,rows:4}});
  assert.equal(food().length,0);
  w.getCell(0,12).version++;
  assert.equal(edible(w,meal[0],w.now(),[]),false);
});

test('site budget follows the chart across restart and expires after a rolling day',t=>{
  const path=mkdtempSync(join(tmpdir(),'scavenger-'));
  t.after(()=>rmSync(path,{force:true,recursive:true}));
  let time=123456;
  const opts={storagePath:join(path,'world.db'),now:()=>time};
  let w=new World(opts),g=new FeedingGrounds(w);
  const row=g.open('first',{x:127,y:11},48,time);
  g.debit(row,12);w.close();
  w=new World(opts);t.after(()=>w.close());g=new FeedingGrounds(w);
  assert.equal(g.site({x:1,y:11},time),null);
  time+=720000;
  const s=g.site({x:1,y:11},time);
  assert.equal(allowance(36,s.peak,s.used),7);
  w.resize(130,68,[]);
  assert.equal(g.site({x:1,y:11},time).used,12);
  time+=86400000;assert.equal(g.site({x:1,y:11},time).used,0);
  assert.equal(w.db.prepare('SELECT count(*) n FROM scavenger_meals').get().n,0);
});

test('a pulse uses the agreed independent time hazard and never exceeds either cap',()=>{
  assert.ok(Math.abs(1-(1-chance(true))**171-.50958)<.001);
  assert.ok(Math.abs(1-(1-chance(false))**171-.0852)<.001);
  for(let start=1;start<=180;start++) {
    let eaten=0;
    for(let i=0;i<30;i++) {
      const a=allowance(start-eaten,start,eaten);
      assert.ok(a>=0 && a*3<=start-eaten && a+eaten<=.4*start);
      if(a<3)break;
      eaten+=a;
    }
  }
});

test('separate casts can rehearse on the same patch and a matching pair shares one scene',t=>{
  const f=setup(t,{preview:true}), pair=f.actor(),lens=f.actor(),rotation=f.actor();
  f.sight(f.a,{pinned:'bloom'});f.sight(pair,{pinned:'bloom'});
  f.sight(lens,{pinned:'lens'});f.sight(rotation);
  f.tick(2000,[f.a,pair,lens,rotation]);
  const scene=a=>f.v.eyes.get(a).trip;
  assert.equal(f.v.trips.size,3);
  assert.equal(scene(f.a),scene(pair));
  assert.equal(scene(lens).kind,'lens');
  assert.equal(scene(rotation).kind,'silk');
  assert.equal(scene(f.a).viewers.size,2);
});

test('one-shot observation waits for genuine ink and does not share a loop',t=>{
  const f=setup(t,{preview:true,empty:true}),loop=f.actor();
  f.sight(f.a,{once:true});f.sight(loop);
  f.tick(2000,[f.a,loop]);
  assert.ok(f.v.eyes.get(loop).trip);assert.ok(!f.v.eyes.get(f.a).trip);
  f.tick(9000);assert.equal(f.v.trips.size,0);
  f.write(126,10,'갈가마귀');f.tick(70000);
  assert.equal(f.trip().samples.length,0);assert.equal(f.trip().once,true);
});

test('a covering control can revoke a presented frame during the final fraction of a bite',t=>{
  const f=setup(t),trip=f.start(),before=f.world.ink;
  f.reply({check:trip.check});
  f.reply({withdraw:'another'});
  assert.equal(f.v.eyes.get(f.a).proof.check,trip.check);
  f.reply({withdraw:trip.check});f.tick(250);
  assert.equal(f.world.ink,before);
});

test('nearby readers get a direction for a witnessed appearance but no deletion rights',t=>{
  const f=setup(t),trip=f.start(),other=f.actor(),practice=f.actor();
  const side={x:23,y:5,cols:32,rows:19};
  other.peer.x=practice.peer.x=38;
  const report=()=>{
    f.sight(other,{rect:side});f.sight(practice,{rect:side,practice:true});
    f.tick(80);
  };
  const signs=a=>f.events.filter(m=>m.socket===a.socket && m.type==='visitor-bearings');
  report();report();
  assert.equal(signs(other).length,1);
  assert.deepEqual(signs(other)[0].points,[{x:trip.to.x,y:trip.to.y,width:2}]);
  assert.equal(signs(f.a).length,0);assert.equal(signs(practice).length,0);
  f.v.heart(other,trip.id);
  assert.equal(trip.phase,'seek');
  f.reply({check:trip.check},other);
  assert.equal(f.v.eyes.get(other).proof,undefined);
  for(let i=0;i<3;i++)f.v.heart(f.a,trip.id);
  report();
  assert.deepEqual(signs(other).at(-1).points,[]);
});

test('panning away cancels a proven bite, shows a sign and permits returning to the same visitor',t=>{
  const f=setup(t),trip=f.start(),ink=f.world.ink;
  f.reply({check:trip.check});
  const pan=ms=>{
    f.a.peer.x=32;
    f.sight(f.a,{rect:{x:18,y:3,cols:32,rows:20}});
    f.tick(ms,[]);
  };
  pan(250);pan(3700);pan(3900);
  assert.equal(trip.phase,'rest');assert.equal(trip.check,null);assert.equal(trip.viewers.size,0);
  assert.equal(f.world.ink,ink);
  const signs=()=>f.events.filter(m=>m.type==='visitor-bearings');
  assert.equal(signs().length,1);
  f.a.peer.x=0;
  f.tick(80);
  assert.equal(f.v.eyes.get(f.a).trip,trip);
  assert.deepEqual(signs().at(-1).points,[]);
  assert.equal(f.v.eyes.get(f.a).proof,undefined);
  f.reply({ready:true});f.reply({seen:true});
  f.tick(800);
  assert.equal(trip.phase,'rest');
  pan(100);pan(3600);pan(3600);pan(2900);
  assert.equal(f.v.trips.size,0);
  assert.deepEqual(signs().at(-1).points,[]);
  assert.equal(f.world.ink,ink);
});

test('a hidden tab or a dropped watcher ends the pan grace immediately',t=>{
  const f=setup(t),trip=f.start();
  f.sight(f.a,{rect:{x:20,y:5,cols:36,rows:18}});
  f.tick(100,[]);
  assert.ok(trip.lostUntil);
  f.sight(f.a,{rect:null});f.tick(80,[]);
  assert.equal(f.v.trips.size,0);
  assert.deepEqual(f.events.at(-1).points,[]);
});

test('an edit crossing a rehearsal mask is detected by the native projection, down to the half-cell',async()=>{
  const { touchesHiddenInk }=await import('../public/local-world.js');
  const w={width:128,height:64};
  const cells=new Map([
    ['127,8',{x:127,y:8,text:'밤',width:2,version:7}],
    ['0,8',{x:0,y:8,text:'',width:0,leadX:127,version:7}]
  ]);
  const covered=(op,version=7)=>touchesHiddenInk(cells,op,w,new Map([['127,8',version]]));
  assert.ok(covered({type:'write',x:126,y:8,text:'응'}));
  assert.ok(covered({type:'write',x:0,y:8,text:'x'}));
  assert.ok(covered({type:'erase',x:0,y:8}));
  assert.ok(covered({type:'write',x:1,y:8,text:'x',clear:[{x:127,y:8}]}));
  assert.equal(covered({type:'write',x:1,y:8,text:'집'}),false);
  assert.equal(covered({type:'write',x:0,y:8,text:'x'},6),false);
  assert.equal(cells.size,2);assert.equal(cells.get('127,8').text,'밤');
});

test('neighbourhood indexing preserves the earliest eligible host even across a map seam',t=>{
  const f=setup(t);let now=12;
  const a=f.actor(),b=f.actor(),c=f.actor(),d=f.actor();
  a.peer.x=17;b.peer.x=105;c.peer.x=126;d.peer.x=81;
  const groups=[];
  f.v.attempt=eyes=>groups.push(eyes.map(e=>e.actor.peer.x));
  f.v.hunt([a,b,c,d].map(actor=>({actor,preview:false})),now,[]);
  assert.deepEqual(groups,[[17,126],[105,81]]);
});
