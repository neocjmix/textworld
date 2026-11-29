// Replay a docked keyboard's interleaved visualViewport events in two engines.
// The geometry is controlled here; neither engine launches an iOS keyboard.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, devices, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { readAssetRelease } from '../server/asset-release.js';

const staticRelease = process.env.VIEWPORT_BUILD ? await readAssetRelease(resolve('.'), resolve(process.env.VIEWPORT_BUILD)) : null;
const app = createTextworld({ storagePath: ':memory:', now: () => 1000000, staticRelease });
const { port } = await app.listen(0, '127.0.0.1');
const opening = [[820,0],[775,0],[725,5],[683,12],[635,28],[573,43],[516,66],[461,91],[416,58],[398,0]];
const closing = [[416,19],[465,38],[519,67],[573,48],[636,39],[682,33],[725,12],[778,0],[819,0],[844,0]];

async function transition(page, steps, blur) {
  return page.evaluate(async ({ steps, blur }) => {
    const field = document.getElementById('field'), host = document.getElementById('input');
    const first = window.textworld.inspect(), positions = [], cursors = [];
    let running = true, backingWrites = 0;
    const changes = new MutationObserver(records => { backingWrites += records.length; });
    changes.observe(field, { attributes: true, attributeFilter: ['width', 'height'] });
    const sample = () => {
      const state = window.textworld.inspect(), rect = field.getBoundingClientRect();
      // Screen rather than document coordinates: Safari can pan the visual
      // viewport independently of the document during the same keyboard slide.
      positions.push(rect.top - visualViewport.offsetTop + (first.cursor.y + .5 - state.camera.y) * 26);
      const cursor = document.getElementById('cursor').getBoundingClientRect();
      cursors.push(cursor.top + cursor.height / 2 - visualViewport.offsetTop);
      if (running) requestAnimationFrame(sample);
    };
    sample();
    for (const [i, [height, offsetTop]] of steps.entries()) {
      if (blur && i === 1) host.blur();
      Object.defineProperty(visualViewport, 'height', { value: height, configurable: true });
      Object.defineProperty(visualViewport, 'offsetTop', { value: offsetTop, configurable: true });
      Object.defineProperty(visualViewport, 'pageTop', { value: scrollY + offsetTop, configurable: true });
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      await new Promise(done => setTimeout(done, 32));
    }
    await window.afterKeyboardSettles();
    running = false; changes.disconnect();
    const last = window.textworld.inspect();
    function reverse(values) {
      const travel = values.slice(1).reduce((sum, n, i) => sum + Math.abs(n - values[i]), 0);
      return Math.round((travel - Math.abs(values.at(-1) - values[0])) / 2);
    }
    return { mapReversePx: reverse(positions), cursorReversePx: reverse(cursors), backingWrites,
      endY: positions.at(-1), cursorUnchanged: first.cursor.x === last.cursor.x && first.cursor.y === last.cursor.y,
      zoom: last.zoom, keyboardVisible: last.keyboardVisible };
  }, { steps, blur });
}

// A UIKit slide may expose a new size without an event, or only publish
// the final size. Use the normal touch entry and sample the actual UI on each
// paint. The fixture's physical screen origin is independent of the API value
// that deliberately glitches for one frame.
async function lateOpen(page, delivery) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const field = document.querySelector('#field'), caret = document.querySelector('#cursor');
    const gps = document.querySelector('#gps'), host = document.querySelector('#input');
    const start = window.textworld.inspect();
    let sampling = true, tapped, reported, notified, hostAtFocus;
    const frames = [];
    document.addEventListener('pointerup', () => { tapped = performance.now(); }, { capture: true, once: true });
    host.addEventListener('focus', () => { hostAtFocus = host.getBoundingClientRect().bottom; }, { once: true });
    function sample() {
      const camera = window.textworld.inspect().camera;
      frames.push({ t: performance.now(), map: field.getBoundingClientRect().top + (start.cursor.y + .5 - camera.y) * 26,
        caret: caret.getBoundingClientRect().top + caret.offsetHeight / 2, gps: gps.getBoundingClientRect().bottom });
      if (sampling) requestAnimationFrame(sample);
    }
    sample();
    const set = (name, value) => Object.defineProperty(visualViewport, name, { value, configurable: true });
    const resize = () => visualViewport.dispatchEvent(new Event('resize'));
    window.simulateLateOpen = async delivery => {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const paints = async count => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); };
      const cursorY = () => caret.getBoundingClientRect().top + caret.offsetHeight / 2;
      await Promise.all([wait(delivery === 'silent' ? 105 : 255), paints(5)]);
      const beforeReading = cursorY();
      set('height', 300); reported = performance.now();
      // Cold: a read can see geometry well before the first resize event.
      if (delivery === 'silent') await Promise.all([wait(155), paints(6)]);
      const beforeEvent = cursorY();
      notified = performance.now(); resize();
      set('offsetTop', 76); // A stale layout-relative offset, page origin is still zero.
      visualViewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      set('offsetTop', 0); visualViewport.dispatchEvent(new Event('scroll'));
      await window.afterKeyboardSettles();
      sampling = false;
      const metrics = key => {
        const values = frames.map(f => f[key]), steps = values.slice(1).map((v, i) => v - values[i]);
        const total = steps.reduce((n, d) => n + Math.abs(d), 0);
        return { maxStep: Math.round(Math.max(...steps.map(Math.abs))), reverse: Math.round((total - Math.abs(values.at(-1) - values[0])) / 2),
          intermediate: values.filter(n => n < Math.max(values[0], values.at(-1)) - 2 && n > Math.min(values[0], values.at(-1)) + 2).length,
          end: Math.round(values.at(-1)), onset: Math.round((frames.find(f => Math.abs(f[key] - values[0]) > 1)?.t ?? Infinity) - tapped) };
      };
      const end = window.textworld.inspect();
      return { map: metrics('map'), caret: metrics('caret'), gps: metrics('gps'), hostAtFocus,
        movementBeforeReading: Math.round(frames[0].caret - beforeReading), movementBeforeEvent: Math.round(frames[0].caret - beforeEvent),
        reportedAfterTap: Math.round(reported - tapped), eventAfterTap: Math.round(notified - tapped),
        addressedCellUnchanged: start.cursor.x === end.cursor.x && start.cursor.y === end.cursor.y,
        focus: document.activeElement === host };
    };
  });
  await page.touchscreen.tap(165, 180);
  return page.evaluate(mode => window.simulateLateOpen(mode), delivery);
}

