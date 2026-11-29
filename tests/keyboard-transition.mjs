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
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      await new Promise(done => setTimeout(done, 32));
    }
    await new Promise(done => setTimeout(done, 1100));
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
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] } : {});
    try {
      const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
      await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);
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
