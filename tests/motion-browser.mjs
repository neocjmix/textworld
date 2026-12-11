import { createServerDecoder, clientMessage } from './server-message.js';
// Real Chromium pointer/wheel/touch integration. This is not a physical device
// or OS-trackpad validation; native wheel tails are supplied explicitly below.
import assert from 'node:assert/strict';
import { devices, chromium } from 'playwright';
import { createTextworld } from '../server/index.js';
const { userAgent } = devices['Pixel 7'];

const app = createTextworld({ storagePath: ':memory:', now: () => 1_000_000 });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const url = `http://127.0.0.1:${port}/#x=64&y=32`, checks = [], errors = [];
const state = page => page.evaluate(() => window.textworld.inspect());
const check = label => { checks.push(label); console.log(`PASS ${label}`); };
const wrap = (n, extent) => ((n % extent) + extent) % extent;
const settled = page => page.waitForFunction(() => {
  const s = window.textworld.inspect();
  return !s.motionActive && !s.cameraActive && !s.cursorActive;
});
async function ready(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000); await page.goto(url);
  await page.waitForFunction(() => {
    const s = window.textworld?.inspect();
    return s?.connected && s.cursor.x === 64 && s.cursor.y === 32;
  });
  // Canvas requests unicode-range parts when the snapshot first paints.
  // Start the timed gesture after that download and initial camera settle.
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
  });
  await settled(page);
}
async function centered(page) {
  await settled(page);
  await attachedCursor(page);
  const s = await state(page);
  for (const [axis, extent, span] of [['x', s.world.width, s.viewport.cols], ['y', s.world.height, s.viewport.rows]]) {
    const error = wrap(s.camera[axis] + span * (axis === 'y' ? .43 : .5) - s.cursor[axis] - .5 + extent / 2, extent) - extent / 2;
    assert.ok(Math.abs(error) < 1e-6,
      `${axis}: settled cursor must return to screen center; offset=${error} cells, cursor=${JSON.stringify(s.cursor)}, camera=${JSON.stringify(s.camera)}`);
  }
}
async function attachedCursor(page) {
  // The input target follows the logical address on every frame. The visible
  // outline eases toward it and must meet it when the transition ends.
  const geometry = await page.evaluate(() => {
    const s = window.textworld.inspect();
    const field = document.getElementById('field').getBoundingClientRect();
    const cursor = document.getElementById('cursor').getBoundingClientRect();
    const css = getComputedStyle(document.getElementById('app'));
    return { state: s, target: { x: parseFloat(css.getPropertyValue('--cursor-x')), y: parseFloat(css.getPropertyValue('--cursor-y')) },
      field: { x: field.x, y: field.y, width: field.width, height: field.height },
      cursor: { x: cursor.x, y: cursor.y, width: cursor.width, height: cursor.height },
    };
  });
  const { state: s, field, cursor, target } = geometry;
  assert.ok(cursor.width > 0 && cursor.height > 0, 'the actual writing cursor must be visible');
  for (const [axis, dimension, extent, span] of [
    ['x', 'width', s.world.width, s.viewport.cols], ['y', 'height', s.world.height, s.viewport.rows],
  ]) {
    const cellPixels = field[dimension] / span;
    const targetCell = s.camera[axis] + target[axis] / cellPixels - .5;
    const error = wrap(targetCell - s.cursor[axis] + extent / 2, extent) - extent / 2;
    assert.ok(Math.abs(error * cellPixels) < .1, `${axis}: input target detached from its world cell`);
    if (!s.cursorActive) {
      const center = cursor[axis] + cursor[dimension] / 2 - field[axis];
      assert.ok(Math.abs(center - target[axis]) < .1, `${axis}: settled outline misses its input target`);
    }
    assert.ok(cursor[axis] >= field[axis] - 1 && cursor[axis] + cursor[dimension] <= field[axis] + field[dimension] + 1,
      `${axis}: moving cursor must stay inside the visible map`);
  }
}
async function location(page, x = 64, y = 32) {
  await page.evaluate(({ x, y }) => {
    history.replaceState(null, '', location.pathname);
    location.hash = `x=${x}&y=${y}`;
  }, { x, y });
  await page.waitForFunction(({ x, y }) => {
    const s = window.textworld.inspect(); return s.cursor.x === x && s.cursor.y === y && !s.motionActive && !s.cameraActive;
  }, { x, y });
}
async function mouseFlick(page) {
  await page.evaluate(() => {
    window.flickTrace = [];
    const field = document.getElementById('field');
    const record = event => {
      window.flickTrace.push({ type: event.type, time: performance.now(), x: event.clientX, y: event.clientY });
      if (event.type === 'pointerup') {
        for (const type of ['pointerdown', 'pointermove', 'pointerup']) field.removeEventListener(type, record);
      }
    };
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) field.addEventListener(type, record);
  });
  await page.mouse.move(600, 450); await page.mouse.down();
  for (let i = 1; i <= 5; i++) {
    await page.waitForTimeout(20);
    await page.mouse.move(600 - 18 * i, 450 - 12 * i);
  }
  await page.mouse.up();
  const active = (await state(page)).motionActive;
  assert.equal(active, true, `a timed flick must release with momentum; ${JSON.stringify(await page.evaluate(() => window.flickTrace))}`);
}
async function stable(page, duration = 200) {
  const before = (await state(page)).cursor;
  await page.waitForTimeout(duration);
  assert.deepEqual((await state(page)).cursor, before, 'cancelled motion must not move later');
  await centered(page);
}

