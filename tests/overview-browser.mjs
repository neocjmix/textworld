import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';

// Torus overview: a pinch past the minimum zoom opens it, looking around never
// moves the cursor, and closing returns to the ordinary 2D view.
const app = createTextworld({ storagePath: ':memory:' });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ ...devices['iPhone 13'] });
// Record haptic taps; the overview transition should give exactly one each way.
await context.addInitScript(() => { window.__haptics = []; navigator.vibrate = pattern => { window.__haptics.push(pattern); return true; }; });
const page = await context.newPage();
const haptics = () => page.evaluate(() => window.__haptics.length);
const errors = [], summaries = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', response => { if (response.url().endsWith('/api/overview')) summaries.push(response.status()); });
const state = () => page.evaluate(() => ({ cursor: window.textworld.inspect().cursor,
  hidden: document.getElementById('overview').hidden, pressed: document.getElementById('overview-toggle').getAttribute('aria-pressed') }));
try {
  await page.goto(`http://127.0.0.1:${port}/#x=64&y=32`);
  await page.waitForFunction(() => window.textworld?.inspect().connected);
  await page.locator('#intro').waitFor({ state: 'hidden' });
  const before = (await state()).cursor;
  const cdp = await context.newCDPSession(page);
  const [cx, cy] = [195, 400];
  const touch = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
  const zoomOf = () => page.evaluate(() => window.textworld.inspect().zoom);
  // Resistance: one pinch from the normal view stops at the minimum zoom no
  // matter how far it goes; only a new pinch begun at the minimum continues.
  await touch('touchStart', 150);
  for (const d of [120, 80, 50, 32, 24, 16, 10]) { await touch('touchMove', d); await page.waitForTimeout(60); }
  // Bounce: past the minimum the view gives a little, never far, then springs back.
  const stretched = await zoomOf();
  assert.ok(stretched < .6 && stretched > .5, `a resisted pinch stretches a little past the minimum (${stretched})`);
  await touch('touchEnd', 0);
  await page.waitForTimeout(900);
  assert.equal((await state()).hidden, true, 'a pinch that began above the minimum zoom never opens the overview');
  assert.equal(await zoomOf(), .6, 'that pinch rests at the minimum zoom');
  assert.equal(await haptics(), 0, 'resistance alone gives no haptic tap');
  // The same holds for a continuous Ctrl+wheel burst.
  // Native event time stays 30ms apart while delivery stalls once in the
  // elastic range. A fresh burst on the minimum is tested separately below.
  await page.evaluate(() => {
    const measure = () => { window.lastWheelZoom = textworld.inspect().zoom; };
    addEventListener('wheel',measure,{passive:true});
  });
  const startWheel = Date.now() / 1000;
  const wheel = (time,deltaY) => cdp.send('Input.dispatchMouseEvent',
    {type:'mouseWheel',modifiers:2,x:195,y:400,deltaX:0,deltaY,timestamp:time});
  for (let k = 0; k < 34; k++) {
    await wheel(startWheel + k*.03, k<4 ? -120 : 120);
    if (k===10) await page.waitForTimeout(440);
  }
  const wheeled = await page.evaluate(()=>window.lastWheelZoom);
  assert.ok(wheeled < .6 && wheeled > .5, `a resisted wheel burst stretches a little past the minimum (${wheeled})`);
  await page.waitForTimeout(900);
  assert.equal((await state()).hidden, true, 'a wheel burst that reached the minimum zoom never opens the overview');
  assert.equal(await zoomOf(), .6);
  // Early in the transition the torus's own-cursor mark sits exactly on the
  // map cursor; it never jumps to the screen centre.
  const mapCursor = await page.evaluate(() => { const r = document.getElementById('cursor').getBoundingClientRect(), h = document.getElementById('viewport').getBoundingClientRect(); return { x: r.left + r.width / 2 - h.left, y: r.top + r.height / 2 - h.top }; });
  await touch('touchStart', 150);
  await touch('touchMove', 140); await page.waitForTimeout(120);
  const early = await page.evaluate(() => window.textworld.inspect().overview);
  assert.ok(early.progress > 0 && early.progress < .2, `the transition has begun (${early.progress})`);
  assert.ok(Math.hypot(early.cursor.x - mapCursor.x, early.cursor.y - mapCursor.y) < 2,
    `torus cursor ${JSON.stringify(early.cursor)} matches map cursor ${JSON.stringify(mapCursor)}`);
  await touch('touchEnd', 0); await page.waitForTimeout(900);
  assert.equal((await state()).hidden, true, 'a small pinch springs back to the map');
  // A further pinch out from the minimum zoom opens it.
  await touch('touchStart', 150);
  for (const d of [120, 80, 50, 32, 24]) { await touch('touchMove', d); await page.waitForTimeout(60); }
  await touch('touchEnd', 0);
  await page.waitForFunction(() => !document.getElementById('overview').hidden);
  await page.waitForTimeout(1200);
  let now = await state();
  assert.equal(now.pressed, 'true', 'pinching out past the minimum zoom opens the overview');
  assert.equal(await haptics(), 1, 'crossing into the overview taps once');
  assert.deepEqual(now.cursor, before, 'opening never moves the cursor');
  assert.ok(summaries.includes(200), 'the overview fetched the world summary');
  const pixels = await page.locator('#overview canvas').first().evaluate(canvas => [canvas.width, canvas.height]);
  assert.ok(pixels[0] > 100 && pixels[1] > 100, 'the overview renders at screen size');
  // Rotating is a look-around. The far sky turns against the surface, as
  // the backdrop does when the eye orbits an object.
  const spin = () => page.evaluate(() => window.textworld.inspect().overview);
  const start = await spin();
  await page.mouse.move(200, 420); await page.mouse.down();
  for (let k = 1; k <= 3; k++) { await page.mouse.move(200 - k * 8, 420); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const turned = await spin();
  const surface = turned.cursor.x - start.cursor.x, sky = -(turned.sky.u - start.sky.u);
  assert.ok(Math.abs(surface) > 1 && sky !== 0, `the drag turned both (surface ${surface}px, sky ${sky})`);
  assert.ok(Math.sign(surface) !== Math.sign(sky), `the sky turns against the surface (surface ${surface}px, sky ${sky})`);
  await page.mouse.move(200, 420); await page.mouse.down();
  for (let k = 1; k <= 3; k++) { await page.mouse.move(200, 420 - k * 8); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const tilted = await spin();
  const rise = tilted.cursor.y - turned.cursor.y, skyRise = -(tilted.sky.v - turned.sky.v);
  assert.ok(Math.abs(rise) > 1 && skyRise !== 0, `the drag tilted both (surface ${rise}px, sky ${skyRise})`);
  assert.ok(Math.sign(rise) !== Math.sign(skyRise), `the sky tilts against the surface (surface ${rise}px, sky ${skyRise})`);
  await page.mouse.move(200, 420); await page.mouse.down();
  for (let k = 1; k <= 8; k++) { await page.mouse.move(200 - k * 20, 420 + k * 6); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.deepEqual((await state()).cursor, before, 'rotating the torus never moves the cursor');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  now = await state();
  assert.equal(now.pressed, 'false');
  assert.equal(await haptics(), 2, 'landing back on the map taps once');
  assert.deepEqual(now.cursor, before, 'closing lands on the unchanged cursor');
  // The toolbar button opens it too; a pinch on the overview closes it.
  await page.locator('#overview-toggle').tap();
  await page.waitForFunction(() => !document.getElementById('overview').hidden);
  await page.waitForTimeout(900);
  const markOpacity = () => page.evaluate(() => { const el = document.getElementById('overview-mark'); return el ? +getComputedStyle(el).opacity : -1; });
  const midway = await markOpacity();
  assert.ok(midway > .05 && midway < .85, `the torus-view wordmark fades in slowly (opacity ${midway} after .9s)`);
  await touch('touchStart', 30);
  for (const d of [60, 100, 140, 170]) { await touch('touchMove', d); await page.waitForTimeout(60); }
  await touch('touchEnd', 0);
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  assert.equal(await haptics(), 4, 'button open and pinch close tap once each');
  assert.equal(await markOpacity(), 0, 'the wordmark is gone by the time the map is back');
  // Fully open: the wordmark sits in the bottom-right corner, its period in my color.
  await page.locator('#overview-toggle').tap();
  await page.waitForTimeout(2300);
  assert.ok(await markOpacity() > .98, 'about two seconds bring the wordmark fully in');
  const mark = await page.evaluate(() => {
    const el = document.getElementById('overview-mark'), r = el.getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
    return { right: v.right - r.right, bottom: v.bottom - r.bottom, left: r.left - v.left, top: r.top - v.top,
      me: getComputedStyle(el.querySelector('.me')).backgroundColor,
      self: (() => { const t = window.textworld.inspect(), probe = document.createElement('i'); probe.style.color = t.peers.find(p => p.id === t.selfId)?.color;
        document.body.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; })(),
      carets: [...el.querySelectorAll('.caret')].map(c => getComputedStyle(c).backgroundColor) };
  });
  assert.ok(mark.right < 40 && mark.bottom < 60 && mark.left > mark.right && mark.top > mark.bottom, `bottom-right: ${JSON.stringify(mark)}`);
  assert.deepEqual(mark.carets, ['rgb(255, 79, 163)', 'rgb(47, 211, 167)']);
  assert.equal(mark.me, mark.self, 'the period is my own point, in my color');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  assert.ok(await markOpacity() < .05, 'closing fades the wordmark out quickly');
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  // Without the Vibration API (iOS Safari) a hidden native switch gives the tick,
  // but Safari plays it only inside a user activation (tap, touchend), never
  // during a finger's movement: a pinch crossing defers the tick to the lift.
  await page.evaluate(() => {
    navigator.vibrate = undefined; window.__switches = 0; window.__active = true;
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { get isActive() { return window.__active; } } });
    const click = HTMLLabelElement.prototype.click;
    HTMLLabelElement.prototype.click = function () { if (this.querySelector('input[switch]')) window.__switches++; return click.call(this); };
  });
  const switches = () => page.evaluate(() => window.__switches);
  await page.locator('#overview-toggle').tap();
  await page.waitForFunction(() => !document.getElementById('overview').hidden);
  assert.equal(await switches(), 1, 'a tap opens with an immediate switch tick');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  assert.equal(await switches(), 2);
  await page.evaluate(() => { window.__active = false; });
  // Closing left the map at the minimum zoom, so this pinch crosses over.
  assert.equal(await zoomOf(), .6);
  await touch('touchStart', 150);
  for (const d of [120, 80, 50, 32, 24]) { await touch('touchMove', d); await page.waitForTimeout(60); }
  assert.equal(await page.evaluate(() => document.getElementById('overview-toggle').getAttribute('aria-pressed')), 'true');
  assert.equal(await switches(), 2, 'no tick mid-pinch outside a user activation');
  await page.evaluate(() => { window.__active = true; });
  await touch('touchEnd', 0);
  await page.waitForTimeout(1200);
  assert.equal((await state()).hidden, false);
  assert.equal(await switches(), 3, 'the deferred tick plays as the fingers lift');
  assert.equal(await page.evaluate(() => document.querySelectorAll('input[switch]').length), 0, 'the switch leaves no trace');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('overview').hidden, null, { timeout: 5000 });
  await wheel(Math.max(Date.now()/1000,startWheel+2),120);
  await page.waitForFunction(() => document.getElementById('overview-toggle').getAttribute('aria-pressed')==='true');
  assert.deepEqual((await state()).cursor,before,'a new wheel gesture can look around without travelling');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('overview').hidden);
  assert.deepEqual(errors, []);
  console.log('overview browser: ok');
} finally { await browser.close(); await app.close(); }
