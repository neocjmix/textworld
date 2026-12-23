import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { RegionStore, chunksIn, REGION, decodeBinary } from '../shared/regions.js';
import { WIRE_VERSION } from '../shared/wire.js';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';

function regionClient(url) {
  const socket = new WebSocket(url), messages = [], waiters = [];
  const store = new RegionStore();
  const state = { store, gaps: 0, frames: 0, batches: 0, jumps: [] };
  socket.on('error', () => {});
  socket.on('message', (raw, isBinary) => {
    let message;
    if (isBinary) {
      const decoded = decodeBinary(new Uint8Array(raw.buffer, raw.byteOffset, raw.length), state.world?.width);
      if (decoded.frames) {
        state.batches++;
        for (const frame of decoded.frames) {
          state.frames++;
          const result = store.apply(frame);
          if (result === 'gap') state.gaps++;
          if (result === 'ok') state.jumps.push(...store.last.jumps);
        }
        message = { type: 'frames', frames: decoded.frames };
      } else {
        message = decoded.snapshot;
        Object.assign(state, { world: message.world, selfId: message.selfId });
        store.reset(message.world, message.regions);
        store.subscribe(message.regions.list);
        for (const frame of message.regions.frames) store.apply(frame);
      }
    } else {
      message = JSON.parse(raw.toString());
      if (Array.isArray(message) && message[0] === 'tw3') {
        store.subscribe(message[3]);
        message = { type: 'list', list: message[3], rect: message[4] };
      }
    }
    messages.push(message);
    for (const waiter of [...waiters]) if (waiter.predicate(message)) {
      waiters.splice(waiters.indexOf(waiter), 1); clearTimeout(waiter.timer); waiter.resolve(message);
    }
  });
  const next = (predicate, timeout = 3000) => new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, timer: setTimeout(() => {
      waiters.splice(waiters.indexOf(waiter), 1);
      reject(new Error('Timed out; recent: ' + JSON.stringify(messages.slice(-3)).slice(0, 600)));
    }, timeout) };
    waiters.push(waiter);
  });
  let sequence = 0;
  const input = (action, id = 'i' + (sequence + 1)) => {
    socket.send(JSON.stringify({ type: 'input', id, sequence: ++sequence, epoch: state.world.epoch, action }));
    return next(m => (m.type === 'ack' || m.type === 'error') && m.id === id);
  };
  const until = (check, timeout = 3000) => new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => { const value = check(); if (value) return resolve(value);
      if (Date.now() - started > timeout) return reject(new Error('condition not reached')); setTimeout(poll, 10); };
    poll();
  });
  return { socket, messages, next, input, state, store, until, send: value => socket.send(JSON.stringify(value)) };
}

async function fixture(t, options = {}) {
  let clock = 1_000_000;
  const app = createTextworld({ storagePath: ':memory:', metricsEnabled: false, now: () => clock, ...options });
  t.after(() => app.close());
  const { port } = await app.listen(0, '127.0.0.1');
  const url = 'ws://127.0.0.1:' + port + '/ws';
  const join = async (x, y, view = { cols: 40, rows: 12 }) => {
    const client = regionClient(url);
    await client.next(m => m.type === 'snapshot');
    client.send({ type: 'hello', wireVersion: WIRE_VERSION, view });
    const ack = await client.input({ kind: 'goto', x, y, newOrigin: true }, 'place');
    assert.equal(ack.type, 'ack');
    await client.until(() => client.store.peers.get(client.state.selfId)?.x === x);
    return client;
  };
  return { app, join, url, advance: ms => { clock += ms; } };
}

const cellAt = (client, x, y) => client.store.cells.get(x + ',' + y);

test('the snapshot carries the actual public lifetime, not a client default', async t => {
  const { join } = await fixture(t, { weathering: {mode:'event', backstopMs: 7*3600_000, profile:{}} });
  const a = await join(64, 32);
  assert.equal(a.store.backstopMs, 7*3600_000);
});

