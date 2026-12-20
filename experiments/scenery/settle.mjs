// Time until the thing layer has drawn every sprite of the view.
// Usage: node experiments/scenery/settle.mjs <url> <x> <y>
import { chromium } from 'playwright';
const [url, x, y] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1250 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
await page.goto(`${url}/#x=${x}&y=${y}`);
await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady && window.textworld.inspect().things > 50, null, { timeout: 60000 });
const t0 = Date.now(); let last = -1, stable = 0;
while (stable < 10 && Date.now() - t0 < 120000) { await page.waitForTimeout(100); const n = await page.evaluate(() => window.textworld.inspect().thingSprites); if (n === last) stable++; else { stable = 0; last = n; } }
console.log(JSON.stringify({ settledMs: Date.now() - t0 - 1000, sprites: last }));
await browser.close();
