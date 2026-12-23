// This deterministic encounter tests affordances. It cannot measure desire to
// interact. No production connection, GPS data or prior visitor text is used.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';

const app = createTextworld({ storagePath: ':memory:', metricsEnabled: false });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' }), headless: true });
const shots = process.env.SHOTS;
const errors = [], wires = new WeakMap();
const take = async (p, name) => {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await p.screenshot({ path: shots + '/' + name + '.png', scale: 'css' });
};
const state = async p => p.evaluate(() => window.textworld.inspect());
const at = async (name, palette, x, y) => {
  const p = await browser.newPage({ ...devices['Pixel 7'], viewport:{ width:390, height:844 }, screen:{ width:390, height:844 },
    deviceScaleFactor:2, reducedMotion:'reduce', locale:'ko-KR' });
  p.on('pageerror', e => errors.push(e.message));
  p.on('websocket', ws => wires.set(p, ws));
  if (process.env.DEBUG_EXPLORATION) p.on('websocket', w => w.on('framereceived', e => { if (typeof e.payload === 'string' && e.payload.includes('horizon')) console.log(name, e.payload); }));
  await p.addInitScript(value => {
    sessionStorage.setItem('textworld-intro-seen', '1');
    localStorage.setItem('textworld-profile', JSON.stringify(value));
  }, { name, palette });
  await p.goto('http://127.0.0.1:' + port + '/#x=' + x + '&y=' + y);
  await p.waitForFunction(x => window.textworld?.inspect().connected && window.textworld.inspect().cursor.x === x, x);
  return p;
};
const go = async (p, x, y) => {
  // A local prediction may still be waiting for its 40ms send, or be
  // refused. Never attribute a failed teleport to a missing bearing.
  const arrived = wires.get(p).waitForEvent('framereceived', { timeout: 4000, predicate: ({payload}) => {
    if (typeof payload !== 'string' || payload[0] !== '{') return false;
    const m = JSON.parse(payload);
    return m.type === 'error' || m.type === 'ack' && m.cursor?.x === x && m.cursor?.y === y;
  }});
  await p.evaluate(([x,y]) => { location.hash = 'x=' + x + '&y=' + y; }, [x,y]);
  const result = JSON.parse((await arrived).payload);
  assert.equal(result.type, 'ack', JSON.stringify(result));
  await p.waitForFunction(([x,y]) => { const c = window.textworld.inspect().cursor; return c.x === x && c.y === y; }, [x,y]);
};
const waitTotal = async (p, n) => p.waitForFunction(n => window.textworld.inspect().discovery.people.reduce((s,b) => s+b.count, 0) === n, n, {timeout:5000});
try {
  assert.equal(app.world.width, 4096, 'use production geometry for this fixture');
  const reader = await at('모래', 6, 3492, 399);
  assert.equal(await reader.locator('#population').count(),0);
  assert.ok(await reader.locator('#connection').isHidden());
  const tools = await reader.locator('.map-actions').boundingBox();
  assert.ok(tools.x>320 && tools.x+tools.width<=390);
  const [a,b,c] = await Promise.all([at('잔물결', 7, 3560, 399), at('여울', 5, 3566, 400), at('달', 10, 3492, 367)]);
  if (process.env.DEBUG_EXPLORATION) {
    await reader.waitForTimeout(1400);
    console.log([...app.hub.subs.values()].map(({actor:a})=>[a.horizon,a.source,a.hello,a.peer.x,a.peer.y,a.lastHorizon]), (await state(reader)).discovery,errors);
  }
  await waitTotal(reader, 3);
  await reader.waitForTimeout(250);
  const first = (await state(reader)).discovery;
  assert.ok(first.people.some(p => p.count === 2 && p.x > 350));
  assert.ok(first.people.some(p => p.count === 1 && p.y < 40));
  await reader.locator('.place.rim .rim-tag').first().waitFor({ state:'visible', timeout:4000 });
  const tags = await reader.evaluate(() => [...document.querySelectorAll('.rim-sign:not([hidden]) .rim-tag')].map(tag => {
    const r = tag.getBoundingClientRect(), style = getComputedStyle(tag);
    return { person:tag.parentElement.classList.contains('bearing'), text:tag.textContent,
      plain:!tag.querySelector('b') && style.backgroundColor==='rgba(0, 0, 0, 0)' && style.boxShadow==='none',
      fits:tag.lastChild.scrollWidth<=tag.lastChild.clientWidth,
      passes:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id === 'field',
      arrow:getComputedStyle(tag.querySelector('i'),'::after').borderTopWidth };
  }));
  assert.deepEqual(tags.filter(t=>t.person).map(t=>t.text).sort(),['','2']);
  assert.ok(tags.some(t=>!t.person && t.text));
  assert.ok(tags.every(t=>t.plain && t.fits && t.passes && t.arrow===tags[0].arrow));
  await take(reader, '01-bearings');
  await reader.locator('#overview-toggle').click();
  await reader.waitForFunction(() => window.textworld.inspect().overview.progress > .95);
  assert.equal(await reader.locator('#wayfinding').isVisible(), false);
  await reader.locator('#overview-toggle').click();
  await reader.waitForFunction(() => window.textworld.inspect().overview.progress === 0);
  assert.deepEqual((await state(reader)).cursor, { x:3492, y:399 });
  // Travel by scrolling the paper with two finger-width sweeps.
  await reader.waitForFunction(() => document.querySelector('#overview').hidden);
  const dev = await reader.context().newCDPSession(reader);
  const touch = (type, x) => dev.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{x,y:350,id:1}] : [] });
  for (let i = 0; i < 2; i++) {
    await touch('touchStart', 340);
    for (let n = 1; n <= 9; n++) await touch('touchMove', 340 - n * 30);
    await touch('touchEnd');
    await reader.waitForTimeout(220);
    if (process.env.DEBUG_EXPLORATION) console.log(i, (await state(reader)).cursor,(await state(reader)).peers.map(p => p.name), errors);
  }
  await reader.waitForFunction(() => window.textworld.inspect().peers.some(p => p.name === '잔물결'), null, {timeout:4000});
  await waitTotal(reader, 1);
  const arrived = await state(reader);
  assert.ok(Math.abs(arrived.cursor.x - 3560) < 20);
  await take(reader, '02-arrival');
  // There is no answer button. These are plain writes with ordinary cursors.
  await a.touchscreen.tap(182,402);
  await a.keyboard.insertText('지금 어디로 가요?');
  // The beginning of the question already tells us which way to pull.
  await reader.waitForFunction(() => window.textworld.inspect().localCells.some(c=>c.text==='지'),null,{timeout:4800});
  await reader.waitForTimeout(1150);
  assert.deepEqual((await state(reader)).discovery.traces,[]);
  assert.equal(await reader.locator('.reply-dot:not([hidden])').count(),0);
  await take(reader, '02a-cut');
  await touch('touchStart', 250);
  for (let i=1; i<=4; i++) await touch('touchMove', 250-27*i);
  await touch('touchEnd');
  await reader.waitForTimeout(220);
  await reader.waitForFunction(() => window.textworld.inspect().discovery.traces.some(t => !t.paired && !t.edge), null, {timeout:4800});
  await take(reader, '02b-open');
  await go(b,3560,400);
  await b.touchscreen.tap(185,390);
  await b.keyboard.insertText('바다가 보이는 쪽으로');
  if (process.env.DEBUG_EXPLORATION) {
    await reader.waitForTimeout(1200);
    for (const [i,p] of [a,b,reader].entries()) {
      const s=await state(p);
      console.log('traces', i, s.discovery.traces, s.cursor,s.camera,s.cells.length,errors);
      await take(p,'trace-'+i);
    }
  }
  for (const p of [a,b,reader]) await p.waitForFunction(() => window.textworld.inspect().discovery.traces.some(t => t.paired), null, {timeout:4500});
  await reader.waitForFunction(()=>['잔물결','여울'].every(name=>window.textworld.inspect().peers.some(p=>p.name===name)));
  assert.ok(await reader.locator('#connection').isHidden());
  await take(reader, '02c-answer');
  assert.equal(app.world.getCell(3560,399).text,'지');
  assert.equal(app.world.getCell(3560,400).text,'바');
  assert.notEqual(app.world.getCell(3560,399).author,app.world.getCell(3560,400).author);
  // Keep the two revisits and the 531-cell seam crossing inside a single
  // 640-cell burst even when no screenshots pace the fixture.
  await go(reader,3516,399);
  await reader.waitForFunction(() => !window.textworld.inspect().discovery.traces.some(t=>!t.edge), null, {timeout:4000});
  // Revisit from shared world cells after both authors have moved away.
  await go(a, 3602,380);
  await go(b, 3604,380);
  // A passing reader sees a coarse two-ink direction once the authors
  // clear that edge. No new-reply treatment belongs to this reader.
  await reader.waitForFunction(() => window.textworld.inspect().discovery.traces.some(t=>t.edge && t.paired && !t.unseen), null, {timeout:4200});
  await go(reader, 3567,404);
  await reader.waitForFunction(() => window.textworld.inspect().discovery.traces.some(t => t.paired), null, {timeout:4600});
  await take(reader, '02d-return');
  await go(reader, 2, 400);
  await go(a, 4040, 400);
  await waitTotal(reader, 1);
  await reader.waitForTimeout(1050);
  assert.ok((await state(reader)).discovery.people.some(p => p.x < 30), 'west through the seam');
  await go(a, 4092, 400);
  await waitTotal(reader, 0);
  await reader.setViewportSize({ width: 390, height: 350 });
  await reader.waitForTimeout(350);
  await take(reader, '03-short');
  assert.equal((await state(reader)).discovery.people.length, 0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ first, travelled:arrived.cursor.x-3492, remaining:arrived.discovery.people.length, errors }));
} finally { await browser.close(); await app.close(); }
