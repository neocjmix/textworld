// Native Chromium edit ranges plus explicit late-event regressions. CDP and
// synthetic boundary cases do not replace real OS keyboard acceptance tests.
import assert from 'node:assert/strict';
import { devices, chromium } from 'playwright';
// Seam scenarios are written for the compact 128-column world; the policy floor is tested elsewhere.
process.env.TEXTWORLD_DENSITY_PROFILE ??= 'compact';
const { createTextworld } = await import('../server/index.js');
const { userAgent } = devices['Pixel 7'];

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox'],
});
const results = [];
const sessions = new WeakMap();

async function nativeSession(page) {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  return sessions.get(page);
}

async function nativeText(page) {
  return page.locator('#input').textContent();
}

async function scenario(name, run) {
  const app = createTextworld({ storagePath: ':memory:' });
  const address = await app.listen(0, '127.0.0.1');
  const context = await browser.newContext({ userAgent });
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${address.port}/#x=7&y=8`);
    await page.waitForFunction(() => {
      const state = window.textworld?.inspect();
      return state?.connected && state.peers[0]?.x === 7 && state.peers[0]?.y === 8;
    });
    await page.locator('#field').click();
    await run({ app, page });
    await page.waitForFunction(() => {
      const state = window.textworld.inspect();
      return !state.motionActive && !state.cameraActive;
    });
    const state = await page.evaluate(() => window.textworld.inspect());
    for (const [axis, extent, span] of [['x', state.world.width, state.viewport.cols], ['y', state.world.height, state.viewport.rows]]) {
      const distance = state.camera[axis] + span * (axis === 'y' ? .43 : .5) - state.cursor[axis] - 0.5;
      const wrapped = ((distance + extent / 2) % extent + extent) % extent - extent / 2;
      assert.ok(Math.abs(wrapped) < 1e-6, `${axis} native input cursor must return to center after motion settles`);
    }
    results.push(name);
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
    await app.close();
  }
}

async function beginComposition(page, text = '한', replacement = {}) {
  await page.evaluate(({ text, replacement }) => {
    const input = document.getElementById('input');
    input.focus();
    const selection = getSelection();
    const before = document.createRange();
    before.selectNodeContents(input);
    before.setEnd(selection.anchorNode, selection.anchorOffset);
    const start = replacement.replacementStart ?? before.toString().length;
    window.regressionCompositionRange = { start, end: start + text.length };
  }, { text, replacement });
  await (await nativeSession(page)).send('Input.imeSetComposition', {
    text, selectionStart: text.length, selectionEnd: text.length, ...replacement,
  });
}

async function finishComposition(page, text = '한') {
  await (await nativeSession(page)).send('Input.insertText', { text });
  await page.waitForFunction(() => window.textworld.inspect().pending === 0);
}

async function finishInvalidatedComposition(page, text = '한') {
  // Navigation invalidates the world mapping while the IME still owns this DOM
  // range. Deliver its late replacement/end explicitly. A fresh CDP insertText
  // after the range has ended would represent a legitimate new user insertion.
  await page.evaluate(text => {
    const input = document.getElementById('input');
    const { start, end } = window.regressionCompositionRange;
    const pointAt = offset => {
      const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (offset <= node.length) return { node, offset };
        offset -= node.length;
      }
      if (offset === 0) return { node: input, offset: input.childNodes.length };
      throw new Error('The invalidated native composition range was rewritten');
    };
    const first = pointAt(start), last = pointAt(end);
    const target = new StaticRange({
      startContainer: first.node, startOffset: first.offset,
      endContainer: last.node, endOffset: last.offset,
    });
    input.dispatchEvent(new InputEvent('beforeinput', {
      data: text, inputType: 'insertCompositionText', isComposing: true,
      bubbles: true, cancelable: false, targetRanges: [target],
    }));
    const range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset);
    range.deleteContents();
    const inserted = document.createTextNode(text);
    range.insertNode(inserted);
    getSelection().setBaseAndExtent(inserted, text.length, inserted, text.length);
    input.dispatchEvent(new InputEvent('input', {
      data: text, inputType: 'insertCompositionText', isComposing: true, bubbles: true,
    }));
    input.dispatchEvent(new CompositionEvent('compositionend', { data: text }));
    // A final result notification carries no new target range or DOM change.
    input.dispatchEvent(new InputEvent('input', {
      data: text, inputType: 'insertText', isComposing: false, bubbles: true,
    }));
  }, text);
  await page.waitForFunction(() => !window.textworld.inspect().composing && window.textworld.inspect().pending === 0);
}

async function densitySnapshot(app, page, { width = 64, height = 32 } = {}) {
  const resize = app.world.resize(width, height, undefined, { seed:42 });
  await page.waitForFunction(epoch => window.textworld.inspect().world.epoch === epoch, app.world.epoch);
  return {resize,state:await page.evaluate(()=>window.textworld.inspect())};
}

