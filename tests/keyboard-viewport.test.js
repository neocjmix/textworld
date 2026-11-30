import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyboardViewport } from '../public/keyboard-viewport.js';

function fixture(resting = 714) {
  const keyboard = createKeyboardViewport();
  const read = (time, height, options = {}) => keyboard.sample({ width: 402, height, layoutHeight: resting,
    focused: true, pageScale: true, docked: false, margin: 56, reduced: false, ...options }, time);
  const hold = (time, height, options) => {
    let sample;
    for (let offset = 0; offset <= 320; offset += 16) sample = read(time + offset, height, options);
    return sample;
  };
  read(0, resting, { focused: false });
  return { keyboard, read, hold };
}

test('the CSS viewport docks at any height, including a shallow keyboard and a very short remaining screen', () => {
  for (const height of [704, 651, 518, 406, 349, 267, 178, 113, 74, 13, 1]) {
    const { read, hold } = fixture();
    const view = read(50, height, { layoutHeight: height });
    assert.equal(view.height, height); assert.equal(view.placement, 'layout');
    assert.equal(hold(66, height, { layoutHeight: height }).anchor, Math.max(height / 2, height - 56));
  }
});

test('a hardware keyboard, a different keyboard on reopen, and a page-scale change cannot predict a previous dock', () => {
  const { keyboard, hold, read } = fixture();
  assert.equal(hold(100, 714).anchor, 714 * .43);
  assert.equal(hold(500, 207).anchor, 151);
  keyboard.blur(); hold(900, 714, { focused: false });
  const warm = read(1300, 714);
  assert.equal(warm.visible, false); assert.equal(warm.anchor, 714 * .43);
  const zoom = read(1316, 293, { pageScale: false });
  assert.equal(zoom.placement, 'zoom'); assert.equal(zoom.anchor, 293 * .43);
  assert.equal(hold(1350, 582).anchor, 714 * .43);
});

test('two recorded iPhone openings use a stable CSS layout, or reveal only the covered cell when CSS stays full', () => {
  for (const reduced of [false, true]) for (const tracksKeyboard of [false, true]) {
    const { keyboard, read } = fixture();
    for (const [start, [first, dip, back]] of [[100, [95, 179, 345]], [2100, [84, 180, 346]]]) {
      for (let t = 0; t < 1100; t += 1000 / 60) {
        const raw = t < first ? 714 : t >= dip && t < back ? 178 : 406;
        const layout = tracksKeyboard && t >= first ? 406 : 714;
        const view = read(start + t, raw, { reduced, layoutHeight: layout });
        assert.ok(view.height >= 406 && view.controlsHeight >= 406);
        assert.ok(view.anchor >= 714 * .43 && view.anchor <= 350);
        if (raw === 178) assert.equal(view.inputReady, false);
        if (t > 800) {
          assert.ok(view.inputReady); assert.equal(view.height, 406);
          assert.equal(view.placement, tracksKeyboard ? 'layout' : 'reveal');
          assert.equal(view.anchor, tracksKeyboard ? 350 : 714 * .43);
        }
      }
      keyboard.blur();
      for (let t = 1100; t < 1800; t += 16) read(start + t, 714, { focused: false });
    }
  }
});

test('a persistent visual contraction below a stale layout is accepted once, including fractional readings', () => {
  const { hold, read } = fixture();
  assert.equal(hold(100, 480, { layoutHeight: 480 }).placement, 'layout');
  for (let t = 0; t <= 420; t += 15) {
    const raw = 240 + (t % 30 ? .4 : 0);
    const view = read(500 + t, raw, { layoutHeight: 480 });
    if (t <= 166) { assert.equal(view.height, 480); assert.equal(view.anchor, 424); }
    if (t >= 300) {
      assert.equal(view.placement, 'reveal'); assert.ok(Math.abs(view.height - 240) < 1 && Math.abs(view.anchor - 184) < 1);
    }
  }
});

test('an actual reversal in the CSS box switches only that opening to reveal; a lasting contraction can still dock', () => {
  for (const rebounds of [true, false]) {
    const { keyboard, hold, read } = fixture();
    assert.equal(hold(100, 433, { layoutHeight: 433 }).anchor, 377);
    for (let t = 0; t < 160; t += 16) {
      const view = read(500 + t, 205, { layoutHeight: 205 });
      assert.equal(view.height, 433); assert.equal(view.anchor, 377);
    }
    const end = rebounds ? 433 : 205;
    const view = hold(660, end, { layoutHeight: end });
    assert.equal(view.height, end); assert.equal(view.placement, rebounds ? 'reveal' : 'layout');
    assert.equal(view.anchor, end - 56);
    keyboard.blur(); hold(1050, 714, { focused: false });
    assert.equal(hold(1450, 510, { layoutHeight: 510 }).placement, 'layout');
  }
});

test('a pause on the way to a taller keyboard does not pull a readable cell towards an intermediate bottom', () => {
  for (const reduced of [false, true]) {
    const { read } = fixture(844);
    let view;
    for (let t = 0; t < 1100; t += 16) {
      const h = t < 100 ? 844 : t < 245 ? 650 : t < 277 ? 530 : 398;
      view = read(t, h, { layoutHeight: h, reduced });
      assert.ok(view.anchor <= 844 * .43);
    }
    assert.equal(view.anchor, 342);
  }
});

test('the reveal anchor stays on its row through candidate changes and focus handoff, and dismissal rebases the toolbar', () => {
  const { keyboard, hold, read } = fixture(844);
  assert.equal(hold(100, 315).anchor, 259);
  assert.equal(hold(440, 530).anchor, 259);
  for (const [t, h] of [[800,529], [816,529.5], [832,528.8]]) assert.equal(read(t, h).anchor, 259);
  keyboard.blur(); assert.equal(read(1400, 530, { focused: false }).anchor, 259);
  assert.equal(read(1416, 530).anchor, 259);
  keyboard.blur();
  const closed = hold(1500, 748, { focused: false });
  assert.equal(closed.visible, false); assert.equal(closed.anchor, 748 * .43);
});

test('rotation uses the new axes and a directly measured dock does not need confirmation', () => {
  const { hold, read } = fixture();
  hold(100, 480);
  assert.equal(read(450, 240, { docked: true }).anchor, 184);
  assert.equal(read(480, 174, { width: 844, layoutHeight: 390 }).anchor, 118);
});

test('rotating with a CSS dock keeps the editor on the new screen and dismissal learns the actual landscape height', () => {
  const { hold } = fixture();
  hold(100, 406, { layoutHeight: 406 });
  const open = hold(500, 164, { width: 844, layoutHeight: 164 });
  assert.equal(open.placement, 'layout'); assert.equal(open.anchor, 108);
  const closed = hold(900, 333, { width: 844, layoutHeight: 333 });
  assert.equal(closed.placement, 'reading'); assert.equal(closed.anchor, 333 * .43);
});
