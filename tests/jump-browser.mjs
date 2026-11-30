import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createTextworld } from '../server/index.js';
import { decodeWire } from '../shared/wire.js';

const app = createTextworld({ storagePath: ':memory:' });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const contexts = await Promise.all([0, 1].map(() => browser.newContext({ ...devices['iPhone 13'] })));
const pages = await Promise.all(contexts.map(context => context.newPage()));
const [first, observer] = pages;
let selfId;
const jumps = [], errors = [];
first.on('pageerror', e => errors.push(e.message));
observer.on('pageerror', e => errors.push(e.message));
first.on('websocket', socket => socket.on('framereceived', frame => {
  const message = decodeWire(JSON.parse(frame.payload.toString()));
  if (message.type === 'snapshot' && !selfId) selfId = message.selfId;
}));
observer.on('websocket', socket => socket.on('framereceived', frame => {
  const message = decodeWire(JSON.parse(frame.payload.toString()));
  if (message.type === 'jump') jumps.push(message.id);
}));
try {
  await Promise.all(pages.map(page => page.goto(`http://127.0.0.1:${port}/#x=64&y=32`)));
  await Promise.all(pages.map(page => page.waitForFunction(() => window.textworld?.inspect().connected)));
  await first.locator('#intro').waitFor({ state: 'hidden' });
  await observer.waitForFunction(id => window.textworld.inspect().peers.some(peer => peer.id === id), selfId);
  const before = await first.evaluate(() => window.textworld.inspect().cursor);
  const baseCursorTop = await first.locator('#cursor').evaluate(element => element.getBoundingClientRect().top);
  const baseCanvasWidth = await observer.locator('#peer-cursors').evaluate(element => element.width);
  await first.locator('#jump').tap();
  await observer.waitForTimeout(150);
  assert.equal(jumps.filter(id => id === selfId).length, 1, 'observer receives the jump once');
  assert.ok(await first.locator('#cursor').evaluate(element => element.getBoundingClientRect().top) < baseCursorTop - 3, 'local cursor rises');
  assert.equal(await observer.locator('#peer-cursors').evaluate(element => element.width), baseCanvasWidth * 4, 'remote canvas animates at subcell resolution');
  assert.deepEqual(await first.evaluate(() => window.textworld.inspect().cursor), before, 'jump leaves the cursor coordinate unchanged');
  await first.locator('#jump').tap();
  await observer.waitForTimeout(100);
  assert.equal(jumps.filter(id => id === selfId).length, 1, 'landing prevents another jump');
  await first.waitForTimeout(550);
  const cdp = await contexts[0].newCDPSession(first);
  const button = await first.locator('#jump').boundingBox();
  const point = (id, x, y) => ({ id, x, y, radiusX: 3, radiusY: 3, force: 1 });
  const finger = point(1, 220, 300), fingerMoved = point(1, 190, 300);
  const jumpFinger = point(2, button.x + button.width / 2, button.y + button.height / 2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [fingerMoved] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [fingerMoved, jumpFinger] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [fingerMoved] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(1, 155, 300)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await observer.waitForTimeout(300);
  assert.equal(jumps.filter(id => id === selfId).length, 2, 'second finger triggers jump');
  const moved = await first.evaluate(() => window.textworld.inspect());
  assert.notEqual(moved.cursor.x, before.x, 'first finger continues dragging during jump');
  assert.equal(moved.zoom, 1, 'second finger on the button does not pinch');
  await first.locator('#field').tap({ position: { x: 250, y: 250 } });
  await first.keyboard.insertText('한');
  await first.waitForFunction(() => window.textworld.inspect().cells.some(cell => cell.text === '한'));
  assert.deepEqual(errors, []);
  console.log('mobile two-participant jump, landing cooldown, concurrent two-finger drag, pinch isolation, and Korean input passed');
} finally {
  await browser.close();
  await app.close();
}
