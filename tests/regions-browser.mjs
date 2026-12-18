// Vertical slice of region propagation in real Chromium: two browsers, input,
// overwrite, fading and ~3-minute expiry with a controlled clock, reconnect.
import assert from 'node:assert/strict';
import { devices, chromium } from 'playwright';
import { createTextworld } from '../server/index.js';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
const { userAgent } = devices['Pixel 7'];

let clock = 1_000_000;
// Wall-clock fading path (legacy and automatic glyphs; TEXTWORLD_WEATHERING=ttl).
const app = createTextworld({ storagePath: ':memory:', metricsEnabled: false, now: () => clock, weathering: { mode: 'ttl', backstopMs: 86400000, profile: {} } });
const { port } = await app.listen(0, '127.0.0.1');
const url = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const errors = [];
const check = label => console.log('PASS ' + label);
const inspect = page => page.evaluate(() => window.textworld.inspect());
const ready = page => page.waitForFunction(() => window.textworld?.inspect().connected);
const cellText = (page, x, y) => page.evaluate(({ x, y }) => window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.text ?? null, { x, y });
const waitCell = (page, x, y, text, timeout = 10000) => page.waitForFunction(({ x, y, text }) =>
  (window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.text ?? null) === text, { x, y, text }, { timeout });

try {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ userAgent, viewport: { width: 1200, height: 900 } })));
  const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
  for (const page of [a, b]) page.on('pageerror', e => errors.push(e.message));
  await Promise.all([a.goto(`${url}/#x=64&y=32`), b.goto(`${url}/#x=64&y=32`)]);
  await Promise.all([ready(a), ready(b)]);
  assert.ok((await inspect(a)).regionClock > 0 && (await inspect(b)).regionClock > 0);
  await a.waitForFunction(() => window.textworld.inspect().peers.length === 2);
  check('two browsers join over shared region frames and see each other');

  await a.mouse.click(600, 400); await a.keyboard.insertText('함께');
  await waitCell(b, 64, 32, '함'); await waitCell(b, 66, 32, '께');
  await a.waitForFunction(() => window.textworld.inspect().pending === 0);
  check('Korean input appears in the other browser; the author prediction is released by its ACK tick');

  await b.mouse.click(600, 400); await b.keyboard.insertText('X');
  await waitCell(a, 64, 32, 'X');
  assert.equal(await cellText(a, 65, 32), null, 'the overwritten two-cell glyph is removed whole');
  await waitCell(a, 66, 32, '께');
  check('overwrite replaces the addressed glyph without shifting its neighbour');

  const before = (await inspect(b)).freshness;
  // The test clock is frozen between jumps; any frame carries the server time.
  const nudge = async () => { await a.keyboard.press('ArrowDown'); await a.waitForTimeout(200); await a.keyboard.press('ArrowUp'); await a.waitForTimeout(200); };
  clock += 560_000; await nudge();
  await b.waitForFunction(old => JSON.stringify(window.textworld.inspect().freshness) !== old, JSON.stringify(before), { timeout: 5000 });
  assert.ok(Object.values((await inspect(b)).freshness).includes('minutes'));
  check('freshness fades locally from the shared time marker without age packets');

  clock += EXPIRY_AGE_MS + 10_000 - 560_000; await nudge();
  await waitCell(b, 64, 32, null, 15000); await waitCell(a, 66, 32, null, 15000);
  check('text expires after its lifetime in both browsers');

  // Drop every server connection: both browsers reconnect by themselves.
  for (const socket of app.wss.clients) socket.terminate();
  await Promise.all([a, b].map(page => page.waitForFunction(() => window.textworld.inspect().connected, null, { timeout: 15000 })));
  await a.waitForFunction(() => window.textworld.inspect().peers.length === 2);
  assert.ok((await inspect(a)).regionClock > 0);
  await Promise.all([a, b].map(page => page.waitForFunction(() => !window.textworld.inspect().connected, null, { timeout: 5000 }).catch(() => {})));
  await Promise.all([a, b].map(page => page.waitForFunction(() => window.textworld.inspect().connected, null, { timeout: 15000 })));
  await b.waitForTimeout(500);
  const { cursor } = await inspect(b);
  await b.mouse.click(600, 400); await b.keyboard.insertText('다시');
  await b.waitForFunction(() => window.textworld.inspect().pending === 0);
  await waitCell(a, cursor.x, cursor.y, '다');
  await a.waitForFunction(() => window.textworld.inspect().peers.length === 2);
  check('a reconnected browser receives a fresh region snapshot and live updates');
  assert.deepEqual(errors, []);
  check('no browser runtime errors');
} finally {
  await browser.close(); await app.close();
}
