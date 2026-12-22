// Keyboard geometry fixtures. The trace follows the same cell on screen in
// real browser frames. KEYBOARD_TEST_URL can point at a release for a read-only check.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { chromium, devices, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { readAssetRelease } from '../server/asset-release.js';

const origin = process.env.KEYBOARD_TEST_URL;
const release = process.env.VIEWPORT_BUILD && await readAssetRelease(resolve('.'), resolve(process.env.VIEWPORT_BUILD));
const app = origin ? null : createTextworld({ storagePath: ':memory:', now: () => 1_000_000, staticRelease: release || null });
const url = origin || 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port;
const failures = [];

async function openPhoneMap(page) {
  // Chromium keeps both focus and overridden getters on a fragment-only
  // navigation. Each independent fixture needs a new document and a cold tap.
  await page.goto('about:blank');
  await page.setViewportSize({ width: 402, height: 714 });
  await page.goto(url + '/#x=16&y=8');
  await page.waitForFunction(() => window.textworld?.inspect().connected && !window.textworld.inspect().cameraActive);
}

// Change the browser window itself. There are no overridden viewport getters
// or explicit map heights on this page. Playwright cannot raise an iOS IME.
async function checkLayoutResize(page, engine) {
  await openPhoneMap(page);
  await page.touchscreen.tap(165, 180);
  await page.waitForFunction(() => document.activeElement.id === 'input');
  const first = await page.evaluate(() => window.textworld.inspect().cursor);
  const backing = await page.locator('#field').evaluate(field => field.height);
  const rows = [];
  for (const height of [651, 507, 267, 113, 74, 714]) {
    await page.setViewportSize({ width: 402, height });
    await page.waitForFunction(height => {
      const s = window.textworld.inspect();
      return document.querySelector('#app').clientHeight === height && !s.viewportSettling && !s.cameraActive && !s.cursorActive
        && Math.abs(s.viewport.rows * 26 * s.zoom - height) < .1
        && s.keyboardPlacement === (height === 714 ? 'reading' : 'layout');
    }, height, { timeout: 6000 }).catch(async error => {
      const actual = await page.evaluate(() => {
        const s = window.textworld.inspect();
        return { dom: document.querySelector('#app').clientHeight, visible: visualViewport.height, scale: visualViewport.scale,
          field: document.querySelector('#field').clientHeight, placement: s.keyboardPlacement,
          settling: s.viewportSettling, camera: s.cameraActive, focus: document.activeElement.id };
      });
      throw Error(`${engine} layout height ${height}: ${JSON.stringify(actual)}`, { cause: error });
    });
    const result = await page.evaluate(() => {
      const app = document.querySelector('#app'), field = document.querySelector('#field');
      const caret = document.querySelector('#cursor').getBoundingClientRect();
      return { dom: app.clientHeight, map: field.clientHeight, caret: Math.round(caret.top + caret.height / 2),
        clip: app.style.getPropertyValue('--app-height'), cursor: window.textworld.inspect().cursor };
    });
    const y = height === 714 ? 714 * .43 : Math.max(height / 2, height - 56);
    assert.deepEqual(result, { dom: height, map: height, caret: Math.round(y), clip: '', cursor: first });
    assert.equal(await page.locator('#field').evaluate(field => field.height), backing);
    rows.push([height, result.caret]);
  }
  console.log(engine, 'CSS layout and cursor', JSON.stringify(rows));
}

