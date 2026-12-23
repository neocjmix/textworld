// Mobile map, real socket and drawing code. Shift both clocks together and
// check a stationary view without issuing a repaint, reload or cursor move.
import assert from 'node:assert/strict';
import { devices, chromium, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { weatheringConfig } from '../server/weathering/runtime.js';

const halfHour = 1800_000, base = Date.now();
let now = base;
const app = createTextworld({ storagePath: ':memory:', now: () => now, weathering: weatheringConfig({}),
  metricsEnabled: false, visitorsEnabled: false, gmToken: '' });
app.world.densityController.decide = () => ({ changed: false });
const mobile = process.env.WEBKIT === '1' ? webkit : chromium;
const errors = [];
let browser;
try {
  const put = (id, y, text) => app.world.applyWrite({ author: 'author', id, epoch: app.world.epoch, x: 60, y, text });
  put('morning', 30, '귤');
  now += 19 * halfHour - 60_000;
  put('evening', 31, '밤');
  const { port } = await app.listen(0, '127.0.0.1');
  browser = await mobile.launch(mobile === webkit ? {} : { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    sessionStorage.setItem('textworld-intro-seen', '1');
    const actual = Date.now;
    window.shift = 0;
    Date.now = () => actual() + window.shift;
    window.alpha = {};
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (text === '귤' || text === '밤') window.alpha[text] = +this.globalAlpha.toFixed(2);
      return original.call(this, text, ...args);
    };
  });
  await page.goto('http://127.0.0.1:' + port + '/#x=64&y=32');
  const drawn = value => page.waitForFunction(v => window.alpha['귤'] === v && window.alpha['밤'] === 1,
    value, { timeout: 7000 });
  await drawn(1);
  const advance = async ms => {
    now += ms;
    await page.evaluate(delta => { window.shift += delta; }, ms);
  };
  for (const opacity of [.86, .72, .58, .44, .30]) {
    await advance(opacity === .86 ? 61_000 : halfHour);
    await drawn(opacity);
    assert.equal(app.world.weathering.stage(app.world.getCell(60, 30)), 0);
  }
  await advance(halfHour + 5000);
  await page.waitForFunction(() => {
    const { cells } = window.textworld.inspect();
    return cells.some(c => c.text === '밤') && !cells.some(c => c.y === 30 && (c.x === 60 || c.x === 61));
  }, null, { timeout: 12000 });
  assert.equal(app.world.getCell(60, 30).text, '');
  assert.equal(app.world.getCell(60, 31).text, '밤');
  assert.deepEqual(errors, []);
  console.log(mobile.name(), 'idle canvas 100, 86, 72, 58, 44, 30%, then expiry of both columns. New ink stays.');
} finally {
  await browser?.close();
  await app.close();
}
