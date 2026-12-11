import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { World } from '../server/world.js';

const temporary = () => join(mkdtempSync(join(tmpdir(), 'textworld-memory-')), 'world.sqlite');
const storedText = path => {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return db.prepare("SELECT x,y,text FROM cells WHERE text!='' ORDER BY y,x").all().map(row => ({ ...row })); }
  finally { db.close(); }
};

test('accepted writing is visible at once and reaches storage on the next flush', t => {
  const path = temporary(), world = new World({ storagePath: path, flushMs: 60_000 });
  t.after(() => world.close());
  const result = world.applyWrite({ author: 'a', id: 'w1', epoch: 1, x: 3, y: 2, text: '한A' });
  assert.equal(world.getCell(3, 2).text, '한');
  assert.equal(world.seq, result.seq);
  assert.deepEqual(storedText(path), [], 'not yet durable: the journal has not been flushed');
  assert.ok(world.flush() > 0);
  assert.deepEqual(storedText(path), [{ x: 3, y: 2, text: '한' }, { x: 5, y: 2, text: 'A' }]);
});

test('a retried operation is recognised before and after its journal is flushed', t => {
  const world = new World({ flushMs: 60_000 });
  t.after(() => world.close());
  const first = world.applyWrite({ author: 'a', id: 'same', epoch: 1, x: 1, y: 1, text: 'B' });
  const pending = world.applyWrite({ author: 'a', id: 'same', epoch: 1, x: 9, y: 9, text: 'C' });
  assert.equal(pending.duplicate, true); assert.equal(pending.seq, first.seq);
  assert.equal(world.getCell(9, 9), undefined);
  world.flush();
  const stored = world.applyWrite({ author: 'a', id: 'same', epoch: 1, x: 9, y: 9, text: 'C' });
  assert.equal(stored.duplicate, true); assert.equal(stored.seq, first.seq);
});

test('a graceful close persists everything; a crash loses at most the unflushed interval', () => {
  const path = temporary();
  let world = new World({ storagePath: path, flushMs: 60_000 });
  world.applyWrite({ author: 'a', id: 'kept', epoch: 1, x: 1, y: 1, text: 'K' });
  world.close();
  world = new World({ storagePath: path, flushMs: 60_000 });
  assert.equal(world.getCell(1, 1).text, 'K', 'restart after SIGTERM-style close keeps text');
  world.applyWrite({ author: 'a', id: 'lost', epoch: 1, x: 2, y: 1, text: 'L' });
  // Simulated crash: the process ends without flushing its journal.
  clearTimeout(world.flushTimer); world.store.close();
  world = new World({ storagePath: path, flushMs: 60_000 });
  try {
    assert.equal(world.getCell(1, 1).text, 'K');
    assert.equal(world.getCell(2, 1), undefined);
    assert.equal(world.seq, 1, 'the sequence resumes after the last durable change');
  } finally { world.close(); }
});

test('any direct read of the store first drains the journal', t => {
  const world = new World({ flushMs: 60_000 });
  t.after(() => world.close());
  world.applyWrite({ author: 'a', id: 'd', epoch: 1, x: 4, y: 4, text: 'D' });
  assert.equal(world.db.prepare("SELECT text FROM cells WHERE x=4 AND y=4").get().text, 'D');
  assert.equal(world.journal.length, 0);
});
