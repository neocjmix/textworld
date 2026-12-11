import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createTextworld } from '../server/index.js';
import { connect } from './ws-client.js';

async function fixture(t) {
  const app = createTextworld({ storagePath: ':memory:', now: () => 12345 });
  t.after(() => app.close());
  const address = await app.listen(0, '127.0.0.1');
  const join = async (x, y, batched = true) => {
    const client = connect('ws://127.0.0.1:' + address.port + '/ws');
    await client.next(message => message.type === 'snapshot');
    client.send({ type: 'hello', ...(batched ? { batchVersion: 1 } : {}), x, y, view: { cols: 9, rows: 5 } });
    await client.sync();
    return client;
  };
  return { app, join };
}

const stream = (client, from) => client.messages.slice(from).flatMap(message => message.messages || [message]);
const write = (client, id, x, y, text) => client.send({ type: 'write', epoch: 1, id, x, y, text });
const move = (client, x, y) => client.send({ type: 'move', epoch: 1, x, y });
const ack = (client, id) => client.next(message => message.type === 'ack' && message.id === id);
const batchesWith = predicate => message => message.type === 'view' && predicate(message);

// Region frames carry state, not events: overwrites within one tick coalesce
// to the final glyph; frames for unsubscribed chunks are never sent.
test('live frames converge on the final CJK overwrite and cursor, filter hidden writes and report departure', async t => {
  const { join } = await fixture(t);
  const reader = await join(64, 32), writer = await join(64, 32), distant = await join(5, 5);
  const baseline = await reader.sync(), from = reader.messages.length;
  write(distant, 'hidden', 5, 5, '비밀');
  await ack(distant, 'hidden');
  write(writer, 'a', 64, 32, '가');
  move(writer, 64, 32);
  write(writer, 'b', 64, 32, '나');
  move(writer, 64, 32);
  write(writer, 'c', 64, 32, '다');
  await ack(writer, 'c');
  await reader.next(() => reader.state.peers.some(peer => peer.id === writer.state.selfId && peer.x === 66), from);
  writer.socket.close();
  await reader.next(batchesWith(view => view.observation.departed?.includes(writer.state.selfId)), from);
  const updates = stream(reader, from).filter(message => message.type === 'view').map(message => message.observation);
  const wide = updates.flatMap(update => update.cells.filter(cell => cell.width === 2).map(cell => cell.text));
  assert.equal(wide.at(-1), '다');
  assert.ok(wide.every(text => ['가', '나', '다'].includes(text)));
  assert.equal(reader.state.cells.get('64,32').text, '다');
  assert.equal(updates.flatMap(update => update.peers.filter(peer => peer.id === writer.state.selfId).map(peer => peer.x)).at(-1), 66);
  const revisions = updates.map(update => update.revision);
  assert.ok(revisions[0] > baseline.viewRevision && revisions.every((revision, i) => !i || revision > revisions[i - 1]));
  assert.doesNotMatch(JSON.stringify(updates), /비|밀/);
  assert.equal([...reader.state.cells.values()].some(cell => /비|밀/.test(cell.text)), false);
  assert.ok(updates.every(update => update.cells.every(cell => cell.x === 64 || cell.x === 65)));
});

test('resize flushes old epoch deltas first and a rejoined reader starts at the remapped snapshot', async t => {
  const { app, join } = await fixture(t);
  const reader = await join(64, 32), writer = await join(64, 32, false);
  const from = reader.messages.length;
  write(writer, 'old', 64, 32, '구');
  await ack(writer, 'old');
  await writer.next(message => message.type === 'view' && message.observation.cells.some(cell => cell.text === '구'));
  app.world.resize(256, 128);
  await reader.next(message => message.type === 'snapshot' && message.world.epoch === 2, from);
  const delivered = stream(reader, from);
  const before = delivered.findIndex(message => message.type === 'view' && message.observation.cells.some(cell => cell.text === '구'));
  const barrier = delivered.findIndex(message => message.type === 'snapshot' && message.world.epoch === 2);
  assert.ok(before >= 0 && before < barrier);
  assert.equal(delivered[before].world.epoch, 1);
  const text = app.world.snapshot().cells.find(cell => cell.text === '구');
  const closed = once(reader.socket, 'close');
  reader.socket.close();
  await closed;
  const adjacent = { x: (text.x + 2) % app.world.width, y: text.y };
  writer.send({ type: 'move', epoch: 2, ...adjacent });
  writer.send({ type: 'write', id: 'away', ...adjacent, text: 'Z', epoch: 2 });
  await ack(writer, 'away');
  const rejoined = await join(text.x, text.y);
  assert.equal(rejoined.state.world.epoch, 2);
  assert.ok([...rejoined.state.cells.values()].some(cell => cell.text === '구'));
  assert.ok([...rejoined.state.cells.values()].some(cell => cell.text === 'Z'));
});
