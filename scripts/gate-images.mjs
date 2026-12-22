// Remakes the desktop notice's phone still (public/images/gate-map.png) and the
// link preview (public/images/og-image.png) from the live map, so both show
// what the service is now. Run it whenever the map's look or the notice's
// words change:
//   node scripts/gate-images.mjs [site=https://textworld-production-987c.up.railway.app] [x=2680] [y=862]
// The preview's words are read from the notice itself (public/index.html).
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const [site = 'https://textworld-production-987c.up.railway.app', x = 2680, y = 862] = process.argv.slice(2);
const out = new URL('../public/images/', import.meta.url);
const proxy = process.env.HTTPS_PROXY && !/localhost|127\.0\.0\.1/.test(site) ? { proxy: { server: process.env.HTTPS_PROXY } } : {};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', ...proxy,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// 1. The phone still: an iPhone-sized map at a place with scenery.
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
await phone.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
const map = await phone.newPage();
await map.goto(`${site}/#x=${x}&y=${y}`);
await map.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady && window.textworld.inspect().things > 10, null, { timeout: 90000 });
let last = -1, stable = 0;
for (const t0 = Date.now(); stable < 12 && Date.now() - t0 < 120000;) {
  await map.waitForTimeout(150);
  const n = await map.evaluate(() => window.textworld.inspect().thingSprites);
  if (n === last) stable++; else { stable = 0; last = n; }
}
await map.waitForTimeout(600);
const still = await map.screenshot();
await (await import('node:fs/promises')).writeFile(new URL('gate-map.png', out), still);

// 2. The link preview: the notice's wordmark and words beside the still.
const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const pick = cls => html.match(new RegExp(`<p class="${cls}">([\\s\\S]*?)</p>`))[1];
const short = html.match(/property="og:description" content="([^"]*)"/)[1];
const wordmark = html.match(/<span class="wordmark"[\s\S]*?<\/span>/)[0];
const card = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const og = await card.newPage();
await og.goto(`${site}/version`);
await og.setContent(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><base href="${site}/">
<link rel="stylesheet" href="/style.css"><style>
  html, body { margin: 0; height: 100%; }
  main { box-sizing: border-box; height: 630px; display: flex; align-items: center; justify-content: space-between; padding: 0 70px 0 80px; overflow: hidden;
    background-color: var(--paper); background-image: radial-gradient(var(--dots) 1px, transparent 1.3px); background-size: 18px 26px; background-position: 9px 13px; }
  h1 { margin: 0; font-size: 116px; line-height: 1; }
  .tag { margin: 34px 0 0; font-size: 40px; color: var(--ink); letter-spacing: -.01em; }
  .lede { margin: 18px 0 0; max-width: 520px; font-size: 22px; line-height: 1.6; color: var(--muted); word-break: keep-all; }
  figure { margin: 90px 0 0; width: 340px; height: 700px; flex: none; overflow: hidden; border: 10px solid #1f1f1f; border-radius: 46px; background: #fff; box-shadow: 0 24px 60px rgb(0 0 0 / 14%); }
  figure img { display: block; width: 100%; }
</style></head><body><main><section><h1>${wordmark}</h1><p class="tag">${pick('gate-tagline')}</p><p class="lede">${short.replace(/\. /g, ".<br>")}</p></section>
<figure><img src="data:image/png;base64,${still.toString('base64')}"></figure></main></body></html>`);
await og.evaluate(() => document.fonts.ready);
await og.waitForTimeout(300);
await og.screenshot({ path: new URL('og-image.png', out).pathname });
await browser.close();
console.log('wrote gate-map.png and og-image.png', { site, x, y, sprites: last });
