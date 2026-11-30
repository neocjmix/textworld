import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { expire } from '../server/expiration.js';
import { connect, hasCell, hasPeer, observationOf } from './ws-client.js';

async function fixture(t, options = {}) {
  const app = createTextworld({ storagePath: ':memory:', ...options });
  t.after(() => app.close());
  const address = await app.listen(0, '127.0.0.1');
  return { app, url: `ws://127.0.0.1:${address.port}/ws`, base: `http://127.0.0.1:${address.port}` };
}
async function joined(url) {
  const client = connect(url);
  await client.next(message => message.type === 'snapshot');
  client.send({ type: 'view', cols: 128, rows: 64 });
  await client.sync();
  return client;
}

test('independent sockets converge on overwrites, visible presence, stale epochs and reconnect views', async t => {
  const { app, url } = await fixture(t);
  const a = await joined(url), b = await joined(url), aid = a.state.selfId;
  assert.notEqual(aid, b.state.selfId);
  await a.next(message => hasPeer(message, b.state.selfId));
  await a.locate(-1, 64);
  await b.next(message => hasPeer(message, aid, 127, 0));
  await a.locate(5, 6); await b.locate(5, 6);
  a.send({ type: 'write', id: 'a-write', epoch: 1, x: 5, y: 6, text: 'A한' });
  await b.next(message => hasCell(message, 5, 6, 'A', 1));
  b.send({ type: 'write', id: 'b-write', epoch: 1, x: 5, y: 6, text: 'B' });
  await Promise.all([a.next(message => hasCell(message, 5, 6, 'B', 2)), b.next(message => hasCell(message, 5, 6, 'B', 2))]);
  assert.deepEqual([...a.state.cells.values()], [...b.state.cells.values()]);
  assert.equal(app.world.getCell(5, 6).text, 'B'); assert.equal(app.world.getCell(6, 6).text, '한');
  a.send({ type: 'write', id: 'a-write', epoch: 1, x: 5, y: 6, text: 'A한' });
  await a.next(message => message.type === 'ack' && message.id === 'a-write' && message.duplicate);
  assert.equal(app.world.getCell(5, 6).text, 'B');
  app.world.resize(256, 128);
  const remappedB=app.world.snapshot().cells.find(c=>c.text==='B');
  a.send({ type: 'write', id: 'stale', epoch: 1, x: 5, y: 6, text: 'X' });
  await a.next(message => message.type === 'error' && message.code === 'STALE_EPOCH');
  assert.equal(app.world.getCell(remappedB.x, remappedB.y).text, 'B');
  const c = await joined(url);
  await c.locate(remappedB.x, remappedB.y, 2);
  assert.equal(c.state.cells.get(`${remappedB.x},${remappedB.y}`).text, 'B');
  assert.equal(c.state.world.epoch, 2); assert.equal(c.state.world.width, 256);
  const after = a.messages.length;
  b.socket.close();
  await a.next(message => observationOf(message)?.departed?.includes(b.state.selfId), after);
  assert.ok(a.state.peers.some(peer => peer.id === c.state.selfId));
});

test('invalid frames and cross-origin browser connections do not mutate the world', async t => {
  const { app, url } = await fixture(t), a = await joined(url);
  a.socket.send('not json');
  await a.next(message => message.type === 'error' && message.code === 'BAD_MESSAGE');
  a.send({ type: 'write', id: 'bad', epoch: 1, x: 1.5, y: 1, text: 'X' });
  await a.next(message => message.type === 'error' && message.code === 'BAD_POSITION');
  assert.equal(app.world.seq, 0);
  const rejected = new WebSocket(url, { origin: 'https://unrelated.example' });
  await new Promise(resolve => rejected.once('error', resolve));
  assert.equal(app.world.seq, 0);
});

test('desktop browser upgrades are refused before admission and desktop-mode iPads can join', async t => {
  const { app, url, base } = await fixture(t, { maxParticipants: 1 });
  for (const agent of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)']) {
    const socket = new WebSocket(url, { origin: base, headers: { 'User-Agent': agent } });
    const error = await new Promise(resolve => socket.once('error', resolve));
    assert.match(error.message, /403/);
    assert.equal(app.wss.clients.size, 0);
  }
  const ipad = new WebSocket(url, 'textworld.ipados', { origin: base, headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X)' } });
  await new Promise((resolve, reject) => { ipad.once('open', resolve); ipad.once('error', reject); });
  assert.equal(app.wss.clients.size, 1);
  ipad.close();
});

