import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createTextworld } from '../server/index.js';
import { WIRE_VERSION } from '../shared/wire.js';
import { connect } from './ws-client.js';

const start = async (t, options = {}) => {
  const app = createTextworld({ storagePath: ':memory:', ...options });
  let closed = false;
  t.after(() => closed || app.close());
  const { port } = await app.listen(0, '127.0.0.1');
  return { app, url: 'ws://127.0.0.1:' + port + '/ws', http: 'http://127.0.0.1:' + port, close: () => { closed = true; return app.close(); } };
};
const type = (client, sequence, text) => client.send({ type: 'input', id: 'in-' + sequence, sequence, epoch: client.state.world.epoch, action: { kind: 'type', text } });
const texts = app => [...app.world.cells.values()].filter(cell => cell.text).map(cell => cell.text).sort().join('');

test('a dropped socket resumes the same participant and replays unacknowledged input exactly once', async t => {
  const { app, url } = await start(t);
  const first = connect(url);
  const snapshot = await first.next(m => m.type === 'snapshot');
  assert.equal(typeof snapshot.resume, 'string', 'the snapshot hands out a resume token');
  type(first, 1, '가'); await first.next(m => m.type === 'ack' && m.id === 'in-1');
  // The server processes 2, but the browser never sees the ACK.
  type(first, 2, '나'); await first.next(m => m.type === 'ack' && m.id === 'in-2');
  const dropped = once(first.socket, 'close');
  first.socket.terminate(); await dropped;
  await new Promise(resolve => setTimeout(resolve, 50));
  const second = connect(url + '?resume=' + encodeURIComponent(snapshot.resume));
  const resumed = await second.next(m => m.type === 'snapshot');
  assert.equal(resumed.selfId, snapshot.selfId, 'the same participant continues');
  assert.equal(resumed.input.sequence, 2, 'the server reports what it already processed');
  type(second, 2, '나');
  const duplicate = await second.next(m => m.type === 'ack' && m.id === 'in-2');
  assert.equal(duplicate.duplicate, true, 'a replayed input is not applied twice');
  type(second, 3, '다'); await second.next(m => m.type === 'ack' && m.id === 'in-3');
  assert.equal(texts(app), '가나다');
  second.socket.close();
});

test('an unknown or expired resume token starts a new participant', async t => {
  const { url } = await start(t, { resumeGraceMs: 100 });
  const first = connect(url);
  const snapshot = await first.next(m => m.type === 'snapshot');
  const dropped = once(first.socket, 'close');
  first.socket.terminate(); await dropped;
  await new Promise(resolve => setTimeout(resolve, 50));
  const health = async () => (await (await fetch(url.replace('ws:', 'http:').replace('/ws', '/health'))).json()).peers;
  assert.equal(await health(), 1, 'a dropped participant waits briefly for its browser');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(await health(), 0, 'and leaves after the grace period');
  const second = connect(url + '?resume=' + encodeURIComponent(snapshot.resume));
  const fresh = await second.next(m => m.type === 'snapshot');
  assert.notEqual(fresh.selfId, snapshot.selfId);
  const third = connect(url + '?resume=forged');
  assert.notEqual((await third.next(m => m.type === 'snapshot')).selfId, snapshot.selfId);
  second.socket.close(); third.socket.close();
});

test('a resumed token takes over a socket the server still thinks is open', async t => {
  const { app, url } = await start(t);
  const first = connect(url);
  const snapshot = await first.next(m => m.type === 'snapshot');
  type(first, 1, '가'); await first.next(m => m.type === 'ack' && m.id === 'in-1');
  const second = connect(url + '?resume=' + encodeURIComponent(snapshot.resume));
  const resumed = await second.next(m => m.type === 'snapshot');
  assert.equal(resumed.selfId, snapshot.selfId);
  await once(first.socket, 'close');
  type(second, 2, '나'); await second.next(m => m.type === 'ack' && m.id === 'in-2');
  assert.equal(texts(app), '가나');
  assert.equal(app.wss.clients.size, 1);
  second.socket.close();
});

test('a graceful shutdown tells each browser what it processed and closes as a restart', async t => {
  const { url, close } = await start(t);
  const client = connect(url);
  await client.next(m => m.type === 'snapshot');
  type(client, 1, '가'); await client.next(m => m.type === 'ack' && m.id === 'in-1');
  const closed = once(client.socket, 'close');
  await close();
  const closing = await client.next(m => m.type === 'closing');
  assert.equal(closing.inputSequence, 1);
  assert.deepEqual(Object.keys(closing.cursor).sort(), ['x', 'y']);
  const [code] = await closed;
  assert.equal(code, 1012, 'service restart');
});

test('the snapshot and /version describe the client build the server expects', async t => {
  const { url, http } = await start(t, { staticRelease: null });
  const client = connect(url);
  const snapshot = await client.next(m => m.type === 'snapshot');
  assert.deepEqual(snapshot.client, { build: null, wire: WIRE_VERSION });
  const response = await fetch(http + '/version');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { build: null, wire: WIRE_VERSION });
  client.socket.close();
});
