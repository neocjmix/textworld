// Local world only. Switch GPS sources between visits without clearing site data.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { gpsToCell } from '../shared/world.js';
import { addressOf } from '../shared/geography.js';

const wk = process.env.ENGINE === 'webkit';
const app = createTextworld({ storagePath: ':memory:', gmToken: '', metricsEnabled: false, resumeGraceMs: 0 });
// The expanded chart on which an old Seoul cell became a different place.
app.world.geography = [[3488,416,17,17],[3552,416,30,30]];
app.world.projection = 1;
app.world.resize(4143,2095,[]);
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
    if (mode.startsWith('legacy') && !localStorage.getItem(key)) localStorage.setItem(key,'iycc.24uq');
    if (mode === 'invalid' && !localStorage.getItem(key)) localStorage.setItem(key,'garbage');
    if (mode === 'private') Object.defineProperty(window,'localStorage',{ get() { throw new Error('blocked'); } });
    window.requests = 0;
    Object.defineProperty(navigator,'geolocation',{ value: { getCurrentPosition(ok, fail) {
      window.requests++;
      window.finishGPS = () => ok({ coords: mode.endsWith('south')
        ? { latitude: 35.1796, longitude: 129.0756 } : { latitude: 37.5665, longitude: 126.978 } });
      if (mode.endsWith('denied')) fail({ code: 1 });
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
  const old = gpsToCell(37.5665,126.978,{width:1024,height:512});
  const legacyLink = addressOf(old,app.world);
  assert.equal(legacyLink,'x=873&y=99&at=iycc.24uq');
  assert.deepEqual(seoul,{x:3519,y:398});

  // iOS Web Clips can open the same fragment on every cold launch even
  // though the manifest starts at / and CSS reports display-mode: browser.
  const home = await context();
  await home.addInitScript(({key, other}) => {
    Object.defineProperty(navigator,'standalone',{ value:true });
    if (!localStorage.getItem(key)) localStorage.setItem(key,'v2:'+other);
  },{key,other:new URLSearchParams(addressOf(busan,app.world)).get('at')});
  const pinned = '#x=873&y=99';
  const previous = await open(home,'normal',pinned);
  assert.deepEqual(await position(previous),busan);
  assert.equal(await requests(previous),0);
  await previous.waitForTimeout(450);
  await previous.click('#gps');
  await at(previous,seoul);
  await previous.waitForTimeout(1100);
  assert.deepEqual(await position(previous),seoul);
  assert.equal((await stored(previous)).split(':').at(-1),new URLSearchParams(addressOf(seoul,app.world)).get('at'));
  await previous.close();
  const cold = await open(home,'denied',pinned);
  assert.deepEqual(await position(cold),seoul,'icon must not undo the GPS button after relaunch');
  assert.equal(await requests(cold),0);
  assert.equal(cold.url(),url);
  const walked = await step(cold);
  await cold.waitForTimeout(250);
  await cold.close();
  const reopened = await open(home,'south','#'+legacyLink);
  assert.deepEqual(await position(reopened),walked,'full address on icon must not displace later manual movement');
  assert.equal(await requests(reopened),0);
  // The server charges up to 80 cells for initial placement, refilling at 320/s.
  await reopened.waitForTimeout(400);
  await reopened.evaluate(hash=>location.hash=hash,legacyLink);
  await at(reopened,old);
  await reopened.waitForTimeout(300);
  assert.deepEqual(await position(reopened),old);
  await reopened.close();
  const intended = await open(home,'normal',pinned);
  assert.deepEqual(await position(intended),old,'an intentional visit after the fix remains valid');
  assert.equal(await requests(intended),0);
  await home.close();

  const upgradeHome = await context();
  await upgradeHome.addInitScript(key=>{
    Object.defineProperty(navigator,'standalone',{ value:true });
    localStorage.setItem(key,'v2:iycc.24uq');
  },key);
  const fixed = await open(upgradeHome,'south','#'+legacyLink);
  assert.deepEqual(await position(fixed),busan,'a previously replayed icon must recover even away from Seoul');
  assert.equal(await requests(fixed),1);
  await upgradeHome.close();

  const returning = await context();
  const misplaced = await open(returning,'legacy');
  assert.deepEqual(await position(misplaced),seoul,'obsolete GPS cell saved on the expanded chart');
  assert.equal(await requests(misplaced),1);
  await misplaced.waitForTimeout(350);
  await misplaced.close();
  const repaired = await open(returning,'denied');
  assert.deepEqual(await position(repaired),seoul);
  assert.equal(await requests(repaired),0);
  await repaired.close();
  // A sleeping tab must not undo a more recent choice in another tab.
  for (const hash of ['x=873&y=99',legacyLink]) {
    const update = await open(returning,'denied','?b=old#'+hash);
    assert.deepEqual(await position(update),seoul);
    assert.equal(await requests(update),0);
    assert.equal(update.url(),url);
    await update.close();
  }
  const link = await open(returning,'denied','#'+legacyLink);
  assert.deepEqual(await position(link),old,'an explicit link still means exactly that place');
  await link.waitForTimeout(300);
  await link.close();
  const intentional = await open(returning,'south');
  assert.deepEqual(await position(intentional),old);
  assert.equal(await requests(intentional),0);
  await returning.close();

  const distant = await context();
  const denied = await open(distant, 'legacy-denied');
  assert.deepEqual(await position(denied),old,'no GPS evidence to change the last place');
  assert.equal(await stored(denied),'iycc.24uq');
  await denied.close();
  const different = await open(distant,'legacy-south');
  assert.deepEqual(await position(different),old,'a different GPS cell must not override a bookmark');
  await different.waitForTimeout(350);
  assert.equal(await stored(different),'v3:iycc.24uq');
  await different.close();
  const confirmed = await open(distant,'normal');
  assert.deepEqual(await position(confirmed),old);
  assert.equal(await requests(confirmed),0);
  await distant.close();

  const upgrade = await context();
  const oldTab = await open(upgrade,'normal','?b=old#x=873&y=99');
  assert.deepEqual(await position(oldTab),seoul,'raw update coordinates have no chart');
  assert.equal(await requests(oldTab),1);
  await upgrade.close();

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
  assert.equal(await stored(back), 'v3:' + new URLSearchParams(addressOf(busan,app.world)).get('at'));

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
  console.log('PASS iOS icon relaunch, old chart recovery, update handoff, intentional links, initial GPS, denied, invalid or blocked storage, immediate reload, new tab, manual GPS, link, typing, older tab, late GPS');
} finally { await browser.close(); await app.close(); }