try {
  await scenario('native composition commits exactly once despite a repeated final result', async ({ app, page }) => {
    await beginComposition(page);
    assert.equal(app.world.snapshot().cells.length, 0, 'uncommitted composition must stay local');
    await finishComposition(page);
    await page.evaluate(() => document.getElementById('input').dispatchEvent(new InputEvent('input', {
      data: '한', inputType: 'insertText', isComposing: false, bubbles: true,
    })));
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.equal(app.world.seq, 1);
    assert.deepEqual(app.world.snapshot().cells.filter(cell => cell.text).map(({ x, y, text }) => ({ x, y, text })),
      [{ x: 7, y: 8, text: '한' }]);
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 9, y: 8 });
  });

  await scenario('ordinary snapshots preserve active native composition', async ({ app, page }) => {
    await beginComposition(page);
    for (const socket of app.wss.clients) socket.emit('message', Buffer.from(JSON.stringify({ type: 'sync' })));
    await page.waitForTimeout(80);
    assert.equal(await nativeText(page), '한');
    assert.equal(await page.evaluate(() => window.textworld.inspect().composing), true);
    await finishComposition(page);
    assert.equal(app.world.seq, 1);
    assert.equal(app.world.getCell(7, 8).text, '한');
  });

  await scenario('navigation cancels composition instead of writing at the new location', async ({ app, page }) => {
    await beginComposition(page);
    await page.evaluate(() => { location.hash = 'x=20&y=12'; });
    await page.waitForFunction(() => window.textworld.inspect().cursor.x === 20);
    assert.equal(await nativeText(page), '한');
    await finishInvalidatedComposition(page);
    assert.equal(app.world.snapshot().cells.length, 0);
    assert.equal(app.world.seq, 0);
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x:20,y:12 });
  });

  await scenario('map panning cancels composition before a late completion', async ({ app, page }) => {
    await beginComposition(page);
    await page.evaluate(() => {
      const canvas = document.getElementById('field');
      const state = window.textworld.inspect();
      const width = canvas.getBoundingClientRect().width / state.viewport.cols;
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: width * 2, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => window.textworld.inspect().cursor.x === 9);
    await page.evaluate(() => document.getElementById('input').dispatchEvent(
      new CompositionEvent('compositionupdate', { data: '하' }),
    ));
    assert.equal(await page.evaluate(() => window.textworld.inspect().preedit), '', 'cancelled preedit must not reappear');
    assert.equal(await nativeText(page), '한');
    await finishInvalidatedComposition(page);
    assert.equal(app.world.snapshot().cells.length, 0);
    assert.equal(app.world.seq, 0);
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 9, y: 8 });
  });

  await scenario('native beforeinput deletion commits once and retains the surrounding context', async ({ app, page }) => {
    await page.locator('#input').focus();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'input');
    await page.keyboard.insertText('AB');
    await page.waitForFunction(() => window.textworld.inspect().cells.length === 2 && window.textworld.inspect().pending === 0);
    assert.equal(await nativeText(page), 'AB', 'native text context must survive normal commits for Korean replacement');
    await page.evaluate(() => {
      window.regressionDeletionEvents = [];
      const input = document.getElementById('input');
      for (const type of ['beforeinput', 'input']) input.addEventListener(type, event => {
        if (event.inputType !== 'deleteContentBackward') return;
        const range = event.getTargetRanges()[0];
        window.regressionDeletionEvents.push({
          type, text: input.textContent,
          range: range ? [range.startOffset, range.endOffset] : null,
        });
      });
    });
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => window.textworld.inspect().cells.length === 1 && window.textworld.inspect().pending === 0);
    assert.equal(app.world.seq, 2);
    assert.equal(app.world.getCell(7, 8).text, 'A');
    assert.equal(app.world.getCell(8, 8).text, '');
    assert.equal(await nativeText(page), 'A');
    assert.deepEqual(await page.evaluate(() => window.regressionDeletionEvents), [
      { type: 'beforeinput', text: 'AB', range: [1, 2] },
      { type: 'input', text: 'A', range: null },
    ]);
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 8, y: 8 });
  });

  await scenario('Scattered resize preserves native context and appends at the corrected cursor', async ({ app, page }) => {
    const cdp = await nativeSession(page);
    await cdp.send('Input.insertText', { text: 'ㅎ' });
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    const { state } = await densitySnapshot(app, page);
    assert.equal(await nativeText(page), 'ㅎ');
    await cdp.send('Input.insertText', { text: '한' });
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.equal(app.world.getCell(state.cursor.x, state.cursor.y)?.text, '한');
  });

  await scenario('Active Korean reconversion follows the remapped glyph across scattered resize', async ({ app, page }) => {
    const cdp = await nativeSession(page);
    await cdp.send('Input.insertText', { text: 'ㅎ' });
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    await beginComposition(page, '하', { replacementStart: 0, replacementEnd: 1 });
    await densitySnapshot(app, page);
    const head = app.world.snapshot().cells.find(c => c.text === 'ㅎ');
    assert.equal(await nativeText(page), '하');
    assert.equal(await page.evaluate(() => window.textworld.inspect().preedit), '하');
    await finishComposition(page, '하');
    assert.equal(app.world.getCell(head.x, head.y).text, '하');
    assert.equal(app.world.snapshot().cells.filter(c => c.text === 'ㅎ').length, 0);
  });

  await scenario('A resize snapshot acknowledges an accepted edit without cancelling its next composition', async ({ app, page }) => {
    let hold = true;
    for (const socket of app.wss.clients) {
      const send = socket.send.bind(socket);
      socket.send = (data, ...args) => {
        if (!hold || typeof data !== 'string' || JSON.parse(data).type !== 'ack') send(data, ...args);
      };
    }
    const cdp = await nativeSession(page);
    await cdp.send('Input.insertText', { text: 'A' });
    await page.waitForFunction(() => window.textworld.inspect().pending === 1);
    await beginComposition(page);
    await densitySnapshot(app, page);
    hold = false;
    assert.equal(await nativeText(page), 'A한');
    assert.equal(await page.evaluate(() => window.textworld.inspect().pending), 0);
    const { cursor } = await page.evaluate(() => window.textworld.inspect());
    await finishComposition(page);
    assert.equal(app.world.getCell(cursor.x, cursor.y).text, '한');
    assert.equal(app.world.snapshot().cells.filter(c => c.text === 'A').length, 1);
  });

  await scenario('A composition with no committed glyph follows the corrected cursor', async ({ app, page }) => {
    await beginComposition(page);
    const { state } = await densitySnapshot(app, page);
    assert.equal(await nativeText(page), '한');
    await finishComposition(page);
    assert.equal(app.world.getCell(state.cursor.x, state.cursor.y).text, '한');
  });

  await scenario('Reconversion across a former torus edge survives expansion', async ({ app, page }) => {
    await page.evaluate(() => { location.hash = 'x=126&y=8'; });
    await page.waitForFunction(() => window.textworld.inspect().cursor.x === 126);
    const cdp = await nativeSession(page);
    await cdp.send('Input.insertText', { text: 'ㅎ' });
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 0, y: 8 });
    await beginComposition(page, '하', { replacementStart: 0, replacementEnd: 1 });
    await densitySnapshot(app, page, { width: 256, height: 128 });
    const head = app.world.snapshot().cells.find(c => c.text === 'ㅎ');
    await finishComposition(page, '하');
    assert.equal(app.world.getCell(head.x, head.y).text, '하');
    assert.equal(app.world.snapshot().cells.filter(c => c.text === 'ㅎ').length, 0);
  });
  await scenario('Selecting the current world address resets both native context and its spatial mapping', async ({ app, page }) => {
    await page.keyboard.insertText('ABC');
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.equal(await nativeText(page), 'ABC');
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 10, y: 8 });
    await page.evaluate(() => new Promise(resolve => {
      addEventListener('hashchange', () => requestAnimationFrame(resolve), { once: true });
      location.hash = 'x=10&y=8';
    }));
    assert.equal(await nativeText(page), '', 'same-address navigation must reset the DOM and ledger together');
    await page.keyboard.insertText('D');
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.equal(app.world.getCell(10, 8)?.text, 'D');
    assert.equal(app.world.getCell(9, 8)?.text, 'C');
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 11, y: 8 });
  });

  await scenario('Unsupported word and page navigation cannot move a hidden native caret away from the world cursor', async ({ app, page }) => {
    await page.keyboard.insertText('ABC');
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    const seq = app.world.seq;
    const selected = () => page.evaluate(() => {
      const selection = getSelection(), input = document.getElementById('input');
      const range = document.createRange(); range.selectNodeContents(input);
      range.setEnd(selection.focusNode, selection.focusOffset);
      return { offset: range.toString().length, cursor: window.textworld.inspect().cursor };
    });
    for (const key of ['Control+ArrowLeft', 'Control+ArrowRight', 'Control+ArrowUp', 'Control+ArrowDown',
      'Control+Home', 'Control+End', 'Alt+ArrowLeft', 'Alt+ArrowRight', 'Meta+ArrowLeft', 'Meta+ArrowRight',
      'Control+PageUp', 'Control+PageDown', 'PageUp', 'PageDown']) {
      await page.keyboard.press(key);
      assert.deepEqual(await selected(), { offset: 3, cursor: { x: 10, y: 8 } }, `${key} changed only the hidden caret`);
      assert.equal(app.world.seq, seq, `${key} must not edit cells`);
    }
    await page.keyboard.insertText('D');
    await page.waitForFunction(() => window.textworld.inspect().pending === 0);
    assert.equal(app.world.getCell(10, 8)?.text, 'D');
    assert.deepEqual(await page.evaluate(() => window.textworld.inspect().cursor), { x: 11, y: 8 });
  });
  console.log(JSON.stringify({ passed: results.length, coverage: 'native Chromium Korean ranges, density-resize snapshots, explicit late-event variants, context resets and visible navigation', results }));
} finally {
  await browser.close();
}
