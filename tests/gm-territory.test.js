import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { createGMBot, KOREA, territoryCells, territoryPace } from '../server/gm-bot.js';
import { wrap } from '../shared/world.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const inside = (p, r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

test('Korea box maps to a small rectangle of the 1024x512 world', () => {
  const r = territoryCells(KOREA, { width: 1024, height: 512 });
  assert.deepEqual(r, { x0: 866, x1: 884, y0: 95, y1: 116 });
});

test('GM starts inside its territory and walks back when it strays', async () => {
  const world = new World({ storagePath: ':memory:' });
  const r = territoryCells(KOREA, world);
  const created = [], moves = [];
  let actor;
  const runner = {
    async run(who, { actions }) {
      for (const action of actions) if (action.type === 'move') {
        who.peer.x = wrap(who.peer.x + action.dx, world.width);
        who.peer.y = wrap(who.peer.y + action.dy, world.height);
        moves.push({ ...who.peer });
      }
      return { status: 'completed' };
    },
    cancel() {},
  };
  const bot = createGMBot({ token: 'test', world, runner, publish() {}, presence() {}, peers: () => [], territory: KOREA,
    createActor(name, position) {
      created.push(position);
      actor = { peer: { id: 'gm', name, ...position }, closed: false };
      return actor;
    },
    removeActor(a) { a.closed = true; },
  });
  try {
    for (let i = 0; i < 40 && !actor; i++) await wait(100);
    assert.ok(inside(created[0], r), `spawn ${JSON.stringify(created[0])}`);
    actor.peer.x = 10; actor.peer.y = 400;
    for (let i = 0; i < 80 && !inside(actor.peer, r); i++) await wait(100);
    assert.ok(inside(actor.peer, r), `after return ${JSON.stringify(actor.peer)}`);
    assert.ok(moves.length >= 1);
    assert.equal(bot.state().territory.inside, true);
  } finally { await bot.close(); world.close(); }
});

test('territory follows the GPS box when the world grows; activity grows with the box', () => {
  const big = territoryCells(KOREA, { width: 2048, height: 1024 });
  assert.deepEqual(big, { x0: 1732, x1: 1769, y0: 191, y1: 233 });
  assert.equal(territoryPace(KOREA, { width: 1024, height: 512 }), 1);
  assert.ok(Math.abs(territoryPace(KOREA, { width: 2048, height: 1024 }) - 2) < 0.15);
  assert.equal(territoryPace(KOREA, { width: 512, height: 256 }), 1);
});

test('far from home after a resize, the GM relocates like the GPS button instead of a long walk', async () => {
  const world = new World({ storagePath: ':memory:', width: 512, height: 256 });
  const walks = [], jumps = [];
  let actor;
  const runner = {
    async run(who, { actions }) {
      for (const action of actions) if (action.type === 'move') {
        walks.push(Math.hypot(action.dx, action.dy));
        who.peer.x = wrap(who.peer.x + action.dx, world.width);
        who.peer.y = wrap(who.peer.y + action.dy, world.height);
      }
      return { status: 'completed' };
    },
    cancel() {},
  };
  const bot = createGMBot({ token: 'test', world, runner, publish() {}, presence() {}, peers: () => [], territory: KOREA,
    createActor(name, position) {
      actor = { peer: { id: 'gm', name, ...position }, closed: false,
        policy: { acceptMove({ x, y, epoch }) { assert.equal(epoch, world.epoch); jumps.push({ x, y }); Object.assign(actor.peer, { x, y }); } } };
      return actor;
    },
    removeActor(a) { a.closed = true; },
  });
  try {
    for (let i = 0; i < 40 && !actor; i++) await wait(100);
    assert.ok(inside(actor.peer, territoryCells(KOREA, world)));
    world.resize(1024, 512, []);
    const r = territoryCells(KOREA, world);
    for (let i = 0; i < 80 && !inside(actor.peer, r); i++) await wait(100);
    assert.ok(inside(actor.peer, r), `after resize ${JSON.stringify(actor.peer)} ${JSON.stringify(r)}`);
    assert.equal(jumps.length, 1);
    assert.ok(walks.every(d => d < 100), `long walk ${walks}`);
    assert.equal(bot.state().territory.inside, true);
  } finally { await bot.close(); world.close(); }
});

test('a bent coastline keeps the whole GPS range even when opposite corners miss its edges',async()=>{
  const {homeShape}=await import('../server/gm-territory.js');
  const {gpsToCell}=await import('../shared/world.js');
  let before=0,after=0;
  for (const geography of [
    [],[[3488,416,17,17],[3552,416,30,30]],[[3488,416,98,98]],[[3488,416,192,192]],
    [[3424,352,192,192]],[[3488,352,192,192],[3552,480,192,192]],
  ]) {
    const n=geography.reduce((s,g)=>s+g[2],0);
    const world={width:4096+n,height:2048+n,geography};
    const shape=homeShape(KOREA,world);
    assert.equal(homeShape(KOREA,world),shape);
    const start=gpsToCell(KOREA.north,KOREA.west,world);
    const end=gpsToCell(KOREA.south,KOREA.east,world);
    for(let i=0;i<=60;i++) for(let j=0;j<=60;j++) {
      const p=gpsToCell(33+5.7*j/60,124.5+6.5*i/60,world);
      if(!inside(p,{x0:start.x,y0:start.y,x1:end.x,y1:end.y})) before++;
      if(!shape.has(p)) after++;
    }
    assert.equal(shape.has(gpsToCell(35.68,139.76,world)),false);
    assert.equal(shape.has(gpsToCell(48.85,2.35,world)),false);
    for(let i=0;i<60;i++) assert.ok(shape.has(shape.point(()=>i/60)));
    assert.ok(territoryPace(KOREA,world)>=1);
  }
  assert.ok(before>0,'control using just two corners must miss curved edges');
  assert.equal(after,0);
});