test('cached ink fades on an idle screen without aging new ink or changing event rank', () => {
  const halfHour = 1800_000, stamp = 1_000_000, world = { width:128, height:64, epoch:1 };
  let local = 300_000;
  const store = new RegionStore({clock:()=>local});
  const at = stamp + 19 * halfHour - 1;
  store.reset(world, { now:at, backstopMs:24*halfHour });
  store.subscribe([0]);
  const oldFrame = ['r',1,0,1,1,1,stamp,[[2,3,'글',2,null,5,0,0,3],[3,3,'',0,2,5,0,0,3]],[],[],[]];
  assert.equal(store.apply(oldFrame),'ok');
  assert.equal(store.serverNow(),at);
  assert.equal(store.versions.get(5).clockStage,0);
  assert.equal(store.bands().stageChanged,false);
  local++;
  for(let stage=1;stage<=5;stage++) {
    assert.equal(store.bands().stageChanged,true);
    assert.equal(store.versions.get(5).clockStage,stage);
    assert.equal(store.bands().stageChanged,false);
    assert.equal(store.cells.get('2,3').stage,3);
    local+=halfHour;
  }
  assert.equal(store.bands().stageChanged,false);
  assert.equal(store.apply(['r',1,0,2,0,2,store.serverNow(),[[2,3,'새',2,null,6,0,0,0],[3,3,'',0,2,6,0,0,0]],[],[],[]]),'ok');
  assert.equal(store.versions.get(6).clockStage,0);
  store.reset(world);
  store.subscribe([0]);
  store.apply(oldFrame);
  local+=24*halfHour;
  assert.equal(store.bands().stageChanged,false, 'snapshots without a deadline use event stages alone');
});

test('region frames carry writes, CJK pairs and overwrites to every subscriber with one shared frame', async t => {
  const { join } = await fixture(t);
  const a = await join(64, 32), b = await join(66, 33);
  const ack = await a.input({ kind: 'type', text: '가' });
  assert.equal(ack.type, 'ack');
  assert.ok(ack.viewRevision >= 1);
  await b.until(() => cellAt(b, 64, 32)?.text === '가');
  assert.equal(cellAt(b, 65, 32).width, 0);
  // The author's own prediction can be released by the tick named in its ACK.
  await a.until(() => a.store.tick >= ack.viewRevision);
  assert.equal(cellAt(a, 64, 32).text, '가');
  // Overwrite the CJK tail with a single-width glyph: the head disappears too.
  await b.input({ kind: 'goto', x: 65, y: 32, newOrigin: true });
  await b.input({ kind: 'type', text: 'x' });
  await a.until(() => cellAt(a, 65, 32)?.text === 'x' && !cellAt(a, 64, 32));
  assert.equal(a.state.gaps + b.state.gaps, 0);
});

test('cursor moves across chunk boundaries keep exactly one copy regardless of frame order', () => {
  const store = new RegionStore();
  store.reset({ width: 128, height: 64, epoch: 1 });
  store.subscribe([0, 1]);
  store.apply(['r', 1, 0, 0, 1, 1, 0, [], [[7, 31, 0, 'p', 'n', 1]], [], []]);
  store.apply(['r', 1, 1, 0, 1, 1, 0, [], [], [], []]);
  // The new chunk's arrival is applied before the old chunk's departure.
  store.apply(['r', 1, 1, 1, 0, 2, 0, [], [[7, 32, 0, 'p', 'n', 1]], [], []]);
  store.apply(['r', 1, 0, 1, 0, 2, 0, [], [], [7], []]);
  assert.equal(store.peers.get('p').x, 32);
  // Later moves carry only the handle.
  store.apply(['r', 1, 1, 2, 0, 3, 0, [], [[7, 33, 1]], [], []]);
  assert.deepEqual(store.peers.get('p'), { id: 'p', name: 'n', color: 1, x: 33, y: 1 });
  assert.equal(store.apply(['r', 1, 0, 5, 0, 4, 0, [], [], [], []]), 'gap');
  store.subscribe([1]);
  assert.equal(store.peers.get('p').x, 33, 'dropping chunk 0 keeps a cursor owned by chunk 1');
  store.subscribe([]);
  assert.equal(store.peers.size, 0);
});

test('chunk coverage wraps around the torus', () => {
  const covered = chunksIn({ x: 120, y: 60, cols: 16, rows: 8 }, 128, 64);
  const columns = 128 / REGION.cols;
  assert.deepEqual([...covered].sort((x, y) => x - y), [0, 3, 3 * columns, 3 * columns + 3].sort((x, y) => x - y));
});

