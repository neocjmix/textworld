import test from 'node:test';
import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
import { connect } from './ws-client.js';

test('sockets receive binary region snapshots, profiles propagate as region labels and old hello is rejected', async t => {
  const app = createTextworld({ storagePath: ':memory:' }); t.after(() => app.close());
  const { port } = await app.listen(0, '127.0.0.1');
  const join = async version => {
    const client = connect(`ws://127.0.0.1:${port}/ws`);
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.ok(snapshot.binaryBytes > 0 && snapshot.regions);
    const after = client.messages.length;
    client.send({ type: 'hello', wireVersion: version });
    return { client, after };
  };
  const writer = await join(3), reader = await join(3), old = await join(2);
  await old.client.next(message => message.type === 'error' && message.code === 'CLIENT_UPDATE_REQUIRED', old.after);
  writer.client.socket.send(JSON.stringify({ type: 'profile', id: 'profile', name: '색 시험', palette: 7 }));
  const update = await reader.client.next(message => message.type === 'view'
    && message.observation.peers.some(peer => peer.name === '색 시험'));
  assert.equal(update.observation.peers.find(peer => peer.name === '색 시험').color, 7);
  for (const { client } of [writer, reader, old]) client.socket.terminate();
});
