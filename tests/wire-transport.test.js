import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { decodeBinary } from '../shared/regions.js';
import { WIRE_VERSION } from '../shared/wire.js';

for (const compressed of [false, true]) test(`wire accounting counts transmitted bytes of binary region messages, compression=${compressed}`, async () => {
  const app = createTextworld({ storagePath: ':memory:', compression: true, compressionThreshold: 1024, now: () => 1_000_000 });
  let ws;
  try {
    for (let y = 23; y < 42; y++) app.world.applyWrite({ author: 'seed', id: String(y), epoch: 1,
      x: 32, y, text: '한글'.repeat(16) });
    const { port } = await app.listen(0, '127.0.0.1');
    ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { perMessageDeflate: compressed });
    const [raw, binary] = await once(ws, 'message');
    assert.equal(binary, true);
    const { snapshot } = decodeBinary(new Uint8Array(raw.buffer, raw.byteOffset, raw.length));
    assert.equal(snapshot.type, 'snapshot');
    assert.ok(snapshot.regions.frames.reduce((n, frame) => n + frame[7].length, 0) > 800);
    assert.equal(ws.extensions.includes('permessage-deflate'), compressed);
    await new Promise(resolve => setTimeout(resolve, 30));
    const sum = name => app.measurements.pending.get(name)?.sum || 0;
    const wire = sum('ws.wire_tx_bytes'), logical = sum('ws.tx_bytes');
    assert(wire > 0 && logical > 0);
    assert.equal(app.playtestResources().publicWebSocketBytes, wire);
    if (compressed) assert(wire < logical * .6, `${wire} / ${logical}`);
    else assert(wire >= logical && wire < logical + 1000);
    ws.send(JSON.stringify({ type: 'hello', name: '한글', wireVersion: WIRE_VERSION }));
    for (;;) {
      const [data, isBinary] = await once(ws, 'message');
      if (!isBinary) continue;
      const decoded = decodeBinary(new Uint8Array(data.buffer, data.byteOffset, data.length), snapshot.world.width);
      if (decoded.frames?.some(frame => frame[8].some(peer => peer[4] === '한글'))) break;
    }
    ws.send(JSON.stringify({ type: 'sync' }));
    for (;;) {
      const [data, isBinary] = await once(ws, 'message');
      if (isBinary && decodeBinary(new Uint8Array(data.buffer, data.byteOffset, data.length), snapshot.world.width).snapshot) break;
    }
  } finally { ws?.terminate(); await app.close(); }
});
