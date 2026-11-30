// Compare the actual composited map, including the native editing host, with
// the same frame of ink on paper. Reading the text canvas alone misses both.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices, webkit } from 'playwright';
import { cursorFill } from '../public/cursor-colors.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';
import { createTextworld } from '../server/index.js';

const rgb = hex => [...Buffer.from(hex.slice(1), 'hex')];
const luma = channels => channels.reduce((sum, channel, index) => {
  const v = channel / 255;
  return sum + [.2126, .7152, .0722][index] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
}, 0);
const swatches = PROFILE_COLORS.map(color => cursorFill(color.ink));
assert.equal(new Set(swatches).size, PROFILE_COLORS.length);
for (const swatch of swatches) {
  const fill = rgb(swatch), lightestInk = fill.map(c => Math.ceil(c * 112 / 255));
  assert.ok((luma(fill) + .05) / (luma(lightestInk) + .05) >= 4.5, swatch);
}
await mkdir('artifacts', { recursive: true });

async function settled(page, count) {
  await page.waitForFunction(n => {
    const s = window.textworld?.inspect();
    return s?.connected && s.peers.length === n && !s.cameraActive && !s.cursorActive && !s.pending;
  }, count);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function checkCell(page, column, choices) {
  const clip = await page.evaluate(x => {
    const s = window.textworld.inspect(), box = document.querySelector('#field').getBoundingClientRect();
    return { x: Math.round(box.left + (x - s.camera.x) * 9), y: Math.round(box.top + (32 - s.camera.y) * 26), width: 9, height: 26 };
  }, column);
  const options = { clip, scale: 'css' };
  const plain = await page.screenshot({ ...options, style: '#cursor-layer { visibility: hidden !important }' });
  const marked = await page.screenshot(options);
  const best = await page.evaluate(async ({ images, choices }) => {
    async function pixels(base64) {
      const img = new Image(); img.src = 'data:image/png;base64,' + base64; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height).data;
    }
    const [before, after] = await Promise.all(images.map(pixels));
    return choices.map(fill => {
      let error = 0, inkPixels = 0, paperPixels = 0;
      for (let y = 1; y < 25; y++) for (let x = 1; x < 8; x++) {
        const k = (y * 9 + x) * 4;
        if (before[k] < 185) inkPixels++;
        if (before[k] === 255) paperPixels++;
        for (let c = 0; c < 3; c++) error = Math.max(error, Math.abs(after[k + c] - Math.round(before[k + c] * fill[c] / 255)));
      }
      return { fill, error, inkPixels, paperPixels };
    }).sort((a, b) => a.error - b.error)[0];
  }, { images: [plain, marked].map(b => b.toString('base64')), choices: choices.map(rgb) });
  assert.ok(best.inkPixels >= 3 && best.paperPixels >= 10 && best.error <= 2, JSON.stringify({ column, ...best }));
}

async function checkPeerCopies(page, fill) {
  const copies = await page.evaluate(() => {
    const s = window.textworld.inspect(), bitmap = document.querySelector('#peer-cursors');
    const w = bitmap.width, h = bitmap.height, pixels = bitmap.getContext('2d').getImageData(0, 0, w, h).data;
    const active = [], wrap = (v, n) => ((v % n) + n) % n;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (pixels[i + 3]) active.push({ x: wrap(x + Math.floor(s.camera.x), s.world.width),
        y: wrap(y + Math.floor(s.camera.y), s.world.height), color: [...pixels.slice(i, i + 4)] });
    }
    const box = bitmap.getBoundingClientRect();
    return { active, cellWidth: box.width / w, cellHeight: box.height / h, zoom: s.zoom,
      peer: s.peers.find(p => p.color !== document.querySelector('#input').style.getPropertyValue('--author-color')) };
  });
  assert.ok(Math.abs(copies.cellWidth - 9 * copies.zoom) < .01 && Math.abs(copies.cellHeight - 26 * copies.zoom) < .01);
  if (!fill) { assert.deepEqual(copies.active, []); return; }
  assert.ok(copies.active.length >= 2, 'a small torus repeats the same remote cursor on screen');
  for (const copy of copies.active) assert.deepEqual(copy, { x: copies.peer.x, y: copies.peer.y, color: [...rgb(fill), 255] });
}

for (const engine of [chromium, webkit]) {
  const app = createTextworld({ storagePath: ':memory:', now: () => 1_000_000 });
  app.world.densityController.decide = () => ({ changed: false });
  app.world.registerAuthor('fixture', 11);
  app.world.applyWrite({ author: 'fixture', id: 'word', epoch: app.world.epoch, x: 64, y: 32, text: '한A' });
  const url = 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port;
  const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] } : {});
  try {
    async function join(x) {
      const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 369, height: 600 }, deviceScaleFactor: 1 });
      await page.addInitScript(() => sessionStorage.setItem('textworld-intro-seen', '1'));
      await page.goto(url + '/#x=' + x + '&y=32');
      await page.waitForFunction(x => window.textworld?.inspect().cursor.x === x && window.textworld.inspect().fontReady, x);
      await page.evaluate(() => document.fonts.load('18px "Textworld Sarasa"', '한A글'));
      return page;
    }
    const local = await join(64), remote = await join(65);
    const fill = page => page.locator('#cursor').evaluate(el => el.style.getPropertyValue('--cursor-fill'));
    const own = await fill(local), peer = await fill(remote);
    await settled(local, 2);
    await local.waitForFunction(() => window.textworld.inspect().cells.some(c => c.x === 64 && c.y === 32 && c.text === '한'));
    await checkCell(local, 64, [own]); await checkCell(local, 65, [peer]);
    await local.screenshot({ path: 'artifacts/cursor-' + engine.name() + '.png' });
    const third = await join(65);
    await settled(local, 3);
    await checkCell(local, 65, [peer, await fill(third)]);
    await local.locator('#input').focus(); await local.keyboard.press('ArrowRight');
    await settled(local, 3);
    assert.equal(await local.evaluate(() => window.textworld.inspect().cursor.x), 65);
    await checkCell(local, 65, [own]);
    if (engine === chromium) {
      const cdp = await local.context().newCDPSession(local);
      await cdp.send('Input.imeSetComposition', { text: '글', selectionStart: 1, selectionEnd: 1 });
      await local.locator('#input[data-native-preview]').waitFor();
      await checkCell(local, 65, [own]);
      await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
    }
    await third.close();
    app.world.resize(32, 16);
    await local.waitForFunction(() => window.textworld.inspect().world.width === 32);
    for (let i = 0; i < 5; i++) {
      await local.locator('#field').dispatchEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true });
    }
    await local.waitForFunction(() => window.textworld.inspect().zoom === .6);
    await settled(local, 2); await checkPeerCopies(local, peer);
    await remote.close(); await settled(local, 1); await checkPeerCopies(local);
    console.log(engine.name(), 'local and remote colors, readable Hangul, coincident cursors, torus repeats, zoom and departure passed');
  } finally { await browser.close(); await app.close(); }
}
