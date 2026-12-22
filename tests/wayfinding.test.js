import test from 'node:test';
import assert from 'node:assert/strict';
import { project, edgePosition, groupBearings, offscreenPeople, meetingDecay, nearScale } from '../public/wayfinding.js';
import { horizonPackets } from '../server/horizon.js';
import { chunkOf } from '../shared/regions.js';

const world = { width: 4096, height: 2048, epoch: 42 };
const size = { width: 390, height: 844 }, cell = { width: 9, height: 26 };
const camera = { x: .5 - 195/9, y: .5 - 422/26 };

test('screen bearings wrap diagonally, respect the character aspect and suppress visible cursors', () => {
  const near = project({ x: 4095, y: 2047 }, world, camera, cell, size);
  assert.ok(Math.abs(near.dx + 9) < 1e-8 && Math.abs(near.dy + 26) < 1e-8);
  assert.equal(near.inside, true);
  const far = project({ x: 40, y: 2028 }, world, camera, cell, size);
  assert.ok(far.dx > 0 && far.dy < 0 && !far.inside);
  const groups = groupBearings([near, far], size);
  assert.equal(groups.length, 1);
  assert.ok(groups[0].x > 350 && groups[0].y < 220);
});

test('merge across sector boundaries including minus pi, retain the nearer bearing and the total', () => {
  const points = [{ dx: -610, dy: 12, count: 7 }, { dx: -230, dy: -15 }, { dx: -900, dy: 132 }, { dx: 260, dy: 0 }];
  const groups = groupBearings(points, size);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 9);
  assert.equal(groups[0].dy, -15);
  assert.equal(groups[1].count, 1);
  const crowd = Array.from({ length: 1000 }, (_, i) => ({ dx: Math.cos(i) * 760, dy: Math.sin(i) * 760 }));
  const shown = groupBearings(crowd, size);
  assert.equal(shown.reduce((n, p) => n + p.count, 0), 1000);
  assert.ok(shown.length <= 24);
});

test('clip rays before the HUD, including when the keyboard shortens the map', () => {
  const holes = [{ left: 328, top: 14, right: 376, bottom: 210 }];
  for (const height of [260, 400, 844]) for (let i = 0; i < 720; i++) {
    const p = edgePosition({ dx: Math.cos(i), dy: Math.sin(i) }, { width: 390, height }, holes);
    assert.ok(p.x <= 373.01 && p.y <= height - 16.99 && p.x >= 16.99 && p.y >= 16.99);
    assert.ok(p.x <= 311.01 || p.y >= 226.99);
  }
});

test('subscribed chunks replace the coarse signal instantly and do not point at self or agents', () => {
  const index = chunkOf(70, 0, world.width);
  const me = { id: 'me', x: 80, y: 1 }, robot = { ...me, id: 'gm' }, peer = { ...me, id: 'p' };
  const state = { world, camera, cell, size, peers: new Map([['me', me], ['gm', robot]]), selfId:'me', agents:new Set(['gm']),
    regions: { chunks: new Map() }, bins: [[index, 4, 2]] };
  assert.equal(offscreenPeople(state)[0].count, 4);
  state.regions.chunks.set(index, {});
  assert.deepEqual(offscreenPeople(state), []);
  state.peers.set('p', peer);
  assert.equal(offscreenPeople(state)[0].count, 1);
  assert.ok(!offscreenPeople(state)[0].approximate);
});

test('horizon is opt-in, anonymous outside, bounded, quiet when unchanged and clears on departure', () => {
  const make = (id, x, source = 'public_ws') => ({ source, hello:true, peer:{ id, x, y:10, color:5, name:'never sent' } });
  const me = make('a', 0), other = make('b', 4090), twin = make('c', 4089), far = make('f', 1900), agent = make('agent', 5, 'gm');
  const clients = new Map([[1, me],[2, other]]);
  const actors = new Set([me, other, twin, far, agent]);
  const hub = { handles:new Map([['agent', 12]]), subs:new Map([[1, { chunks:new Set([0]) }]]) };
  const entries = [];
  function tick() { horizonPackets(world, clients, actors, hub, (s, v) => { entries.push([s, JSON.parse(v)]); return true; }); }
  tick(); assert.deepEqual(entries, []);
  me.horizon = true;
  tick(); tick();
  assert.deepEqual(entries, [[1, ['horizon', 42, [[127, 2, 5]], [12]]]]);
  actors.delete(agent); other.detached = true; twin.closed = true;
  tick(); tick();
  assert.deepEqual(entries.slice(1), [[1, ['horizon', 42, [], []]]]);
});

test('the same ray can rest beside a word without changing direction or losing its count',async()=>{
  const {clearBearing,clearPaper}=await import('../public/paper-projection.js');
  const p={...edgePosition({dx:300,dy:0},size,[],21,18),count:3};
  const cells=new Map([['19,0',{width:0,text:''}]]);
  const state={world,size,cell,camera,cells};
  assert.equal(clearPaper(p,18,13,state),false);
  const shifted=clearBearing(p,state,[],21,18);
  assert.ok(!shifted.crowded && clearPaper(shifted,18,13,state));
  assert.equal(shifted.count,3);
  assert.equal(shifted.angle,p.angle);
  assert.ok(Math.abs(shifted.y-p.y)<=36);
  for(let j=-3;j<=3;j++) cells.set('19,'+((j+2048)%2048),{width:1,text:'!'});
  assert.ok(clearBearing(p,state,[],21,18).crowded);
  assert.equal(clearPaper({x:186,y:396},3,3,{...state,cells:new Map([['4095,2047',{width:2,text:'덮'}]])}),false);
});

test('a single nearby hand is larger and a covered one still has a direction',()=>{
  const other={x:21,y:0,id:'other'};
  const s={world,size,cell,camera,peers:new Map([['other',other]]),selfId:'me',agents:new Set(),bins:[],
    holes:[{left:360,right:390,top:400,bottom:450}]};
  const [p]=offscreenPeople(s);
  assert.ok(p.x<350 && p.angle===0);
  assert.ok(nearScale(p,size)>1.5);
  for(const extra of [{count:2},{crowded:true},{approximate:true},{dx:550}]) assert.equal(nearScale({...p,...extra},size),1);
  assert.equal(offscreenPeople({...s,holes:[]}).length,0);
});

test('a single matching release may lose momentum without targeting another hand',()=>{
  const other={x:7,y:0,id:'other'};
  const s={world,size,cell,camera,peers:new Map([['other',other]]),selfId:'me',agents:new Set()};
  const ray={dx:220,dy:0,d:220};
  const coast=(a=ray,vx=1,vy=0)=>meetingDecay(a,vx,vy,220,s);
  assert.ok(coast()<30);
  assert.equal(coast(null),220);
  assert.equal(coast(ray,-1),220);
  assert.equal(coast(ray,0,1),220);
  other.x=28;assert.equal(coast(),220);
  other.x=11;s.agents.add(other.id);assert.equal(coast(),220);
  s.agents.clear();s.peers.set('two',{id:'two',x:3,y:4});assert.equal(coast(),220);
});
