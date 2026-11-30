import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World } from '../server/world.js';
import { createGMConfigStore, defaultGMConfig, validateGMConfig } from '../server/gm-config.js';
import { createGMBot } from '../server/gm-bot.js';

test('restarting the resident preserves the operator mode independently of design revisions', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'gm-mode-'));
  t.after(() => rmSync(directory, {recursive:true,force:true}));
  const path = join(directory, 'world.sqlite');
  for (const [expected, next] of [[null,'manual'],['manual','auto'],['auto',null]]) {
    const world = new World({storagePath:path});
    const gm = createGMBot({world});
    try {
      if (expected) assert.equal(gm.state().mode, expected);
      if (next) await gm.command({command:next});
      assert.equal(gm.inspect().revision, 1);
    } finally { await gm.close(); world.close(); }
  }
});

test('configuration validates references, bounded actions, and preserves versions across restart', () => {
  const directory = mkdtempSync(join(tmpdir(), 'textworld-gm-'));
  const path = join(directory, 'world.sqlite');
  try {
    let world = new World({ storagePath: path });
    let store = createGMConfigStore(world.db);
    const initial = store.current();
    const modified = structuredClone(initial.config);
    modified.identity.name = '0002';
    modified.phrases.mutter.push('어라');
    const saved = store.save(modified, initial.revision);
    assert.throws(() => store.save(modified, initial.revision), /다른 곳/);
    const bad = structuredClone(modified);
    bad.states[0].actions = ['unknown'];
    assert.throws(() => validateGMConfig(bad), /정의되지 않은 행동/);
    bad.states[0].actions = ['mutter'];
    assert.throws(() => validateGMConfig(bad), /생활 상태/);
    assert.equal(store.current().revision, saved.revision);
    world.close();
    world = new World({ storagePath: path });
    store = createGMConfigStore(world.db);
    assert.equal(store.current().config.identity.name, '0002');
    const restored = store.rollback(initial.revision, saved.revision);
    assert.equal(restored.config.identity.name, 'bot-0001');
    assert.equal(store.versions().length, 3);
    world.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('configuration restricts privileged effects, input sizes, and executable commands', () => {
  const invalid = structuredClone(defaultGMConfig);
  invalid.actions.step.sequence = [{ type: 'special', name: 'arbitrary' }];
  assert.throws(() => validateGMConfig(invalid));
  invalid.actions.step.sequence = [{ type: 'type', text: 'X'.repeat(200) }];
  assert.throws(() => validateGMConfig(invalid));
  invalid.actions.step.sequence = Array(17).fill({ type: 'jump' });
  assert.throws(() => validateGMConfig(invalid));
});
