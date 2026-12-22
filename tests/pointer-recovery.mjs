import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';

// A touch whose end never reaches the map (delivered to another element, a lost
// capture, a throwing capture call, an overlay appearing mid-gesture) must not
// linger. Otherwise every later single finger counts as a pinch: the map cannot
// pan, one finger zooms, and a tap never opens the keyboard.
const app = createTextworld({ storagePath: ':memory:' });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ ...devices['iPhone 13'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const failures = [];
const inspect = () => page.evaluate(() => {
  const i = window.textworld.inspect();
  return { cursor: i.cursor, zoom: i.zoom, focused: document.activeElement?.id === 'input' };
});
try {
  await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);
  await page.waitForFunction(() => window.textworld?.inspect().connected);
  await page.locator('#intro').waitFor({ state: 'hidden' });
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  async function oneFingerWorks(label) {
    await page.evaluate(() => document.activeElement?.blur());
    const before = await inspect();
    await touch('touchStart', [{ x: 200, y: 450, id: 1 }]);
    for (let k = 1; k <= 10; k++) { await touch('touchMove', [{ x: 200 - k * 15, y: 450 - k * 8, id: 1 }]); await page.waitForTimeout(20); }
    await touch('touchEnd', []); await page.waitForTimeout(600);
    const dragged = await inspect();
    await touch('touchStart', [{ x: 200, y: 450, id: 2 }]); await touch('touchEnd', []); await page.waitForTimeout(400);
    const tapped = await inspect();
    const problems = [];
    if (dragged.cursor.x === before.cursor.x && dragged.cursor.y === before.cursor.y) problems.push('one finger did not pan');
    if (dragged.zoom !== before.zoom) problems.push(`one finger zoomed ${before.zoom}→${dragged.zoom}`);
    if (!tapped.focused) problems.push('tap did not open the keyboard');
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${label}${problems.length ? ': ' + problems.join(', ') : ''}`);
    if (problems.length) failures.push(label);
  }
  await oneFingerWorks('a fresh map pans, keeps zoom and opens the keyboard on tap');

  // The end of a touch lands outside the map.
  await page.evaluate(() => {
    const canvas = document.getElementById('field');
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 901, pointerType: 'touch', isPrimary: true, clientX: 120, clientY: 300, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new PointerEvent('pointerup', { pointerId: 901, pointerType: 'touch', isPrimary: true, clientX: 120, clientY: 300, bubbles: true }));
  });
  await oneFingerWorks('a touch that ended outside the map leaves no phantom finger');

  // The end of a touch never arrives at all (capture lost, overlay, OS gesture).
  await page.evaluate(() => {
    const canvas = document.getElementById('field');
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 902, pointerType: 'touch', isPrimary: true, clientX: 140, clientY: 320, bubbles: true, cancelable: true }));
    canvas.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 902, pointerType: 'touch', bubbles: true }));
  });
  await oneFingerWorks('a touch whose end never arrives is dropped by the next gesture');

  // Pinch into the overview, lifting the fingers one at a time, then come back.
  // The first pinch stops at the minimum zoom; the second opens the overview.
  for (const pass of [0, 1]) {
    await touch('touchStart', [{ x: 45, y: 400, id: 3 }, { x: 345, y: 400, id: 4 }]);
    for (const d of [120, 80, 50, 32, 24]) { await touch('touchMove', [{ x: 195 - d, y: 400, id: 3 }, { x: 195 + d, y: 400, id: 4 }]); await page.waitForTimeout(60); }
    await touch('touchEnd', [{ x: 171, y: 400, id: 3 }]);
    // Lift the second finger while the spring is just beyond the minimum.
    if (!pass) await page.waitForFunction(() => textworld.inspect().zoom > .6, null, {timeout: 2000});
    else await page.waitForTimeout(80);
    await touch('touchEnd', []); await page.waitForTimeout(pass ? 1200 : 430);
    if (!pass) assert.equal((await inspect()).zoom, .6, 'the last finger cannot leave the spring above the minimum');
  }
  await page.waitForFunction(() => !document.getElementById('overview').hidden, null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  await oneFingerWorks('after the overview closes the map pans and taps type again');
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, [], `pointer recovery failures: ${failures.join('; ')}`);
  console.log('pointer recovery: ok');
} finally { await browser.close(); await app.close(); }
