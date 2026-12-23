// Local world only. Switch GPS sources between visits without clearing site data.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { gpsToCell } from '../shared/world.js';
import { addressOf } from '../shared/geography.js';

const wk = process.env.ENGINE === 'webkit';
const app = createTextworld({ storagePath: ':memory:', gmToken: '', metricsEnabled: false, resumeGraceMs: 0 });
const url = 'http://127.0.0.1:' + (await app.listen(0, '127.0.0.1')).port + '/';
const browser = wk ? await webkit.launch() : await chromium.launch(process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
const errors = [], key = 'textworld-last-place';
const seoul = gpsToCell(37.5665, 126.978, app.world);
const busan = gpsToCell(35.1796, 129.0756, app.world);
const context = () => browser.newContext({ ...devices[wk ? 'iPhone 13' : 'Pixel 7'], locale: 'ko-KR' });
async function open(ctx, mode, path = '') {
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(({ mode, key }) => {
    sessionStorage.setItem('textworld-intro-seen','1');
    if (mode === 'invalid' && !localStorage.getItem(key)) localStorage.setItem(key,'garbage');
    if (mode === 'private') Object.defineProperty(window,'localStorage',{ get() { throw new Error('blocked'); } });
    window.requests = 0;
    Object.defineProperty(navigator,'geolocation',{ value: { getCurrentPosition(ok, fail) {
      window.requests++;
      window.finishGPS = () => ok({ coords: mode === 'south'
        ? { latitude: 35.1796, longitude: 129.0756 } : { latitude: 37.5665, longitude: 126.978 } });
      if (mode === 'denied') fail({ code: 1 });
      else if (mode !== 'late') window.finishGPS();
    } } });
  }, { mode, key });
  await p.goto(url + path);
  await p.waitForFunction(() => window.textworld?.inspect().connected);
  return p;
}
const position = p => p.evaluate(() => textworld.inspect().cursor);
const at = (p, point) => p.waitForFunction(q => {
  const s = window.textworld?.inspect();
  return s?.connected && s.cursor.x === q.x && s.cursor.y === q.y && !s.pending;
}, point);
const stored = p => p.evaluate(key => localStorage.getItem(key), key);
const requests = p => p.evaluate(() => window.requests);
async function step(p) {
  const before = await position(p);
  await p.locator('#input').focus();
  await p.keyboard.press('ArrowRight');
  const target = { ...before, x: before.x + 1 };
  await at(p, target);
  return target;
}
try {
  const ctx = await context();
  const first = await open(ctx, 'denied');
  await first.waitForTimeout(350);
  assert.equal(await stored(first), null, 'no bookmark for the provisional meeting place');
  assert.equal(await requests(first), 1);
  await first.close();

  const gps = await open(ctx, 'invalid');
  await at(gps, seoul);
  const chosen = await step(gps);
  await gps.reload();
  await gps.waitForFunction(() => window.textworld?.inspect().connected);
  assert.deepEqual(await position(gps), chosen, 'reload after moving');
  assert.equal(await requests(gps), 0);
  await gps.close();

  const back = await open(ctx,'south');
  assert.deepEqual(await position(back), chosen, 'plain URL in a new tab');
  assert.equal(await requests(back), 0);
  await back.click('#gps');
  await at(back, busan);
  assert.equal(await requests(back), 1);
  await back.waitForTimeout(400);
  assert.equal(await stored(back), new URLSearchParams(addressOf(busan,app.world)).get('at'));

  const shared = await open(ctx,'denied','?demo=1#x=510&y=901');
  assert.deepEqual(await position(shared), { x: 510, y: 901 });
  assert.equal(await requests(shared), 0);
  const edited = await step(shared);
  await shared.reload();
  await at(shared, edited);
  assert.equal(new URL(shared.url()).search, '?demo=1');
  await shared.locator('#input').focus();
  await shared.keyboard.insertText('한');
  const end = { ...edited, x: edited.x + 2 };
  await at(shared, end);
  await shared.waitForTimeout(380);
  await shared.close();
  await back.close();
  const reader = await open(ctx, 'denied');
  assert.deepEqual(await position(reader), end, 'older tab closing cannot displace the latest edit');
  assert.equal(await requests(reader), 0);
  await ctx.close();

  const clean = await context();
  const slow = await open(clean,'late');
  const hand = await step(slow);
  await slow.evaluate(() => window.finishGPS());
  await slow.waitForTimeout(400);
  assert.deepEqual(await position(slow), hand);
  await slow.close();
  const privatePage = await open(clean, 'private');
  await at(privatePage, seoul);
  await step(privatePage);
  await privatePage.waitForTimeout(350);
  await clean.close();
  assert.deepEqual(errors, []);
  console.log('PASS initial GPS, denied, invalid or blocked storage, immediate reload, new tab, manual GPS, link, typing, older tab, late GPS');
} finally { await browser.close(); await app.close(); }