// Geometry and intervals from the two openings of a 402 × 714 iPhone.
// Inject only browser readings. The actual tap, map, caret and GPS use the app.
async function replayPhoneOpenings(page, engine) {
  await openPhoneMap(page);
  assert.match(await page.locator('meta[name="viewport"]').getAttribute('content'), /interactive-widget=resizes-content/);
  const first = [[95,406], [179,178], [345,406]], second = [[84,406], [180,178], [346,406]];
  const persistent = second.slice(0,2);
  for (const [name, steps, layouts, endY, expectedPlacement] of [
    ['first-native', first, [406,406,406], 350, 'layout'],
    ['second-native', second, [406,406,406], 350, 'layout'],
    ['switch-while-open', [[84,406], [1000,178], [1166,406]], [406,406,406], 350, 'layout'],
    ['paused-slide', [[84,600], [229,500], [329,336]], [600,500,336], 280, 'layout'],
    ['visual-only', first, [714,714,714], 307, 'reveal'],
    ['layout-reversal', second, [406,178,406], null, 'reveal'],
    ['persistent-visual', persistent, [714,714], 122, 'reveal'],
    ['persistent-native', persistent, [406,178], 122, 'layout'],
    ['stale-native', persistent, [406,406], 122, 'reveal'],
  ]) {
    await page.evaluate(({ steps, layouts }) => {
      const host = document.querySelector('#input'), field = document.querySelector('#field');
      const caret = document.querySelector('#cursor'), gps = document.querySelector('#gps');
      if (document.activeElement === host) throw Error('Keyboard-opening replay must start with the input blurred');
      window.phoneTrace = new Promise((resolve, reject) => host.addEventListener('focus', () => {
        const start = performance.now(), first = window.textworld.inspect(), row = 26 * first.zoom;
        let delivered = 0, lastResize = 0, compactReported = 0;
        const secondHeight = steps[1][1];
        steps.forEach(([after, height], index) => setTimeout(() => {
          lastResize = performance.now() - start; delivered++;
          if (height === secondHeight) compactReported = lastResize;
          document.querySelector('#app').style.height = layouts[index] + 'px';
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
          visualViewport.dispatchEvent(new Event('resize'));
        }, after));
        const frames = [];
        function sample() {
          const time = performance.now() - start, state = window.textworld.inspect();
          const c = caret.getBoundingClientRect(), f = field.getBoundingClientRect(), h = host.getBoundingClientRect();
          frames.push({ time, raw: visualViewport.height, dom: document.querySelector('#app').clientHeight,
            height: f.height, caret: c.top + c.height / 2, hostBottom: h.bottom,
            cell: f.top + (first.cursor.y + .5 - state.camera.y) * row, gps: gps.getBoundingClientRect().bottom });
          if (delivered < steps.length || time < lastResize + 100 || state.cameraActive || state.viewportSettling || state.cursorActive) {
            if (time < 6000) { requestAnimationFrame(sample); return; }
            reject(Error('Phone replay did not settle')); return;
          }
          const end = frames.at(-1), round = Math.round;
          const compact = frames.find(f => f.height === secondHeight);
          function detour(key) {
            const travel = frames.slice(1).reduce((n, f, i) => n + Math.abs(f[key] - frames[i][key]), 0);
            return round((travel - Math.abs(end[key] - frames[0][key])) / 2);
          }
          resolve({ caretReverse: detour('caret'), cellReverse: detour('cell'), gpsReverse: detour('gps'),
            lowFrames: frames.filter(f => f.raw === secondHeight).length, minField: Math.min(...frames.map(f => f.height)),
            hostOverflow: round(Math.max(0, ...frames.map(f => f.hostBottom - f.raw))),
            hostOnCell: Math.abs(host.getBoundingClientRect().top + host.offsetHeight / 2 - end.caret) <= 1,
            compactDelay: compact ? round(compact.time - compactReported) : null,
            domAtLow: frames.find(f => f.raw === secondHeight)?.dom, placement: state.keyboardPlacement,
            endCaret: round(end.caret), endCell: round(end.cell), endField: end.height,
            focused: document.activeElement === host, sameCell: first.cursor.x === state.cursor.x && first.cursor.y === state.cursor.y });
        }
        sample();
      }, { once: true }));
    }, { steps, layouts });
    await page.touchscreen.tap(165, 180);
    await page.waitForFunction(() => document.activeElement.id === 'input');
    const result = await page.evaluate(() => window.phoneTrace);
    console.log(engine, 'phone', name, JSON.stringify(result));
    const finalHeight = steps.at(-1)[1];
    const accepted = finalHeight === 178 ? result.caretReverse <= 14 && result.cellReverse <= 14
        && result.compactDelay !== null && result.compactDelay >= 0 && result.compactDelay <= 450
      : result.caretReverse <= 2 && result.cellReverse <= 2 && result.gpsReverse <= 2;
    const correctRow = endY === null ? result.endCaret >= 307 && result.endCaret <= 350 : result.endCaret === endY;
    if (!accepted || !correctRow || result.placement !== expectedPlacement || result.domAtLow !== layouts[1]
        || !result.focused || !result.sameCell || result.hostOverflow || !result.hostOnCell
        || result.lowFrames < 2 || result.minField !== finalHeight
        || result.endField !== finalHeight || result.endCell !== result.endCaret) {
      failures.push({ engine, name, ...result });
    }
    await page.evaluate(() => {
      document.querySelector('#input').blur();
      document.querySelector('#app').style.removeProperty('height');
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 714 });
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(() => {
      const state = window.textworld.inspect(), bounds = document.querySelector('#cursor').getBoundingClientRect();
      return !state.viewportSettling && !state.cameraActive && Math.abs(bounds.top + bounds.height / 2 - 307.02) < 1;
    });
  }
}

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
  assert.equal(report.format, 2); assert.ok(report.rows.length > 1 && report.rows.length <= 240);
  assert.deepEqual(report.columns.slice(-3), ['domHeight', 'fieldHeight', 'placement']);
  assert.ok(report.rows.some(row => report.placements[row.at(-1)] === 'reveal' && row.at(-3) > row.at(-2)));
  assert.ok(report.rows.every(row => row.length === report.columns.length && row.slice(2).every(Number.isFinite)));
  assert.ok(report.rows.some(row => row[1].includes('focus')));
  assert.ok(report.rows.some(row => row[1].includes('visual-resize')));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'input');
  await page.evaluate(() => { window.denyClipboard = true; });
  await button.tap();
  const link = page.getByRole('link', { name: '키보드 움직임 기록 저장' });
  await link.waitFor();
  // Follow the link as a visitor would. A fetch of the blob URL is not
  // equivalent to a download and can be blocked by a WebKit policy.
  const [download] = await Promise.all([page.waitForEvent('download'),link.tap()]);
  const file = JSON.parse(await readFile(await download.path(),'utf8'));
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
      const expected = { interruptedOpen: 342, onePixel: 342, candidates: 342, transientBlur: 342, staleOrigin: 342, staleHeight: 342, retainedFocusClose: 363, restoredToolbar: 322 };
      for (const [name, end] of Object.entries(expected)) {
        const track = results[name];
        if (track.detour > 2 || Math.abs(track.end - end) > 1) failures.push({ engine: engine.name(), name, ...track });
      }
      if (results.bufferWrites) failures.push({ engine: engine.name(), bufferWrites: results.bufferWrites });
      if (!process.env.VIEWPORT_BUILD || release?.urls['/keyboard-trace.js']) await checkTraceExport(page);
      await checkLayoutResize(page, engine.name());
      await replayPhoneOpenings(page, engine.name());
    } finally { await browser.close(); }
  }
  assert.deepEqual(failures, [], 'The map and caret must follow the real movement without an excursion');
} finally { await app?.close(); }
