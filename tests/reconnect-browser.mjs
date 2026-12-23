// Reconnection keeps the participant and its unacknowledged input:
// a broken link resumes the same session; a deploy (graceful restart) replays
// what the old process never handled on the new one.
import assert from 'node:assert/strict';
import { devices, chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTextworld } from '../server/index.js';

const { userAgent } = devices['Pixel 7'];
const directory = await mkdtemp(join(tmpdir(), 'textworld-reconnect-'));
const storagePath = join(directory, 'world.sqlite');
const boot = () => {
  const app = createTextworld({ storagePath });
  app.world.densityController.decide = () => ({ changed: false, reason: 'test' });
  return app;
};
let app = boot();
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
const inspect = page => page.evaluate(() => window.textworld.inspect());
const row = async (page, y = 32) => (await inspect(page)).localCells.filter(cell => cell.y === y && cell.text)
  .sort((a, b) => a.x - b.x).map(cell => cell.text).join('');
const stored = (y = 32) => [...app.world.cells.values()].filter(cell => cell.y === y && cell.text)
  .sort((a, b) => a.x - b.x).map(cell => cell.text).join('');
const settled = page => page.waitForFunction(() => { const s = window.textworld.inspect(); return s.connected && s.pending === 0; }, null, { timeout: 8000 });
const checks = [];
try {
  const page = await browser.newPage({ userAgent, viewport: { width: 390, height: 844 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);
  await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
  await page.locator('#input').focus();
  await page.keyboard.insertText('가'); await settled(page);
  const session = (await inspect(page)).selfId;
  assert.equal(await page.locator('#update-button').isHidden(), true, 'no update banner on a current page');
  assert.ok(session);
  assert.equal(await page.locator('#connection').count(),0);
  const status = page.locator('#notice');
  assert.ok(await status.isHidden());
  const tools = await page.locator('.map-actions').boundingBox();

  // 1. The link breaks without a close frame right after an input left.
  await page.keyboard.insertText('나');
  const broke = Date.now();
  for (const socket of app.wss.clients) socket.terminate();
  await page.waitForFunction(() => !window.textworld.inspect().connected);
  assert.ok(await status.isHidden(), 'brief disconnect stays quiet');
  await settled(page);
  assert.ok(await status.isHidden());
  const resumedAfter = Date.now() - broke;
  assert.equal((await inspect(page)).selfId, session, 'the same participant continues');
  assert.ok(resumedAfter < 1500, `a broken link reconnects at once (${resumedAfter}ms)`);
  await page.locator('#input').focus();
  await page.keyboard.insertText('다'); await settled(page);
  assert.equal(stored(), '가나다', 'nothing lost or applied twice across the broken link');
  assert.equal(await row(page), '가나다');
  checks.push('a broken link resumes the same participant without loss or duplicates');

  // 2. A deploy: the old process stops reading, then shuts down gracefully.
  // The input it never handled is replayed on the next process.
  for (const socket of app.wss.clients) socket.removeAllListeners('message');
  await page.keyboard.insertText('라');
  await page.waitForFunction(() => window.textworld.inspect().pending > 0);
  const old = app; await old.close();
  await page.waitForFunction(() => !window.textworld.inspect().connected);
  assert.equal(await row(page), '가나다라', 'the unhandled input stays visible while reconnecting');
  await status.waitFor({state:'visible',timeout:3000});
  assert.equal(await status.textContent(),'재연결 중');
  assert.deepEqual(await page.locator('.map-actions').boundingBox(),tools);
  const toast = await status.boundingBox(), action = await page.locator('#action').boundingBox();
  assert.ok(Math.abs(toast.y + toast.height / 2 - action.y - action.height / 2) < 0.1);
  app = boot(); await app.listen(port, '127.0.0.1');
  const listening = Date.now();
  await settled(page);
  const restartedAfter = Date.now() - listening;
  assert.ok(await status.isHidden());
  assert.deepEqual(await page.locator('.map-actions').boundingBox(),tools);
  assert.ok(restartedAfter < 2500, `the browser returns soon after the new process listens (${restartedAfter}ms)`);
  await page.waitForFunction(() => window.textworld.inspect().cells.filter(c => c.y === 32 && c.text).length >= 4, null, { timeout: 5000 });
  assert.equal(stored(), '가나다라', 'the unhandled input was replayed on the new process');
  await page.locator('#input').focus();
  await page.keyboard.insertText('마'); await settled(page);
  assert.equal(stored(), '가나다라마', 'writing continues from the same place');
  checks.push('a graceful restart replays the input the old process never handled');
  // 3. The server stops accepting this page's wire version: with nothing in
  // flight the page reloads itself onto the new build at the same cursor.
  const before = (await inspect(page)).cursor;
  await page.route('**/version', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ build: 'next-build', wire: 999 }) }));
  const reloaded = page.waitForEvent('load');
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await reloaded;
  await page.unroute('**/version');
  await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().pending === 0);
  const after = await page.evaluate(() => ({ search: location.search, cursor: window.textworld.inspect().cursor }));
  assert.equal(after.search, '', 'the cache-busting parameter is removed');
  assert.deepEqual(after.cursor, before, 'the reload returns to the same cursor');
  checks.push('a required update reloads by itself and returns to the same cursor');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checks }));
} catch (error) { console.error(error); process.exitCode = 1; } finally {
  await browser.close(); await app.close().catch(() => {}); await rm(directory, { recursive: true, force: true });
}
