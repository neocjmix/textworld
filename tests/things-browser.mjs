// Keyword things in a real map: the 3D sprites render on iPhone-sized viewports, leave
// the text readable, stay visible under the cursor and go when the word goes.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { devices, chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
import { createTextworld } from '../server/index.js';

// Built assets, as served in production: the 3D layer needs three.js bundled.
const root = fileURLToPath(new URL('..', import.meta.url));
await buildAssets(root);
const app = createTextworld({ storagePath: ':memory:', now: () => 1_000_000, staticRelease: await readAssetRelease(root) });
app.world.densityController.decide = () => ({ changed: false });
app.world.registerAuthor('fixture', 11);
const X = 64, Y = 32;
let n = 0;
const put = (text, x, y) => app.world.applyWrite({ author: 'fixture', id: `t${n++}`, epoch: app.world.epoch, x: X + x, y: Y + y, text });
put('오늘 여기 처음 와봤어요', -24, -7);
for (const [c, r] of [[-4, -6], [-5, -5], [-6, -4], [-7, -3], [-8, -2], [-8, -1], [-8, 0], [-8, 1], [-8, 2]]) put('길', c, r);
for (const [c, r] of [[-24, 0], [-20, 0], [-16, 1], [-11, 1], [-5, 1], [-1, 2], [3, 3], [7, 3], [11, 3]]) put('물', c, r);
put('집에 가자', 0, -4); put('집', 5, -3); put('꽃', -19, -4); put('꽃', -16, -3); put('꽃', 9, -2);
for (const [c, r] of [[18, -4], [22, -4], [20, -3], [24, -2], [17, -1], [22, 0]]) put('나무', c, r);
put('나무', -20, -5); put('물', 28, -7); put('누구 있어?', 2, -6);
// Groups, 40 rows below: a village, a lake, a road crossing, and two houses side by side.
const G = 40;
for (const [c, r] of [[-14, -4], [-8, -4], [-11, -3], [-4, -3]]) put('집', c, G + r);
put('우리 마을', -24, G - 2);
for (const [c, r] of [[6, -4], [10, -4], [7, -3], [11, -3], [14, -3], [9, -2]]) put('물', c, G + r);
for (let r = 0; r < 7; r++) put('길', -10, G + r);
for (const c of [-18, -14, -6, -2]) put('길', c, G + 3);
put('집', 6, G + 4); put('집', 10, G + 4);
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) put('집', -20 + c * 6 + (r % 2) * 3, G + 12 + r);
// One flower in a quiet area for a composited pixel comparison.
const flowerY = Y + 110;
put('꽃', 0, flowerY - Y);
const url = 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || m.text().startsWith('things unavailable')) errors.push(m.text()); });
  await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
  await page.goto(`${url}/#x=${X + 4}&y=${Y}`);
  await page.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady);
  await page.waitForFunction(() => window.textworld.inspect().things > 10, null, { timeout: 10000 });
  await page.waitForFunction(() => window.textworld.inspect().thingSprites > 8, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const inked = await page.evaluate(() => { const c = document.querySelector('#things'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data;
    let on = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 30) on++; return on / (d.length / 4); });
  assert.ok(inked > .01, `things painted (${inked})`);
  await mkdir('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/things-iphone.png' });
  const groups = await browser.newPage({ ...devices['iPhone 13'] });
  groups.on('pageerror', e => errors.push(e.message));
  await groups.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
  await groups.goto(`${url}/#x=${X - 2}&y=${Y + 40 + 6}`);
  await groups.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().thingSprites > 10, null, { timeout: 30000 });
  await groups.waitForTimeout(2500);
  await groups.screenshot({ path: 'test-results/things-groups-iphone.png' });
  // The lab's preview switch: the same map drawn by the 2D illustrator, no WebGL needed.
  const flat = await browser.newPage({ ...devices['iPhone 13'] });
  flat.on('pageerror', e => errors.push(e.message));
  flat.on('console', m => { if (m.type() === 'error' || m.text().startsWith('things unavailable')) errors.push(m.text()); });
  await flat.addInitScript(() => { sessionStorage.setItem('textworld-intro-seen', '1'); localStorage.setItem('textworld-things-style-v2', JSON.stringify({ mode: '2d' })); });
  await flat.goto(`${url}/#x=${X - 2}&y=${Y + 40 + 2}`);
  await flat.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().thingSprites > 10, null, { timeout: 30000 });
  await flat.waitForTimeout(1500);
  await flat.screenshot({ path: 'test-results/things-groups-2d-iphone.png' });
  // Measure the composited flower without the cursor's own fill or the
  // underlying text. A moving mask would not show up in canvas.getImageData.
  async function flowerInk(view, offset) {
    const x = X + 1 + offset, y = flowerY - 1;
    await view.evaluate(([x,y]) => { location.hash = 'x=' + x + '&y=' + y; }, [x,y]);
    await view.waitForFunction(([x,y]) => {
      const s = window.textworld.inspect();
      return s.cursor.x === x && s.cursor.y === y && s.things === 1 && !s.cameraActive && !s.cursorActive;
    }, [x,y]);
    await view.waitForTimeout(400);
    const cursor = await view.locator('#cursor').boundingBox();
    const png = await view.screenshot({
      clip: { x: Math.round(cursor.x - offset * cursor.width) - 18, y: Math.round(cursor.y) - 12, width: 36, height: 40 },
      style: '#cursor-layer, #wayfinding, #field { visibility: hidden !important; }',
    });
    return view.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
      let ink = 0;
      for (let i = 0; i < rgba.length; i += 4) ink += 765 - rgba[i] - rgba[i+1] - rgba[i+2];
      return ink / (3 * c.width * c.height);
    }, png.toString('base64'));
  }
  for (const view of [groups, flat]) {
    const away = await flowerInk(view, 10);
    const over = await flowerInk(view, 0);
    assert.ok(away > .5, 'there must be ink in the flower patch');
    // Allow subpixel rasterisation differences on either side of a pan.
    assert.ok(Math.abs(over / away - 1) < .02, `flower ink changed from ${away} to ${over}`);
    console.log('PASS cursor crossing, flower ink', away.toFixed(3), over.toFixed(3));
  }
  await groups.close();
  await flat.locator('#input').focus();
  await flat.keyboard.insertText('가');
  await flat.waitForSelector('#viewport[data-writing]');
  await flat.waitForTimeout(220);
  assert.equal(await flat.locator('#things').evaluate(el => getComputedStyle(el).opacity), '1');
  await flat.close();
  // The word is the thing: erase every 나무 and the trees go.
  const before = await page.evaluate(() => window.textworld.inspect().things);
  for (const [c, r] of [[18, -4], [22, -4], [20, -3], [24, -2], [17, -1], [22, 0], [-20, -5]]) put('    ', c, r);
  await page.waitForFunction(b => window.textworld.inspect().things < b, before, { timeout: 5000 });
  console.log('PASS things render, fade with words; coverage', inked.toFixed(3));
} finally { await browser.close(); await app.close(); }
assert.deepEqual(errors, []);