test('moving the view subscribes new chunks with cached snapshots and drops old ones', async t => {
  const { join } = await fixture(t);
  const a = await join(10, 10), b = await join(10, 10);
  // Far enough from chunk 0 on the torus to leave its hysteresis margin.
  await b.input({ kind: 'goto', x: 80, y: 40, newOrigin: true });
  await b.input({ kind: 'type', text: '멀' });
  const list = await a.next(m => m.type === 'list', 10).catch(() => null);
  assert.equal(list, null, 'a did not move');
  await a.input({ kind: 'goto', x: 80, y: 41, newOrigin: true });
  await a.until(() => cellAt(a, 80, 40)?.text === '멀');
  assert.ok(![...a.store.chunks.keys()].includes(0), 'old chunk dropped');
  assert.ok(a.store.peers.has(b.state.selfId));
});

test('expiry, jumps and departures are delivered as region state', async t => {
  const { app, join, advance } = await fixture(t, { weathering: { mode: 'ttl', backstopMs: 86400000, profile: {} } });
  const a = await join(64, 32), b = await join(64, 33);
  await a.input({ kind: 'type', text: '곧' });
  await b.until(() => cellAt(b, 64, 32)?.text === '곧');
  a.send({ type: 'jump' });
  await b.until(() => b.state.jumps.includes(a.state.selfId));
  advance(EXPIRY_AGE_MS + 20_000);
  await b.until(() => !cellAt(b, 64, 32), 8000);
  assert.equal(app.world.getCell(64, 32)?.text || '', '');
  a.socket.close();
  await b.until(() => !b.store.peers.has(a.state.selfId));
});

test('a resize sends region subscribers a fresh snapshot in the new epoch', async t => {
  const { app, join } = await fixture(t);
  const a = await join(64, 32);
  await a.input({ kind: 'type', text: '다' });
  const before = a.messages.length;
  app.world.resize(256, 128, undefined, { seed: 3 });
  const snapshot = await a.next(m => m.type === 'snapshot' && m.world.epoch === app.world.epoch);
  assert.ok(a.messages.indexOf(snapshot) >= before);
  assert.ok(snapshot.regions.frames.length > 0);
  const me = a.store.peers.get(a.state.selfId);
  assert.ok(me, 'own cursor present after resize');
  const ack = await a.input({ kind: 'type', text: '라' });
  assert.equal(ack.type, 'ack');
  assert.equal(ack.epoch, app.world.epoch);
});

test('every committed change reaches subscribers and invalidates cached chunk snapshots', async t => {
  const { app, join, url } = await fixture(t);
  const a = await join(64, 32);
  // A change committed outside the participant path (expiry, GM, tooling).
  app.world.applyWrite({ author: 'tool', id: 'direct', epoch: 1, x: 70, y: 33, text: '外' });
  await a.until(() => cellAt(a, 70, 33)?.text === '外');
  const late = regionClient(url);
  const snapshot = await late.next(m => m.type === 'snapshot');
  assert.ok(snapshot.regions.frames.length > 0);
  await late.until(() => cellAt(late, 70, 33)?.text === '外');
  late.socket.close();
});

test('one tick reaches each socket as a single message and subscribers converge to identical state', async t => {
  const { join } = await fixture(t);
  const a = await join(64, 32), b = await join(66, 33);
  const batches = a.state.batches;
  await b.input({ kind: 'type', text: '가나' });
  await a.input({ kind: 'type', text: 'Z' });
  await a.until(() => cellAt(a, 66, 33)?.text === '가' && cellAt(a, 68, 33)?.text === '나');
  await b.until(() => cellAt(b, 64, 32)?.text === 'Z');
  const keys = client => [...client.store.cells.values()].filter(c => c.y >= 30 && c.y <= 35 && c.x >= 60 && c.x <= 72)
    .map(c => [c.x, c.y, c.text, c.width, c.leadX, c.version].join()).sort();
  await b.until(() => JSON.stringify(keys(a)) === JSON.stringify(keys(b)));
  assert.deepEqual(a.store.peers.get(b.state.selfId), b.store.peers.get(b.state.selfId));
  assert.ok(a.state.frames - 0 >= a.state.batches - batches);
  assert.equal(a.state.gaps + b.state.gaps, 0);
});