async function checkLateKeyboard(page) {
  const cold = await lateOpen(page, 'silent');
  await transition(page, closing, true);
  const warm = await lateOpen(page, 'late');
  await page.reload();
  await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
  const firstLate = await lateOpen(page, 'late');
  console.log('late keyboard', JSON.stringify({ cold, warm, firstLate }));
  for (const result of [cold, warm, firstLate]) {
    assert.ok(result.focus && result.addressedCellUnchanged);
    assert.equal(result.caret.end, 244); assert.equal(result.map.end, 244);
    assert.ok(result.hostAtFocus < 100, 'Safari must see a stationary, already-visible editing host at touch focus');
    for (const track of [result.map, result.caret]) {
      assert.ok(track.maxStep <= 26, 'one frame must not teleport the addressed cell');
      assert.ok(track.reverse <= 2, 'the addressed cell must not rebound');
    }
    // CSS transform continues on the compositor even between JS samples.
    assert.ok(result.gps.intermediate >= 2 && result.gps.maxStep < 540, 'the GPS control must travel through intermediate positions');
  }
  assert.ok(cold.movementBeforeEvent > 2, 'read available geometry before the delayed resize event');
  assert.ok(warm.movementBeforeReading > 2 && warm.movementBeforeReading <= 14, 'use the last measured size for bounded early movement');
  assert.equal(firstLate.movementBeforeReading, 0, 'a first tap without geometry must not guess the keyboard height');
}

async function checkDocumentScroll(page) {
  // Give the browser a genuinely scrollable document, as can happen when
  // WebKit reveals the focused caret. Keep visualViewport getters native.
  const before = await page.locator('#cursor').boundingBox();
  await page.addStyleTag({ content: 'html, body { height: 1800px; overflow: visible; }' });
  await page.evaluate(() => scrollTo(0, 80));
  await page.waitForFunction(() => scrollY >= 79 && Math.abs(document.querySelector('#app').getBoundingClientRect().top) < 1);
  const after = await page.locator('#cursor').boundingBox();
  assert.ok(Math.abs(after.y - before.y) <= 1, 'a real document scroll must not move the same cell on screen');
  await page.evaluate(() => scrollTo(0, 0));
}

async function checkFirstVisitLogo(page) {
  const mark = page.locator('#intro .intro-mark');
  await mark.waitFor();
  const before = await mark.boundingBox();
  await page.touchscreen.tap(165, 180);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { value: 300, configurable: true });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => document.querySelector('#field').getBoundingClientRect().height === 300);
  const after = await mark.boundingBox();
  assert.ok(after && Math.abs(before.y - after.y) < 1, 'the first-visit logo must not jump when the keyboard clips the map');
  await page.locator('#intro').waitFor({ state: 'hidden' });
  await page.reload();
  await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
}
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] } : {});
    try {
      const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
      await page.addInitScript(() => {
        window.afterKeyboardSettles = async () => {
          const deadline = performance.now() + 7000;
          do {
            await new Promise(requestAnimationFrame);
            const s = window.textworld.inspect();
            if (!s.viewportSettling && !s.cameraActive && !s.cursorActive) break;
            if (performance.now() > deadline) throw Error('keyboard geometry did not settle');
          } while (true);
          await new Promise(requestAnimationFrame);
        };
      });
      await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);
      await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
      await checkFirstVisitLogo(page);
      await checkLateKeyboard(page);
      await page.reload();
      await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
      await checkDocumentScroll(page);
      await page.reload();
      await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
      await page.locator('#input').focus();
      const open = await transition(page, opening, false), close = await transition(page, closing, true);
      console.log(engine.name(), JSON.stringify({ open, close }));
      for (const result of [open, close]) {
        assert.equal(result.cursorUnchanged, true); assert.equal(result.zoom, 1);
        assert.ok(result.mapReversePx <= 2 && result.cursorReversePx <= 2, 'keyboard motion must not double back');
        assert.equal(result.backingWrites, 0, 'the keyboard must clip the existing pixel buffer');
      }
      assert.equal(open.keyboardVisible, true); assert.ok(Math.abs(open.endY - 342) < 1);
      assert.equal(close.keyboardVisible, false); assert.ok(Math.abs(close.endY - 844 * .43) < 1);
      if (engine === webkit) {
        // Desktop-mode iPadOS uses a Macintosh UA, even with an external keyboard.
        const ipad = await browser.newContext({ ...devices['Desktop Safari'], hasTouch: true });
        await ipad.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }));
        const tablet = await ipad.newPage();
        await tablet.goto(`http://127.0.0.1:${port}/index.html#x=13&y=4`);
        await tablet.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().cursor.x === 13);
        assert.equal(await tablet.locator('#mobile-only').isVisible(), false);
        assert.equal(await tablet.locator('#notice').textContent(), '');
        await ipad.close();
        console.log('webkit desktop-mode iPad entered at the shared cell');
      }
    } finally { await browser.close(); }
  }
} finally { await app.close(); }
