// Time until the thing layer has drawn every sprite of the view, over repeated
// visits in one browser profile (the second visit reads sprites back from the store).
// Usage: node experiments/scenery/settle.mjs <url> <x> <y> [visits=1] [shot-prefix]
import { chromium } from 'playwright';
const [url, x, y, visits = 1, shots] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1500, height: 1250 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
await context.addInitScript(() => {
  sessionStorage.setItem('textworld-intro-seen', '1');
  // Main-thread blocks of 50 ms or more: what a visitor feels as a stutter.
  window.__long = [];
  new PerformanceObserver(list => { for (const e of list.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
});
for (let visit = 1; visit <= +visits; visit++) {
  const page = await context.newPage();
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto(`${url}/#x=${x}&y=${y}`);
  await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady && window.textworld.inspect().things > 50, null, { timeout: 60000 });
  const t0 = Date.now(); let last = -1, stable = 0;
  while (stable < 10 && Date.now() - t0 < 120000) { await page.waitForTimeout(100); const n = await page.evaluate(() => window.textworld.inspect().thingSprites); if (n === last) stable++; else { stable = 0; last = n; } }
  const restored = await page.evaluate(() => window.textworld.inspect().thingsRestored);
  const settledMs = Date.now() - t0 - 1000;
  // Long tasks from when the map connected until the things settled.
  const [count, total, worst] = await page.evaluate(ms => { const from = performance.now() - ms - 1000; const l = window.__long.filter(([t]) => t >= from); return [l.length, Math.round(l.reduce((s, [, d]) => s + d, 0)), Math.round(Math.max(0, ...l.map(([, d]) => d)))]; }, settledMs);
  console.log(JSON.stringify({ visit, settledMs, sprites: last, restored, longTasks: count, longTaskMs: total, worstMs: worst }));
  if (shots) await page.screenshot({ path: `${shots}-${visit}.png` });
  await page.close();
}
await browser.close();
