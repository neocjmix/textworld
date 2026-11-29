import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyboardViewport } from '../public/keyboard-viewport.js';

function fixture() {
  const keyboard = createKeyboardViewport();
  const read = (time, height, options = {}) => keyboard.sample({ width: 390, height, layoutHeight: 844,
    focused: true, pageScale: true, docked: false, margin: 56, reduced: false, ...options }, time);
  read(0, 844, { focused: false });
  return { keyboard, read };
}

test('a first touch with a hardware keyboard does not displace the map', () => {
  const { keyboard, read } = fixture();
  keyboard.touch(10); keyboard.focus();
  for (const time of [16, 350, 730]) {
    const view = read(time, 844);
    assert.equal(view.anchor, 844 * .43); assert.equal(view.visible, false);
    assert.equal(view.controlsHeight, 844);
  }
});

test('a different keyboard can only invalidate half a cell of early movement', () => {
  const { keyboard, read } = fixture();
  for (const time of [100, 130, 160, 240]) read(time, 300);
  keyboard.blur(400); read(420, 844, { focused: false });
  keyboard.touch(600); keyboard.focus();
  const tentative = read(620, 844);
  assert.equal(tentative.visible, false);
  assert.equal(tentative.anchor, 844 * .43 - 13);
  assert.equal(read(830, 500).anchor, tentative.anchor);
  for (const time of [940, 956]) assert.equal(read(time, 500).anchor, tentative.anchor);
  assert.equal(read(972, 500).anchor, 444);
});

test('refocus during dismissal uses the currently visible viewport, and rotation invalidates the old inset', () => {
  const { keyboard, read } = fixture();
  for (const time of [200, 240, 275, 340]) read(time, 398);
  keyboard.blur(350); assert.equal(read(365, 398, { focused: false }).anchor, 844 * .43);
  keyboard.touch(380); keyboard.focus(); assert.equal(read(390, 398).anchor, 342);
  const landscape = { width: 844, layoutHeight: 390 };
  assert.equal(read(440, 174, landscape).anchor, 118);
  keyboard.blur(470); read(490, 390, { ...landscape, focused: false });
  keyboard.touch(520); keyboard.focus();
  assert.equal(read(530, 390, landscape).anchor, 390 * .43);
});
