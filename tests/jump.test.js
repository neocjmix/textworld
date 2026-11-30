import { agentTestToken, testAuthorization } from './test-agent-key.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createTextworld } from '../server/index.js';
import { decodeWire } from '../shared/wire.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
test('jump is ephemeral, limited until landing, and sent only to visible peers', async () => {
  const app = createTextworld({ agentTestToken, storagePath: ':memory:', identifyNetwork: req => req.headers['x-test-id'] });
  const { port } = await app.listen(0, '127.0.0.1');
  const sockets = [];
  async function join(id, x, y) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { 'x-test-id': id } });
    const messages = [];
    socket.on('message', raw => { const m = decodeWire(JSON.parse(raw)); messages.push(...(m.type === 'batch' ? m.messages : [m])); });
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    sockets.push(socket);
    while (!messages.some(message => message.type === 'snapshot')) await wait(10);
    socket.send(JSON.stringify({ type: 'hello', x, y, view: { cols: 16, rows: 8 } }));
    await wait(40);
    return { socket, messages };
  }
  try {
    const first = await join('first', 32, 16);
    const near = await join('near', 32, 16);
    const far = await join('far', 90, 48);
    const seq = app.world.seq;
    const firstId = first.messages.find(message => message.type === 'snapshot').selfId;
    first.socket.send(JSON.stringify({ type: 'jump' }));
    first.socket.send(JSON.stringify({ type: 'jump' }));
    await wait(100);
    assert.equal(near.messages.filter(message => message.type === 'jump' && message.id === firstId).length, 1);
    assert.equal(far.messages.filter(message => message.type === 'jump').length, 0);
    assert.ok(first.messages.some(message => message.type === 'error' && message.code === 'JUMP_COOLDOWN' && message.status === 429));
    assert.equal(app.world.seq, seq);
    assert.equal(first.messages.some(message => message.type === 'jump'), false);
    await wait(500);
    first.socket.send(JSON.stringify({ type: 'jump' }));
    await wait(80);
    assert.equal(near.messages.filter(message => message.type === 'jump' && message.id === firstId).length, 2);
    const response = await fetch(`http://127.0.0.1:${port}/api/agents/v2/sessions`, {
      method: 'POST', headers: { ...testAuthorization, 'content-type': 'application/json', 'x-test-id': 'bot' },
      body: JSON.stringify({ name: 'bot', position: { x: 32, y: 16 }, view: { cols: 16, rows: 8 } }),
    });
    const joined = await response.json();
    const result = await fetch(`http://127.0.0.1:${port}/api/agents/v2/sessions/${joined.session.id}/turn`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-id': 'bot', Authorization: `Bearer ${joined.session.token}` },
      body: JSON.stringify({ id: 'hop', actions: [{ type: 'jump' }, { type: 'move', dx: 2, dy: 0 }] }),
    });
    const turn = await result.json();
    assert.equal(result.status, 200);
    assert.equal(turn.cursor.x, 34);
    assert.ok(turn.turn.elapsedMs < 480, 'movement follows the jump before landing');
    await wait(80);
    assert.equal(near.messages.filter(message => message.type === 'jump' && message.id === joined.session.id).length, 1);
  } finally { for (const socket of sockets) socket.terminate(); await app.close(); }
});
