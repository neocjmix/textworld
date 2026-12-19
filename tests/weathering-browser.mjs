// World laws 3.1 in a real map: an event-weathered glyph arrives with its
// display stage, fades only when later public ink is written nearby (not with
// time), and a heart from the action button radiates around the cursor and
// lowers the stage of the glyphs it reaches; another participant sees it.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { devices, chromium } from 'playwright';
import { createTextworld } from '../server/index.js';

let now = 10_000_000;
const app = createTextworld({ storagePath: ':memory:', now: () => now, weathering: { mode: 'event', backstopMs: 86400_000, profile: {} } });
app.world.densityController.decide = () => ({ changed: false });
const X = 64, Y = 32;
let n = 0;
const put = (author, text, x, y) => app.world.applyWrite({ author, id: `t${n++}`, epoch: app.world.epoch, x, y, text });
// Align the target with the start of a 32x16 window so the fill lands in all its windows.
const x0 = 64, y0 = 32;
put('first', '우리집', x0, y0);
const url = 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
const errors = [];
const stageAt = (page, x, y) => page.evaluate(([x, y]) => window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.stage, [x, y]);
try {
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
  await page.goto(`${url}/#x=${x0 + 2}&y=${y0}`);
  await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady);
  await page.waitForFunction(([x, y]) => window.textworld.inspect().cells.some(c => c.x === x && c.y === y && c.text === '우'), [x0, y0]);
  assert.equal(await stageAt(page, x0, y0), 0, 'a fresh glyph arrives at full ink with a stage');
  now += 6 * 3600_000; // hours pass: nothing fades by time
  await page.waitForTimeout(1200);
  assert.equal(await stageAt(page, x0, y0), 0, 'time alone does not fade it');
  // Twelve other sessions write around it until it fades two steps.
  for (let i = 0; (app.world.weathering.stage(app.world.getCell(x0, y0)) ?? 0) < 3 && i < 200; i++) {
    put('p' + (i % 12), '가나다라마바사아', x0 + 16 * ((i >> 4) % 2), y0 + 1 + (i % 15));
    await new Promise(resolve => setImmediate(resolve));
  }
  const faded = app.world.weathering.stage(app.world.getCell(x0, y0));
  assert.ok(faded >= 3, 'later public ink faded it: stage ' + faded);
  await page.waitForFunction(([x, y, s]) => window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.stage === s, [x0, y0, faded]);
  const observer = await browser.newPage({ ...devices['iPhone 13'] });
  observer.on('pageerror', e => errors.push(e.message));
  await observer.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
  await observer.goto(`${url}/#x=${x0 + 4}&y=${y0 + 1}`);
  await observer.waitForFunction(() => window.textworld?.inspect().connected);
  // A plain tap runs the pinned action (jump by default) and opens nothing.
  assert.equal(await page.getAttribute('#action', 'data-action'), 'jump');
  await page.tap('#action');
  assert.equal(await page.isVisible('#action-menu'), false, 'a tap does not open the menu');
  await page.waitForTimeout(700);
  // Long press, slide onto 하트 without lifting, lift: chooses, pins and fires.
  const button = await page.locator('#action').boundingBox();
  const client = await page.context().newCDPSession(page);
  const at = (x, y) => [{ x, y, id: 7, radiusX: 3, radiusY: 3, force: 1 }];
  const cx = button.x + button.width / 2, cy = button.y + button.height / 2;
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cx, cy) });
  await page.waitForSelector('#action-menu:not([hidden])', { timeout: 2000 });
  const item = await page.locator('#action-menu [data-action="heart"]').boundingBox();
  const ix = item.x + item.width / 2, iy = item.y + item.height / 2;
  for (let step = 1; step <= 4; step++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(cx + (ix - cx) * step / 4, cy + (iy - cy) * step / 4) });
  // Touch moves are delivered with the next frame.
  await page.waitForFunction(() => document.querySelector('#action-menu [data-action="heart"]').classList.contains('highlighted'), null, { timeout: 1000 });
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/action-menu-iphone.png' });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await page.isVisible('#action-menu'), false, 'lifting on an item closes the menu');
  assert.equal(await page.getAttribute('#action', 'data-action'), 'heart', 'the chosen action is pinned to the button');
  assert.equal(await page.evaluate(() => localStorage.getItem('textworld-action')), 'heart');
  await page.waitForSelector('.heart-burst', { state: 'attached', timeout: 1000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'test-results/weathering-heart-iphone.png' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/weathering-heart-iphone-2.png' });
  await page.waitForFunction(([x, y, s]) => window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.stage === s, [x0, y0, Math.max(0, faded - 2)], { timeout: 5000 });
  await observer.waitForSelector('.heart-burst', { state: 'attached', timeout: 2000 });
  // The pinned heart fires again on a plain tap after its cooldown.
  await page.waitForSelector('.heart-burst', { state: 'detached', timeout: 3000 });
  const before = app.world.weathering.stage(app.world.getCell(x0, y0));
  await page.tap('#action');
  await page.waitForSelector('.heart-burst', { state: 'attached', timeout: 1000 });
  await page.waitForTimeout(300);
  // A heart counts once per glyph version: the stage does not drop again.
  assert.equal(app.world.weathering.stage(app.world.getCell(x0, y0)), before, 'a second heart on the same version adds nothing');
  // Long press then lift on the button keeps the menu open; a tap elsewhere closes it.
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cx, cy) });
  await page.waitForSelector('#action-menu:not([hidden])', { timeout: 2000 });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await page.isVisible('#action-menu'), true, 'lifting on the button keeps the menu open');
  await page.tap('#action-menu [data-action="jump"]');
  assert.equal(await page.getAttribute('#action', 'data-action'), 'jump', 'tapping an item in the open menu pins it');
  await page.reload();
  await page.waitForFunction(() => window.textworld?.inspect().connected);
  assert.equal(await page.getAttribute('#action', 'data-action'), 'jump', 'the pinned action survives a reload');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(`PASS stage arrives, time does not fade, ink fades to ${faded}; action button long-press slide picks heart, which radiates, lowers it to ${Math.max(0, faded - 2)}, shows to a peer, and persists`);
} finally {
  await browser.close();
  await app.close();
}
