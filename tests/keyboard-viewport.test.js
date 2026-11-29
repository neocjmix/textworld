import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyboardViewport } from '../public/keyboard-viewport.js';

function fixture() {
  const keyboard = createKeyboardViewport();
  const read = (time, height, options = {}) => keyboard.sample({ width: 390, height, layoutHeight: 844,
    focused: true, pageScale: true, docked: false, margin: 56, reduced: false, ...options }, time);
  const hold = (time, height, options) => {
    let sample;
    for (let offset = 0; offset <= 320; offset += 16) sample = read(time + offset, height, options);
    return sample;
  };
  read(0, 844, { focused: false });
  return { keyboard, read, hold };
}

test('a first touch with a hardware keyboard keeps the reading position', () => {
  const { keyboard, read } = fixture();
  keyboard.touch(10);
  for (const time of [16, 350, 730]) {
    const view = read(time, 844);
    assert.equal(view.anchor, 844 * .43); assert.equal(view.visible, false);
    assert.equal(view.controlsHeight, 844);
  }
});

test('a different keyboard can only invalidate half a cell of early movement', () => {
  const { keyboard, read, hold } = fixture();
  hold(100, 300);
  keyboard.blur(); hold(500, 844, { focused: false });
  keyboard.touch(900);
  const tentative = read(916, 844);
  assert.equal(tentative.visible, false); assert.equal(tentative.anchor, 844 * .43 - 13);
  assert.equal(read(920, 500).anchor, tentative.anchor);
  assert.equal(read(936, 500).anchor, tentative.anchor);
  assert.equal(hold(950, 500).anchor, 444);
});

test('a focus handoff holds the docked cell and rotation drops the portrait measurement', () => {
  const { keyboard, read, hold } = fixture();
  hold(100, 398);
  keyboard.blur(); assert.equal(read(450, 398, { focused: false }).anchor, 342);
  keyboard.touch(475); assert.equal(read(490, 398).anchor, 342);
  const landscape = { width: 844, layoutHeight: 390 };
  assert.equal(read(520, 174, landscape).anchor, 118);
  keyboard.blur(); hold(580, 390, { ...landscape, focused: false });
  keyboard.touch(940);
  assert.equal(read(960, 390, landscape).anchor, 390 * .43);
});

test('a settled dock tracks fractional height changes without revisiting the reading position', () => {
  const { read, hold } = fixture();
  assert.equal(hold(100, 530).anchor, 474);
  for (const [t, h] of [[500, 529.5], [516, 529.5], [532, 529], [548, 529], [564, 529.5]]) {
    const view = read(t, h);
    assert.ok(view.inputReady && view.anchor >= 473 && view.anchor <= 474);
  }
});

test('one full-height outlier does not dismiss the keyboard, and a restored toolbar becomes the reading height', () => {
  const { keyboard, read, hold } = fixture();
  hold(100, 530);
  assert.equal(read(450, 844).anchor, 474);
  assert.equal(read(466, 530).anchor, 474);
  keyboard.blur();
  const closed = hold(550, 748, { focused: false });
  assert.equal(closed.visible, false); assert.equal(closed.anchor, 748 * .43);
});

test('the two recorded iPhone openings never steer or crop the map to a 166 ms low viewport', () => {
  for (const reduced of [false, true]) {
    const { keyboard, read } = fixture();
    const sample = (time, height, focused = true) => read(time, height, { width: 402, layoutHeight: 714, focused, reduced });
    sample(0, 714, false);
    for (const [start, steps] of [[100, [95, 179, 345]], [2100, [95, 179, 345]], [4100, [84, 180, 346]]]) {
      keyboard.touch(start);
      for (let t = 0; t < 1100; t += 1000 / 60) {
        const raw = t < steps[0] ? 714 : t >= steps[1] && t < steps[2] ? 178 : 406;
        const view = sample(start + t, raw);
        assert.ok(view.anchor >= 307.02 - .01 && view.anchor <= 350, `camera followed the transient reading at ${t} ms`);
        assert.ok(view.controlsHeight >= 406 && view.height >= 406, `controls or map clipped at ${t} ms`);
        if (raw === 178) assert.equal(view.inputReady, false, 'keep the invisible focus host safely above this reading');
        if (t > 800) { assert.equal(view.anchor, 350); assert.equal(view.height, 406); assert.ok(view.inputReady); }
      }
      keyboard.blur();
      for (let t = 1100; t < 1800; t += 16) sample(start + t, 714, false);
      assert.equal(sample(start + 1800, 714, false).anchor, 714 * .43);
    }
  }
});

test('a real second contraction is accepted within a bounded time even with fractional noise', () => {
  const { read, hold } = fixture();
  assert.equal(hold(100, 480).anchor, 424);
  for (let t = 0; t <= 420; t += 15) {
    const raw = 240 + (t % 30 ? .4 : 0);
    const view = read(500 + t, raw);
    if (t <= 166) { assert.equal(view.height, 480); assert.equal(view.anchor, 424); }
    if (t >= 350) {
      assert.ok(Math.abs(view.height - 240) < 1 && Math.abs(view.anchor - 184) < 1);
      assert.ok(view.inputReady && !view.measuring);
    }
  }
});

test('a dock rectangle corroborates a real height change without a waiting period', () => {
  const { read, hold } = fixture();
  hold(100, 480);
  const view = read(500, 240, { docked: true });
  assert.equal(view.height, 240); assert.equal(view.anchor, 184);
});