try {
  const first = await browser.newContext({ userAgent, viewport: { width: 1200, height: 900 } });
  const second = await browser.newContext({ userAgent });
  const a = await first.newPage(), b = await second.newPage();
  let actor;
  a.on('websocket', socket => { const decode = createServerDecoder(); socket.on('framereceived', frame => {
    for (const msg of decode(frame.payload)) if (msg.type === 'snapshot') actor = msg.selfId;
  }); });
  await Promise.all([ready(a), ready(b)]);
  await mouseFlick(a);
  const released = (await state(a)).cursor;
  await a.waitForFunction(before => {
    const s = window.textworld.inspect(); return s.cursor.x !== before.x && s.cursor.y !== before.y;
  }, released);
  await attachedCursor(a); await settled(a); await centered(a);
  const final = (await state(a)).cursor;
  await b.waitForFunction(({ actor, final }) => window.textworld.inspect().peers.some(peer => peer.id === actor && peer.x === final.x && peer.y === final.y), { actor, final });
  await stable(a);
  check('diagonal mouse flick keeps its input target on the cell, settles its visible cursor and sends final presence');

  await location(a); await mouseFlick(a); await a.keyboard.type('K');
  await attachedCursor(a);
  await a.waitForFunction(() => window.textworld.inspect().pending === 0);
  assert.equal((await state(a)).motionActive, false);
  await stable(a);
  check('physical typing immediately stops inertia before writing');

  await location(a); await mouseFlick(a);
  const ime = await first.newCDPSession(a);
  await ime.send('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 });
  await attachedCursor(a);
  assert.equal((await state(a)).motionActive, false); await stable(a);
  await ime.send('Input.insertText', { text: '한' });
  await a.waitForFunction(() => window.textworld.inspect().pending === 0);
  await stable(a);
  check('native IME composition stops movement before candidate input begins');

  await location(a);
  const dimensions = await a.evaluate(() => {
    const field = document.getElementById('field').getBoundingClientRect(), s = window.textworld.inspect();
    return { x: field.width / s.viewport.cols, y: field.height / s.viewport.rows };
  });
  await a.mouse.move(600, 450);
  // Three decreasing deltas represent the tail already produced by an OS.
  for (const weight of [.5, .3, .2]) {
    await a.mouse.wheel(dimensions.x * 10 * weight, dimensions.y * 4 * weight);
    await attachedCursor(a);
    await a.waitForTimeout(20);
  }
  await settled(a);
  assert.deepEqual((await state(a)).cursor, { x: 74, y: 36 });
  await stable(a);
  check('wheel smoothing consumes exactly the supplied OS momentum without a second fling');

  await location(a); await mouseFlick(a); await a.locator('#field').dispatchEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true });
  assert.equal((await state(a)).motionActive, false); await stable(a);
  await location(a); await mouseFlick(a); await location(a, 40, 20); await stable(a);
  check('zoom and coordinate navigation cancel old inertial movement');

  await location(a); await mouseFlick(a);
  // Visibility change is explicit here; the unit suite separately verifies a
  // long suspended animation frame without an explicit visibility event.
  await a.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal((await state(a)).motionActive, false); await stable(a);
  await a.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await stable(a);
  check('hiding and restoring the page cannot resume old inertia');

  const mobileContext = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mobile = await mobileContext.newPage(); await ready(mobile);
  const beforeTap = (await state(mobile)).cursor;
  await mobile.touchscreen.tap(130, 330);
  assert.equal(await mobile.evaluate(() => document.activeElement.id), 'input');
  assert.deepEqual((await state(mobile)).cursor, beforeTap);
  assert.equal((await state(mobile)).motionActive, false);
  const touch = await mobileContext.newCDPSession(mobile);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: 250, y: 420 }] });
  for (let i = 1; i <= 5; i++) {
    await mobile.waitForTimeout(20);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: 250 - 18 * i, y: 420 - 12 * i }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal((await state(mobile)).motionActive, true);
  await mobile.touchscreen.tap(130, 330);
  assert.equal((await state(mobile)).motionActive, false); await stable(mobile);
  check('touch tap opens native typing without drifting; a later tap stops a touch fling');

  await location(mobile);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: 140, y: 330 }] });
  await mobile.waitForTimeout(20);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: 120, y: 320 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: 120, y: 320 }, { id: 2, x: 240, y: 320 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: 100, y: 320 }, { id: 2, x: 260, y: 320 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id: 1, x: 100, y: 320 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal((await state(mobile)).motionActive, false); await stable(mobile);
  check('pinching and releasing the remaining finger never reuse pre-pinch velocity');

  const reducedContext = await browser.newContext({ userAgent, viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
  const reduced = await reducedContext.newPage(); await ready(reduced);
  await reduced.mouse.move(600, 450); await reduced.mouse.down();
  for (let i = 1; i <= 4; i++) { await reduced.waitForTimeout(20); await reduced.mouse.move(600 - 18 * i, 450 - 12 * i); }
  await reduced.mouse.up();
  assert.equal((await state(reduced)).motionActive, false); await stable(reduced);
  const beforeWheel = await state(reduced);
  await reduced.mouse.wheel(24, 30);
  await reduced.waitForFunction(before => {
    const s = window.textworld.inspect(); return s.cursor.x !== before.x || s.cursor.y !== before.y;
  }, beforeWheel.cursor);
  assert.equal((await state(reduced)).motionActive, false); await stable(reduced);
  check('reduced-motion keeps direct drag and wheel navigation while disabling coasting');

  assert.deepEqual(errors, []); check('no browser runtime errors during motion and native focus changes');
  console.log(JSON.stringify({ passed: checks.length, checks }));
} finally { await browser.close(); await app.close(); }