test('simultaneous competing writes share one server order regardless of network arrival', async t => {
  const { app, url } = await fixture(t), a = await joined(url), b = await joined(url);
  await a.locate(9, 9); await b.locate(9, 9);
  a.send({ type: 'write', id: 'race-a', epoch: 1, x: 9, y: 9, text: '가' });
  b.send({ type: 'write', id: 'race-b', epoch: 1, x: 9, y: 9, text: '나' });
  await Promise.all([a.next(message => observationOf(message)?.cells.some(cell => cell.version === 2)), b.next(message => observationOf(message)?.cells.some(cell => cell.version === 2))]);
  const patches = client => client.messages.filter(message => message.type === 'view' && message.observation.cells.length).map(message => message.observation.cells);
  assert.deepEqual(patches(a), patches(b));
  assert.deepEqual(patches(a).map(cells => cells[0].version), [1, 2]);
  assert.equal(app.world.getCell(9, 9).text, patches(a).at(-1)[0].text);
  assert.equal(app.world.getCell(9, 9).version, 2);
});

test('a burst of stale frames sends only one fresh epoch snapshot and explicit sync remains available', async t => {
  const { app, url } = await fixture(t), a = await joined(url);
  await a.locate(0, 0);
  const beforeSnapshots = a.messages.filter(message => message.type === 'snapshot').length;
  app.world.resize(256, 128);
  const moved=await a.next(message=>message.type==='snapshot'&&message.world.epoch===2);
  const point=moved.peers.find(p=>p.id===a.state.selfId);
  for (let index = 0; index < 5; index++) a.send({ type: 'write', id: `stale-${index}`, epoch: 1, x: index, y: 0, text: 'X' });
  a.send({ type: 'write', id: 'fresh-1', epoch: 2, x: point.x, y: point.y, text: 'A' });
  await a.next(message => message.type === 'ack' && message.id === 'fresh-1');
  assert.equal(a.messages.filter(message => message.type === 'error' && message.code === 'STALE_EPOCH').length, 5);
  assert.equal(a.messages.filter(message => message.type === 'snapshot' && message.world.epoch === 2).length, 1);
  assert.equal(app.world.getCell(point.x, point.y).text, 'A'); assert.equal(app.world.getCell(point.x+1, point.y), undefined);
  a.send({ type: 'write', id: 'late-stale', epoch: 1, x: 1, y: 0, text: 'X' });
  a.send({ type: 'write', id: 'fresh-2', epoch: 2, x: point.x+1, y: point.y, text: 'B' });
  await a.next(message => message.type === 'ack' && message.id === 'fresh-2');
  assert.equal(a.messages.filter(message => message.type === 'snapshot').length, beforeSnapshots + 1);
  const snapshot = await a.sync();
  assert.equal(snapshot.cells.map(cell => cell.text).join(''), 'AB');
  a.send({ type: 'write', id: 'fresh-3', epoch: 2, x: point.x+2, y: point.y, text: 'C' });
  await a.next(message => message.type === 'ack' && message.id === 'fresh-3');
  assert.equal(a.messages.filter(message => message.type === 'snapshot').length, beforeSnapshots + 2);
});

test('expiry removes old wide glyphs, preserves fresh overwrites and reaches live observers', async t => {
  let clock = 10000000;
  const { app, url, base } = await fixture(t, { now: () => clock });
  app.world.applyWrite({ author: 'old', id: 'old', epoch: 1, x: 3, y: 4, text: '오래' });
  clock += 185001;
  app.world.applyWrite({ author: 'new', id: 'new', epoch: 1, x: 3, y: 4, text: 'N' });
  const observer = await joined(url), after = observer.messages.length;
  assert.equal(expire(app.world, () => observer.send({ type: 'sync' })), 2);
  await observer.next(message => message.type === 'snapshot' && !message.cells.some(cell => cell.x === 5 && cell.y === 4), after);
  assert.equal(app.world.getCell(3, 4).text, 'N');
  assert.equal(app.world.getCell(5, 4).text, '');
  assert.equal((await fetch(`${base}/api/scavenger/evidence`)).status, 404);
});

