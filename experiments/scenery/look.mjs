// Screenshots the scenery from a phone-like browser at a large viewport.
// Usage: node experiments/scenery/look.mjs <url> <x> <y> <out.png> [width height]
import { chromium } from 'playwright';
const [url, x, y, out, w = 1500, h = 1250] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
page.on('pageerror', e => console.log('ERR', e.message));
await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
await page.goto(`${url}/${process.env.QUERY ? '?' + process.env.QUERY : ''}#x=${x}&y=${y}`);
await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady, null, { timeout: 30000 });
await page.waitForFunction(() => window.textworld.inspect().thingSprites > 20, null, { timeout: 90000 }).catch(() => console.log('few sprites'));
await page.waitForTimeout(+(process.env.WAIT || 12000));
const info = await page.evaluate(() => { const i = window.textworld.inspect(); return { things: i.things, sprites: i.thingSprites, cells: i.cells.length, zoom: i.zoom }; });
console.log(JSON.stringify(info));
await page.screenshot({ path: out });
await browser.close();
