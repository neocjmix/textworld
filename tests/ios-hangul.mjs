// Replays the iPhone Korean keyboard recorded with ?input-trace=1 (2026-12):
// no composition events; each key deletes the character before the caret and
// inserts the recomposed one, and the keyboard keeps its last syllable after
// script replaces the DOM. WebKit sends no beforeinput for a deletion in an
// empty editing host. The fake keyboard below reproduces exactly that.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createTextworld } from '../server/index.js';
const app = createTextworld({ storagePath: ':memory:', now: () => 1_000_000 });
const { port } = await app.listen(0, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const passed = [];
async function scenario(name, run) {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${port}/health`);
    await page.setContent('<div id="input" contenteditable="true" role="textbox" style="white-space:pre"></div>');
    await page.evaluate(async () => {
      const { createNativeInput } = await import('/native-input.js');
      const { compose, decompose } = await import('/shared/hangul-jamo.js');
      const input = document.getElementById('input');
      // A one-line world: native contexts start at the cursor, like the map.
      const world = window.world = { rows: [''], r: 0, c: 0, origin: 0, context: '' };
      const put = (row, from, length, text) => { world.rows[row] = world.rows[row].padEnd(from).slice(0, from) + text + world.rows[row].slice(from + length); };
      window.bridge = createNativeInput(input, {
        replacementLead: true,
        onEdit(edit) {
          if (edit.before !== world.context) throw new Error(`context ${JSON.stringify(edit.before)} != ${JSON.stringify(world.context)}`);
          put(world.r, world.origin, edit.before.length, edit.after);
          world.context = edit.after; world.c = world.origin + edit.selectionEnd;
          return true;
        },
        onCommand(type) {
          if (type === 'deleteContentBackward' && world.c > 0) { put(world.r, world.c - 1, 1, ''); world.c--; }
          if (type === 'insertParagraph') { world.r++; world.c = 0; world.rows[world.r] ??= ''; }
          world.origin = world.c; world.context = '';
        },
        onReset() { world.origin = world.c; world.context = ''; },
      });
      window.moveTo = (r, c) => { world.r = r; world.c = c; for (let i = 0; i <= r; i++) world.rows[i] ??= ''; bridge.reset(); };
      input.focus();
      // WebKit editing as the iPhone keyboard drives it.
      const caret = () => { const s = getSelection(); const range = document.createRange(); range.selectNodeContents(input); range.setEnd(s.focusNode, s.focusOffset); return range.toString().length; };
      const place = offset => { const range = document.createRange(); if (input.firstChild) range.setStart(input.firstChild, offset); else range.setStart(input, 0); range.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(range); };
      const edit = (inputType, start, end, data) => {
        const node = input.firstChild || input;
        const targetRanges = [new StaticRange({ startContainer: node, startOffset: node === input ? 0 : start, endContainer: node, endOffset: node === input ? 0 : end })];
        const before = new InputEvent('beforeinput', { inputType, data, targetRanges, cancelable: true, bubbles: true });
        input.dispatchEvent(before);
        if (before.defaultPrevented) return;
        const text = input.textContent;
        input.textContent = text.slice(0, start) + (data ?? '') + text.slice(end);
        place(start + (data ?? '').length);
        input.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true }));
      };
      const deleteBackward = () => { const at = caret(); if (at > 0) edit('deleteContentBackward', at - 1, at, null); };
      const insertText = text => { const at = caret(); edit('insertText', at, at, text); };
      let held = [];
      window.keyboard = {
        key(jamo) {
          if (!held.length) { insertText(jamo); held = [jamo]; return; }
          const before = compose(held), after = compose([...held, jamo]);
          if (after.startsWith(before) && after.length > before.length) { insertText(after.slice(before.length)); held = decompose(after.at(-1)); return; }
          deleteBackward(); insertText(after);
          held = after.length > 1 ? decompose(after.at(-1)) : [...held, jamo];
        },
        backspace() {
          if (!held.length) { deleteBackward(); return; }
          held = held.slice(0, -1);
          deleteBackward();
          if (held.length) insertText(compose(held));
        },
        space() { insertText(' '); held = []; },
        enter() { const at = caret(); edit('insertParagraph', at, at, null); held = []; },
        type(keys) { for (const key of keys) this.key(key); },
      };
    });
    await run(page);
    assert.deepEqual(errors, []);
    passed.push(name); console.log(`PASS ${name}`);
  } finally { await page.close(); }
}
const rows = page => page.evaluate(() => world.rows.map(row => row.trimEnd()));
try {
  await scenario('After moving, the next syllable is not fused with the one typed before the move', async page => {
    await page.evaluate(() => { keyboard.type('ㅁㅜㄹ'); moveTo(1, 4); keyboard.type('ㄱㅣㄹ'); });
    assert.deepEqual(await rows(page), ['물', '    길']);
  });
  await scenario('Backspace after a move erases the characters before the new cursor', async page => {
    await page.evaluate(() => {
      keyboard.type('ㄱㅏ'); keyboard.space(); keyboard.type('ㄴㅏ');
      moveTo(0, 2); keyboard.backspace(); keyboard.backspace();
    });
    await page.waitForTimeout(150);
    assert.deepEqual(await rows(page), ['나']);
  });
  await scenario('Backspace after a move keeps erasing once the remembered syllable is used up', async page => {
    await page.evaluate(() => { keyboard.type('ㅁㅜㄹ'); keyboard.space(); keyboard.type('ㄱㅏㅂㅅㅏ'); });
    assert.deepEqual(await rows(page), ['물 갑사']);
    await page.evaluate(() => moveTo(0, 3));
    for (let i = 0; i < 3; i++) { await page.evaluate(() => keyboard.backspace()); await page.waitForTimeout(120); }
    assert.deepEqual(await rows(page), ['사']);
  });
  await scenario('Backspace on an empty line after Enter erases the previous character', async page => {
    await page.evaluate(() => { keyboard.type('ㄱㅏ'); keyboard.enter(); moveTo(0, 1); keyboard.backspace(); });
    await page.waitForTimeout(150);
    assert.deepEqual(await rows(page), ['', '']);
  });
  await scenario('Typing in place still composes syllables and reconverts the final consonant', async page => {
    await page.evaluate(() => { keyboard.type('ㅎㅏㄴㄱㅡㄹ'); keyboard.space(); keyboard.type('ㄱㅏㅂㅅㅏ'); keyboard.backspace(); });
    assert.deepEqual(await rows(page), ['한글 갑ㅅ']);
  });
  await scenario('A vowel after a move does not take the final consonant typed before it', async page => {
    await page.evaluate(() => { keyboard.type('ㄱㅏㄴ'); moveTo(2, 0); keyboard.type('ㅏㄴ'); });
    assert.deepEqual(await rows(page), ['간', '', 'ㅏㄴ']);
  });
  console.log(`${passed.length} iPhone Hangul replacement scenarios passed`);
} finally { await browser.close(); await app.close(); }
