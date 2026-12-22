// Run against a local, isolated world. Observe what the browser paints and
// what SQLite stores, with the same text seen by a second participant.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, devices } from 'playwright';
import { buildAssets } from '../scripts/build-assets.mjs';
import { readAssetRelease } from '../server/asset-release.js';
// Seam scenarios are written for the compact 128-column world; the policy floor is tested elsewhere.
process.env.TEXTWORLD_DENSITY_PROFILE ??= 'compact';
const { createTextworld } = await import('../server/index.js');

const original = '<script>alert("Hello Literally")</script>';
const name = '<이름>&"사람"';
const dropText = '<접힘>&';
const gmLabel = '<종이>&"모양"';
const unknownKey = '<설정&오류>';
const richFlavor = '<b>서식 전용 문구</b>';
const temporary = await mkdtemp(join(tmpdir(), 'literally-plain-text-'));
let app, browser;
try {
  const root = resolve('.');
  await buildAssets(root, temporary);
  const gmToken = randomBytes(32).toString('hex');
  app = createTextworld({ storagePath: ':memory:', gmToken, staticRelease: await readAssetRelease(root, temporary) });
  const { port } = await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + port;
  // Keep the resident's automatic writes away from the fixture's input rows.
  assert.ok((await fetch(base + '/api/gm', { method: 'POST', headers: {
    authorization: 'Bearer ' + gmToken, 'content-type': 'application/json',
  }, body: JSON.stringify({ command: 'manual' }) })).ok);

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const opts = { userAgent: devices['Pixel 7'].userAgent, viewport: { width: 1100, height: 760 } };
  const writerContext = await browser.newContext(opts), readerContext = await browser.newContext(opts);
  await writerContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await writerContext.addInitScript(name => localStorage.setItem('textworld-profile', JSON.stringify({ name, palette: 2 })), name);
  const writer = await writerContext.newPage(), reader = await readerContext.newPage(), pane = await browser.newPage();
  const dialogs = [], errors = [];
  for (const page of [writer, reader, pane]) {
    page.setDefaultTimeout(7000);
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    page.on('pageerror', error => errors.push(error.message));
  }

  for (const path of ['/', '/gm.html', '/agents.html', '/cost.html']) {
    const response = await fetch(base + path);
    assert.ok(response.ok);
    const policy = response.headers.get('content-security-policy') || '';
    const scripts = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src '));
    assert.ok(scripts && scripts.includes("'self'") && !/unsafe-inline|unsafe-eval|\*/.test(scripts), path + ' script policy: ' + policy);
    assert.match(policy, /object-src 'none'/);
    assert.match(policy, /frame-ancestors 'none'/);
  }

  const startX = 42, y = 20;
  async function enter(page, x) {
    await page.goto(base + '/#x=' + x + '&y=' + y);
    await page.waitForFunction(({ x, y }) => {
      const s = window.textworld?.inspect();
      return s?.connected && s.cursor.x === x && s.cursor.y === y && !s.cameraActive;
    }, { x, y });
  }
  await Promise.all([enter(writer, startX), enter(reader, 62)]);
  const input = writer.locator('#input');
  await writer.bringToFront();
  await input.focus();
  await writer.evaluate(async ({ original, richFlavor }) => {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([original], { type: 'text/plain' }),
      'text/html': new Blob([richFlavor], { type: 'text/html' }),
    })]);
  }, { original, richFlavor });
  await writer.keyboard.press('ControlOrMeta+v');
  await writer.waitForFunction(text => document.getElementById('input').textContent === text && !window.textworld.inspect().pending, original);
  assert.equal(await input.locator('*').count(), 0);
  // Select existing text: HTML-only data must not turn into a deletion.
  const pasteBlocked = await input.evaluate((el, richFlavor) => {
    const selection = getSelection(), range = document.createRange();
    range.selectNodeContents(el); selection.removeAllRanges(); selection.addRange(range);
    const transfer = new DataTransfer(); transfer.setData('text/html', richFlavor);
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
    el.dispatchEvent(paste); selection.collapseToEnd(); return paste.defaultPrevented;
  }, richFlavor);
  assert.ok(pasteBlocked);
  assert.equal(await input.textContent(), original);

  const dropAcceptedAsText = await input.evaluate((el, { dropText, richFlavor }) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', dropText); transfer.setData('text/html', richFlavor);
    const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer });
    el.dispatchEvent(drop); return drop.defaultPrevented;
  }, { dropText, richFlavor });
  assert.ok(dropAcceptedAsText, 'browser rich drop default must be cancelled');
  await writer.waitForFunction(text => document.getElementById('input').textContent === text, original + dropText);
  const cdp = await writerContext.newCDPSession(writer);
  await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  assert.ok(await writer.evaluate(() => window.textworld.inspect().composing));
  const draft = await input.textContent();
  assert.ok(await input.evaluate((el, richFlavor) => {
    const transfer = new DataTransfer(); transfer.setData('text/html', richFlavor);
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer });
    el.dispatchEvent(event); return event.defaultPrevented;
  }, richFlavor));
  assert.equal(await input.textContent(), draft, 'a rich drop must preserve the in-progress native composition');
  await cdp.send('Input.insertText', { text: '한' });
  const expected = original + dropText + '한';
  await writer.waitForFunction(text => document.getElementById('input').textContent === text &&
    !window.textworld.inspect().composing && !window.textworld.inspect().pending, expected);
  assert.equal(await input.locator('*').count(), 0);

  // Read database values and reconstruct visual-order glyphs at the reader.
  const stored = app.world.db.prepare('SELECT text FROM cells WHERE y=? AND x>=? AND width!=0 ORDER BY x').all(y, startX);
  assert.equal(stored.map(cell => cell.text).join(''), expected);

  async function verifyCanvas() {
    await reader.waitForFunction(({ y, startX, expected, name }) => {
      const s = window.textworld?.inspect();
      return s?.connected && !s.cameraActive && s.peers.some(peer => peer.name === name)
        && s.cells.filter(c => c.y === y && c.x >= startX && c.width !== 0).sort((a,b) => a.x-b.x).map(c => c.text).join('') === expected;
    }, { y, startX, expected, name });
    const painted = await reader.evaluate(async () => {
      const ctx = document.getElementById('field').getContext('2d');
      const fillText = ctx.fillText, rows = new Map(), labels = [];
      ctx.fillText = function(text, x, y, ...args) {
        if (this.font.includes('Sarasa')) {
          if (!rows.has(y)) rows.set(y, new Map());
          rows.get(y).set(x, text);
        } else labels.push(text);
        return fillText.call(this, text, x, y, ...args);
      };
      try {
        window.textworld.repaint();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { rows: [...rows.values()].map(row => [...row].sort(([a], [b]) => a-b).map(entry => entry[1]).join('')), labels };
      } finally { ctx.fillText = fillText; }
    });
    assert.ok(painted.rows.some(row => row.includes(expected)), 'literal world text painted by Canvas');
    assert.ok(painted.labels.includes(name), 'literal profile name painted by Canvas');
    assert.deepEqual(dialogs, []);
  }
  await verifyCanvas();
  await reader.reload();
  await verifyCanvas();
  console.log('PASS literal clipboard, plain drop, Korean IME, persisted cells, peer names and remote canvas after reconnect');

  await pane.goto(base + '/gm.html'); await pane.locator('#key').fill(gmToken);
  const readConfig = pane.waitForResponse(r => r.url() === base + '/api/gm' && r.request().method() === 'GET');
  await pane.locator('#connect').click();
  const config = (await (await readConfig).json()).config;
  config.actions.step.label = gmLabel;
  config.phrases.mutter.push(original);
  await pane.locator('#panel').waitFor();
  async function importConfig(value) {
    const pending = pane.waitForFunction(() => document.getElementById('revision').textContent.includes('초안'));
    await pane.locator('#import').setInputFiles({ name: 'design.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
    await pending;
  }
  await importConfig(config);
  await pane.locator('#apply').click();
  await pane.getByText('설정을 적용했습니다.').waitFor();
  const option = pane.locator('#action option[value="step"]');
  assert.equal(await option.textContent(), gmLabel); assert.equal(await option.locator('*').count(), 0);
  // Dispatch through the live CodeMirror editor and compare its whole model via export.
  const rejected = await pane.locator('.cm-content').evaluate((el, richFlavor) => {
    const transfer = new DataTransfer(); transfer.setData('text/html', richFlavor);
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer });
    el.dispatchEvent(event); return event.defaultPrevented;
  }, richFlavor);
  assert.ok(rejected);
  const downloadReady = pane.waitForEvent('download');
  await pane.locator('#export').click();
  const stream = await (await downloadReady).createReadStream(), parts = [];
  for await (const bytes of stream) parts.push(bytes);
  assert.deepEqual(JSON.parse(Buffer.concat(parts)), config);
  await importConfig({ ...config, [unknownKey]: true });
  const validationReady = pane.waitForResponse(r => r.url() === base + '/api/gm' && r.request().method() === 'POST');
  await pane.locator('#validate').click();
  const response = await validationReady;
  assert.equal(response.status(), 400);
  const { error } = await response.json();
  assert.ok(error.includes(unknownKey), 'validator preserved the unrecognized field in the message');
  await pane.waitForFunction(error => document.getElementById('message').textContent === error, error);
  assert.equal(await pane.locator('#message *').count(), 0);
  assert.deepEqual(errors, []); assert.deepEqual(dialogs, []);
  console.log('PASS GM editor, literal action options, JSON export and reflected validation error under page CSP');
} finally {
  await browser?.close();
  await app?.close();
  await rm(temporary, { recursive: true, force: true });
}
