// World laws 3.1 in a real map: an event-weathered glyph arrives with its
// display stage, fades only when later public ink is written nearby (not with
// time), and a long press then confirm gives it a heart that lowers the stage.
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
  // Long press on the glyph, then confirm the heart.
  const box = await page.evaluate(([x, y]) => {
    const { camera } = window.textworld.inspect(), canvas = document.querySelector('canvas'), rect = canvas.getBoundingClientRect();
    const d = { w: rect.width / window.textworld.inspect().viewport.cols, h: rect.height / window.textworld.inspect().viewport.rows };
    return { x: rect.left + (x - camera.x + .5) * d.w, y: rect.top + (y - camera.y + .5) * d.h };
  }, [x0, y0]);
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
  await page.waitForTimeout(800);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForSelector('#care:not([hidden])', { timeout: 3000 });
  const preview = await page.textContent('#care-text');
  assert.ok(preview.includes('우리집'), 'the preview shows the run: ' + preview);
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/weathering-heart-iphone.png' });
  await page.tap('#care-give');
  await page.waitForFunction(([x, y, s]) => window.textworld.inspect().cells.find(c => c.x === x && c.y === y)?.stage === s, [x0, y0, Math.max(0, faded - 2)], { timeout: 5000 });
  assert.match(await page.textContent('#notice'), /하트/);
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(`PASS stage arrives, time does not fade, ink fades to ${faded}, long-press heart lowers it to ${Math.max(0, faded - 2)}`);
} finally {
  await browser.close();
  await app.close();
}
