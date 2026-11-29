// Keyboard geometry fixtures. The trace follows the same cell on screen in
// real browser frames. KEYBOARD_TEST_URL can point at a release for a read-only check.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, devices, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { readAssetRelease } from '../server/asset-release.js';

const origin = process.env.KEYBOARD_TEST_URL;
const release = process.env.VIEWPORT_BUILD && await readAssetRelease(resolve('.'), resolve(process.env.VIEWPORT_BUILD));
const app = origin ? null : createTextworld({ storagePath: ':memory:', now: () => 1_000_000, staticRelease: release || null });
const url = origin || 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port;
const failures = [];

async function checkTraceExport(page) {
  const button = page.getByRole('button', { name: '키보드 움직임 기록 복사' });
  assert.equal(await button.count(), 0, 'normal map has no recorder button');
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: {
    async writeText(value) {
      if (window.denyClipboard) throw Error('Clipboard permission denied');
      window.copiedTrace = value;
    },
  } }));
  const optIn = new URL(url);
  optIn.searchParams.set('keyboard-trace', '1'); optIn.hash = 'x=16&y=8';
  await page.goto(optIn.href);
  await page.waitForFunction(() => window.textworld?.inspect().connected);
  await button.waitFor(); await page.touchscreen.tap(174, 185);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 510 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => window.textworld.inspect().keyboardVisible && !window.textworld.inspect().viewportSettling);
  await button.tap(); await page.waitForFunction(() => !!window.copiedTrace);
  const report = JSON.parse(await page.evaluate(() => window.copiedTrace));
  assert.equal(report.format, 1); assert.ok(report.rows.length > 1 && report.rows.length <= 240);
  assert.ok(report.rows.every(row => row.length === report.columns.length && row.slice(2).every(Number.isFinite)));
  assert.ok(report.rows.some(row => row[1].includes('focus')));
  assert.ok(report.rows.some(row => row[1].includes('visual-resize')));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'input');
  await page.evaluate(() => { window.denyClipboard = true; });
  await button.tap();
  const link = page.getByRole('link', { name: '키보드 움직임 기록 저장' });
  await link.waitFor();
  const file = await link.evaluate(async a => (await fetch(a.href)).json());
  assert.deepEqual(file.columns, report.columns); assert.ok(file.rows.length >= report.rows.length);
}
try {
  for (const engine of origin ? [webkit] : [webkit, chromium]) {
    const options = engine === chromium ? { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] } : {};
    if (origin && process.env.HTTPS_PROXY) {
      const proxy = new URL(process.env.HTTPS_PROXY);
      options.proxy = { server: proxy.origin, username: decodeURIComponent(proxy.username), password: decodeURIComponent(proxy.password) };
    }
    const browser = await engine.launch(options);
    try {
      const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: !!origin });
      await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
      await page.goto(url + '/#x=16&y=8');
      await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
      if (origin && process.env.PUBLIC_REVISION) assert.equal(await page.evaluate(async () => (await (await fetch('/health', { cache: 'no-store' })).json()).revision), process.env.PUBLIC_REVISION);
      await page.touchscreen.tap(174, 185);
      const results = await page.evaluate(async () => {
        const input = document.querySelector('#input'), caret = document.querySelector('#cursor'), field = document.querySelector('#field');
        const original = window.textworld.inspect(), row = 26 * original.zoom;
        const nextFrame = () => new Promise(requestAnimationFrame);
        let screenPan = 0;
        const wait = async ms => {
          const start = performance.now();
          do { await nextFrame(); } while (performance.now() - start < ms);
        };
        function size(height, offset = 0, pageTop = offset + scrollY) {
          screenPan = offset;
          for (const [name, value] of Object.entries({ height, offsetTop: offset, pageTop })) {
            Object.defineProperty(visualViewport, name, { configurable: true, value });
          }
          visualViewport.dispatchEvent(new Event('resize'));
          visualViewport.dispatchEvent(new Event('scroll'));
        }
        async function settled() {
          const stop = performance.now() + 8000;
          do {
            await nextFrame();
            const state = window.textworld.inspect();
            if (!state.cameraActive && !state.viewportSettling && !state.cursorActive) { await nextFrame(); return; }
          } while (performance.now() < stop);
          throw Error('Keyboard did not settle');
        }
        async function measure(action) {
          const samples = [];
          let frame;
          const tick = () => {
            const box = caret.getBoundingClientRect(), fieldBox = field.getBoundingClientRect();
            const s = window.textworld.inspect();
            samples.push([box.top + box.height / 2 - screenPan,
              fieldBox.top + (original.cursor.y + .5 - s.camera.y) * row - screenPan]);
            frame = requestAnimationFrame(tick);
          };
          tick(); await action(); await settled(); cancelAnimationFrame(frame);
          const tracks = [0, 1].map(i => {
            const values = samples.map(pair => pair[i]), end = values.at(-1);
            const travel = values.slice(1).reduce((sum, v, k) => sum + Math.abs(v - values[k]), 0);
            return { detour: Math.round((travel - Math.abs(end - values[0])) / 2),
              range: Math.round(Math.max(...values) - Math.min(...values)), end: Math.round(end) };
          });
          const last = window.textworld.inspect();
          if (original.cursor.x !== last.cursor.x || original.cursor.y !== last.cursor.y || original.zoom !== last.zoom) throw Error('Address or zoom changed');
          return { detour: Math.max(...tracks.map(t => t.detour)), range: Math.max(...tracks.map(t => t.range)), end: tracks[0].end };
        }
        const interruptedOpen = await measure(async () => {
          size(650); await wait(145); size(530); await wait(32); size(398);
        });
        size(530); await settled();
        const onePixel = await measure(() => size(529));
        const candidates = await measure(async () => {
          for (const h of [519, 506, 493, 485]) { size(h); await wait(26); }
        });
        const transientBlur = await measure(async () => { input.blur(); await wait(140); input.focus({ preventScroll: true }); });
        const staleOrigin = await measure(async () => {
          size(485, 0, 82); await wait(40); size(485);
          size(485, 38); await wait(35); size(485); // real pan also moves the physical viewport
        });
        const staleHeight = await measure(async () => { size(844); await nextFrame(); size(485); });
        let bufferWrites = 0;
        const bitmap = new MutationObserver(records => { bufferWrites += records.length; });
        bitmap.observe(field, { attributes: true, attributeFilter: ['width', 'height'] });
        for (const width of [389.25, 390]) {
          Object.defineProperty(visualViewport, 'width', { configurable: true, value: width });
          visualViewport.dispatchEvent(new Event('resize')); await wait(42);
        }
        bitmap.disconnect();
        const retainedFocusClose = await measure(async () => {
          for (const h of [510, 556, 642, 730, 844]) { size(h); await wait(26); }
        });
        size(530); await settled();
        const restoredToolbar = await measure(async () => {
          input.blur();
          for (const h of [584, 665, 725, 748]) { size(h); await wait(26); }
        });
        return { interruptedOpen, onePixel, candidates, transientBlur, staleOrigin, staleHeight, retainedFocusClose, restoredToolbar, bufferWrites };
      });
      console.log(engine.name(), JSON.stringify(results));
      const expected = { interruptedOpen: 342, onePixel: 473, candidates: 429, transientBlur: 429, staleOrigin: 429, staleHeight: 429, retainedFocusClose: 363, restoredToolbar: 322 };
      for (const [name, end] of Object.entries(expected)) {
        const track = results[name];
        if (track.detour > 2 || Math.abs(track.end - end) > 1) failures.push({ engine: engine.name(), name, ...track });
      }
      if (results.bufferWrites) failures.push({ engine: engine.name(), bufferWrites: results.bufferWrites });
      if (!process.env.VIEWPORT_BUILD || release?.urls['/keyboard-trace.js']) await checkTraceExport(page);
    } finally { await browser.close(); }
  }
  assert.deepEqual(failures, [], 'The map and caret must follow the real movement without an excursion');
} finally { await app?.close(); }
