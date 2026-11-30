import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';

test('browser WebSocket and operator requests require the same scheme and host as the page', async (t) => {
  const app = createTextworld({ storagePath: ':memory:', gmToken: 'test' });
  t.after(() => app.close());
  const { port } = await app.listen(0, '127.0.0.1'),
    host = '127.0.0.1:' + port;
  for (const origin of ['null', 'https://' + host, 'https://example.com']) {
    const status = await new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://' + host + '/ws', { origin });
      socket.once('unexpected-response', (req, res) => {
        res.resume();
        resolve(res.statusCode);
      });
      socket.on('error', reject);
    });
    assert.equal(status, 403);
    const res = await fetch('http://' + host + '/api/gm', { headers: { origin, authorization: 'Bearer test' } });
    assert.equal(res.status, 403);
  }
  const map = await fetch('http://' + host + '/');
  const cached = await fetch('http://' + host + '/', { headers: { 'if-none-match': map.headers.get('etag') } });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('content-security-policy'), map.headers.get('content-security-policy'));
});