test('explicit writing origin reaches both sockets while an omitted origin starts at the input column', async t => {
  const { app, url } = await fixture(t), writer = await joined(url), observer = await joined(url);
  await writer.locate(7, 3);
  writer.send({ type: 'write', id: 'prefix', epoch: 1, x: 7, y: 3, text: 'AB' });
  await writer.next(message => message.type === 'ack' && message.id === 'prefix');
  writer.send({ type: 'write', id: 'continued', epoch: 1, x: 9, y: 3, lineStartX: 7, text: 'C\nD' });
  const patch = await observer.next(message => hasCell(message, 7, 4, 'D'));
  assert.deepEqual(patch.observation.cells.map(({ x, y, text }) => ({ x, y, text })), [
    { x: 9, y: 3, text: 'C' }, { x: 7, y: 4, text: 'D' },
  ]);
  const ack = await writer.next(message => message.type === 'ack' && message.id === 'continued');
  assert.deepEqual(ack.cursor, { x: 8, y: 4 });
  await observer.next(message => hasPeer(message, writer.state.selfId, 8, 4));
  const before = app.world.snapshot();
  writer.send({ type: 'write', id: 'invalid-origin', epoch: 1, x: 7, y: 3, lineStartX: null, text: 'X\nY' });
  await writer.next(message => message.type === 'error' && message.id === 'invalid-origin' && message.code === 'BAD_POSITION');
  assert.deepEqual(app.world.snapshot(), before);
  await writer.locate(20, 3);
  writer.send({ type: 'write', id: 'default-lines', epoch: 1, x: 20, y: 3, text: 'E\nF' });
  const legacy = await observer.next(message => hasCell(message, 20, 4, 'F'));
  assert.deepEqual(legacy.observation.cells.map(({ x, y, text }) => ({ x, y, text })), [
    { x: 20, y: 3, text: 'E' }, { x: 20, y: 4, text: 'F' },
  ]);
});

test('old clients receive an update instruction before incompatible writes can mutate cells', async t => {
  const { app, url } = await fixture(t), old = await joined(url);
  assert.equal(old.state.world.textLayout, 2);
  old.send({ layout: undefined, type: 'write', id: 'old-width', epoch: 1, x: 10, y: 3, text: '한글' });
  const error = await old.next(message => message.type === 'error' && message.id === 'old-width');
  assert.equal(error.code, 'CLIENT_UPDATE_REQUIRED'); assert.match(error.message, /새로고침/);
  assert.equal(app.world.seq, 0); assert.equal(app.world.snapshot().cells.length, 0);
  await old.locate(10, 3);
  old.send({ type: 'write', id: 'new-width', epoch: 1, x: 10, y: 3, text: '한글' });
  const ack = await old.next(message => message.type === 'ack' && message.id === 'new-width');
  assert.deepEqual(ack.cursor, { x: 14, y: 3 });
});

test('two writers see each other’s distinct durable colors by version without author metadata', async t => {
  const { app, url } = await fixture(t);
  const a = await joined(url), b = await joined(url);
  a.socket.send(JSON.stringify({type:'profile',id:'color-a',name:'A',palette:3}));
  b.socket.send(JSON.stringify({type:'profile',id:'color-b',name:'B',palette:7}));
  await Promise.all([a.next(m=>m.type==='profile-ack'&&m.id==='color-a'), b.next(m=>m.type==='profile-ack'&&m.id==='color-b')]);
  const aColor = 3, bColor = 7;
  await a.locate(10, 10); await b.locate(11, 10);
  a.send({ type: 'write', id: 'a-color', epoch: 1, x: 10, y: 10, text: 'A' });
  const aView = await b.next(message => hasCell(message, 10, 10, 'A'));
  assert.equal(aView.observation.colors[app.world.getCell(10, 10).version], aColor);
  b.send({ type: 'write', id: 'b-color', epoch: 1, x: 11, y: 10, text: 'B' });
  const bView = await a.next(message => hasCell(message, 11, 10, 'B'));
  assert.equal(bView.observation.colors[app.world.getCell(11, 10).version], bColor);
  assert.ok(!('author' in bView.observation.cells.find(cell => cell.text === 'B')));
  a.socket.close(); b.socket.close();
  const c = await joined(url);
  await c.locate(10, 10);
  const snapshot = await c.sync();
  assert.equal(snapshot.colors[app.world.getCell(10, 10).version], aColor);
  assert.equal(snapshot.colors[app.world.getCell(11, 10).version], bColor);
});
