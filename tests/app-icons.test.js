import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createStaticAssets } from '../server/static-assets.js';

const root = fileURLToPath(new URL('..', import.meta.url));

async function serveRepo(t) {
  const serve = createStaticAssets(root);
  const server = http.createServer((req, res) => serve(req, res, req.url.split('?')[0]).catch(() => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return path => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: server.address().port, path }, res => {
    const chunks = []; res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
  }).on('error', reject));
}
const pngSize = body => (assert.equal(body.subarray(1, 4).toString(), 'PNG'), [body.readUInt32BE(16), body.readUInt32BE(20)]);

test('the page names its favicon, home-screen icon and manifest, and each is served with its type', async t => {
  const get = await serveRepo(t);
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const link of ['<link rel="icon" href="/favicon.ico" sizes="32x32">', '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">', '<link rel="manifest" href="/manifest.webmanifest">'])
    assert.ok(html.includes(link), link);
  const ico = await get('/favicon.ico');
  assert.equal(ico.status, 200); assert.equal(ico.type, 'image/x-icon');
  assert.deepEqual([...ico.body.subarray(0, 6)], [0, 0, 1, 0, 1, 0], 'an icon file with one image');
  const svg = await get('/favicon.svg');
  assert.equal(svg.type, 'image/svg+xml');
  for (const color of ['#ff4fa3', '#2fd3a7']) assert.ok(svg.body.toString().includes(color), `B1 caret ${color}`);
  assert.deepEqual(pngSize((await get('/icons/apple-touch-icon.png')).body), [180, 180]);
  const manifest = await get('/manifest.webmanifest');
  assert.equal(manifest.type, 'application/manifest+json');
  const parsed = JSON.parse(manifest.body);
  assert.equal(parsed.name, 'Literally.');
  assert.ok(parsed.icons.some(icon => icon.purpose === 'maskable'), 'a full-bleed icon for masked launchers');
  for (const icon of parsed.icons) {
    const file = await get(icon.src);
    assert.equal(file.status, 200, icon.src); assert.equal(file.type, icon.type);
    assert.deepEqual(pngSize(file.body).join('x'), icon.sizes, icon.src);
  }
});
