// Client benchmark on a phone profile: an iPhone-sized page (DPR 3) with the CPU
// slowed 4x, at one place on a running server. Reports time to connect, to
// fonts, to the things being drawn, main-thread blocking while loading, frame
// pacing during a 4 s touch drag, and the JS heap afterwards.
// Usage: node experiments/bench-client.mjs <site> <x> <y> [label] [cpu=4] [runs=2]
import { chromium, devices } from 'playwright';
const [site, x, y, label = `${x},${y}`, cpu = 4, runs = 2] = process.argv.slice(2);
const local = /localhost|127\.0\.0\.1/.test(site);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium',
  ...(!local && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}),
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pct = (list, p) => { const s = [...list].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null; };
for (let run = 0; run < +runs; run++) {
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  await context.addInitScript(() => {
    sessionStorage.setItem('textworld-intro-seen', '1');
    window.__long = []; window.__loaf = [];
    new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
    window.__sprites = []; setInterval(() => { const s = window.textworld?.inspect(); if (s) { const n = s.thingSprites; const last = window.__sprites.at(-1); if (!last || last[1] !== n) window.__sprites.push([Math.round(performance.now()), n, s.things]); } }, 50);
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push([e.startTime, e.duration, e.blockingDuration]); }).observe({ type: 'long-animation-frame', buffered: true }); } catch {}
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +cpu });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(`${site}/#x=${x}&y=${y}`);
  const at = {};
  await page.waitForFunction(() => window.textworld?.inspect().connected, null, { timeout: 120000 }); at.connected = Date.now() - t0;
  await page.waitForFunction(() => window.textworld.inspect().fontReady, null, { timeout: 120000 }); at.fonts = Date.now() - t0;
  // Things settled: the sprite count holds still for 1.5 s.
  let last = -1, stable = 0;
  while (stable < 10 && Date.now() - t0 < 180000) { await page.waitForTimeout(150); const n = await page.evaluate(() => window.textworld.inspect().thingSprites); if (n === last) stable++; else { stable = 0; last = n; } }
  const state = await page.evaluate(() => { const s = window.textworld.inspect(); return { things: s.things, sprites: s.thingSprites, cells: s.cells.length }; });
  const timeline = await page.evaluate(() => [window.__sprites.slice(), Math.round(performance.now())]);
  if (process.env.BENCH_DEBUG) console.log(JSON.stringify(timeline));
  at.thingsMs = timeline[0].at(-1)?.[0] ?? null;
  const loading = await page.evaluate(() => { const l = window.__long; return { count: l.length, total: Math.round(l.reduce((s, [, d]) => s + d, 0)), worst: Math.round(Math.max(0, ...l.map(([, d]) => d))) }; });
  if (process.env.BENCH_HIDE_THINGS) await page.addStyleTag({ content: '#things { display: none !important; }' });
  // Drag: one finger, 4 s, a slow diagonal sweep then back (touch events at 60 Hz).
  await page.evaluate(() => { window.__frames = []; window.__loaf.length = 0; let p = performance.now(); const tick = t => { window.__frames.push(t - p); p = t; if (window.__frames.length < 400) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const point = (px, py) => [{ x: px, y: py, id: 1 }];
  let px = 195, py = 520;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(px, py) });
  for (let i = 0; i < 240; i++) {
    const dir = i < 120 ? 1 : -1;
    px += dir * 1.6; py -= dir * 2.4;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(px, py) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  const drag = await page.evaluate(() => ({ frames: window.__frames.slice(2), loaf: window.__loaf.slice() }));
  const heap = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
  const f = drag.frames;
  console.log(JSON.stringify({ label, run, cpu: +cpu, ...at, ...state, loadingLongTasks: loading,
    drag: { frames: f.length, p50: pct(f, .5), p95: pct(f, .95), max: pct(f, 1), over33: f.filter(d => d > 33.4).length, loaf: drag.loaf.length, loafBlocking: Math.round(drag.loaf.reduce((s, e) => s + (e[2] || 0), 0)) },
    heapMB: heap, errors: errors.length }));
  await context.close();
}
await browser.close();
