import test from 'node:test';
import assert from 'node:assert/strict';
import { cellKey, writePlan } from '../shared/world.js';
import { nearbyInk, createOverwriteCue } from '../public/overwrite-cue.js';

const world = { width: 128, height: 64 };
const row = (text, x = 15) => new Map(writePlan(text, x, 8, world).cells.map(c => [cellKey(c.x,c.y),c]));
const at = (cells,x,y=8) => nearbyInk(cells,{x,y},world.width);

test('the overwrite preview is row-local, ignores blanks and stops after six cells', () => {
  const cells = row('  X');
  assert.equal(at(cells, 11), null);
  assert.equal(at(cells, 15, 9), null);
  assert.deepEqual(at(cells, 12), { start: 5, columns: 1, direct: false });
  assert.deepEqual(at(cells, 17), { start: 0, columns: 1, direct: true });
  assert.equal(at(cells, 18), null);
});
test('a cursor on either half of a Korean glyph previews the whole glyph across a seam', () => {
  const cells = row('별A', 127);
  const copy = structuredClone(cells);
  assert.deepEqual(at(cells, 126), { start: 1, columns: 2, direct: false });
  assert.deepEqual(at(cells, 127), { start: 0, columns: 2, direct: true });
  assert.deepEqual(at(cells, 0), { start: -1, columns: 2, direct: true });
  assert.deepEqual(at(cells, 1), { start: 0, columns: 1, direct: true });
  assert.deepEqual(cells,copy);
  cells.delete('127,8'); cells.delete('1,8');
  assert.equal(at(cells, 0), null);
});
test('the cue follows local changes, contains no user text and clears on blur', () => {
  const props=new Map(), label={};
  const host={hidden:true,querySelector:()=>label,style:{setProperty:(k,v)=>props.set(k,v)}};
  const show=createOverwriteCue(host),cells=row('abc');
  show(at(cells,12));assert.equal(host.hidden,false);
  assert.equal(props.get('--ink-offset'),3);assert.doesNotMatch(label.textContent,/abc/);
  show(at(cells,15));assert.match(label.textContent,/덮어써요/);
  assert.equal(props.get('--ink-offset'),0);
  show(null);assert.equal(host.hidden,true);assert.equal(label.textContent,'');
});
