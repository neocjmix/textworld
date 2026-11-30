import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.js';
import { createSprite, frameAt } from '../server/gm-sprite.js';
import { defaultGMConfig, validateGMConfig, createGMConfigStore } from '../server/gm-config.js';
import { ParticipantPolicy } from '../server/participant-policy.js';

const frame = (rows, x = 0, y = 0) => ({ rows, anchor: [x, y] });
function instance(world, id) {
  const peer = { id, x: 0, y: 0 };
  const actor = { peer, policy: new ParticipantPolicy({ world, peer, admitAction() {} }) };
  return createSprite(world, actor, () => {});
}

test('body stamps overwrite later writers on painted addresses and leave transparent gaps alone', (t) => {
  const w = new World({ storagePath: ':memory:' });
  t.after(() => w.close());
  const a = instance(w, 'a'),
    b = instance(w, 'b'),
    anchor = { x: 0, y: 0 };
  w.applyWrite({ author: 'reader', id: 'seed', epoch: w.epoch, x: 0, y: 0, text: 'R' });
  a.paint(frame(['A B', '界'], 1, 0), anchor, 'transparent');
  assert.equal(w.getCell(w.width - 1, 0).text, 'A');
  assert.equal(w.getCell(0, 0).text, 'R');
  assert.equal(w.getCell(0, 1).width, 0);
  b.paint(frame(['CDE']), anchor, 'ink');
  assert.equal(w.getCell(2, 0).text, 'E');
  assert.equal(w.getCell(1, 0).text, 'D');
  w.applyWrite({ author: 'reader', id: 'overwrite', epoch: w.epoch, x: 0, y: 1, text: 'X' });
  a.paint(frame(['🌱'], 0, 1), anchor, 'transparent');
  assert.equal(w.getCell(0, 1).text, '');
  assert.equal(w.getCell(0, w.height - 1).text, '🌱');
  a.paint(null, anchor);
  b.paint(null, anchor);
  assert.equal(w.getCell(0, 1).text, '');
  assert.equal(w.getCell(0, 0).text, '');
  assert.equal(w.getCell(0, w.height - 1).text, '');
  a.paint(frame([' A']), { x: 4, y: 0 }, 'ink');
  assert.equal(w.getCell(4, 0).text, ' ');
  a.paint(null, anchor);
});

test('remeshing a visible sprite transports its surviving erase addresses', (t) => {
  const w = new World({ storagePath: ':memory:' });
  t.after(() => w.close());
  const a = instance(w, 'a'),
    p = { x: w.width - 2, y: 3 };
  a.paint(frame(['글나', '(*)']), p, 'transparent');
  const r = w.resize(w.width + 8, w.height, [p], { seed: 42 });
  a.remap(r);
  w.applyWrite({ author: 'reader', id: 'after', epoch: w.epoch, x: p.x, y: p.y, text: '내' });
  a.paint(null, p);
  assert.ok(![...w.cells.values()].some((c) => c.author === 'a' && (c.text || c.width === 0)));
  assert.equal(w.getCell(p.x, p.y).text, '');
});

test('frame repetition and direction use the animation clock alone', () => {
  const d = { frames: ['a', 'b', 'c'], frameMs: 250, repeat: 'pingpong', facings: { west: ['x'] } };
  assert.deepEqual(
    [0, 250, 500, 750, 1000].map((t) => frameAt(d, t, 'east')),
    ['a', 'b', 'c', 'b', 'a']
  );
  assert.equal(frameAt(d, 500, 'west'), 'x');
  assert.equal(frameAt({ ...d, repeat: 'loop' }, 750, 'east'), 'a');
  assert.equal(frameAt({ ...d, repeat: 'hold' }, 10000, 'east'), 'c');
});

test('previous configuration and rollback preserve authored timing and support independent new designs', (t) => {
  const w = new World({ storagePath: ':memory:' });
  t.after(() => w.close());
  const legacy = structuredClone(defaultGMConfig);
  delete legacy.creatures;
  delete legacy.actions.walker;
  legacy.events = legacy.events.filter((e) => e.action !== 'walker');
  delete legacy.actions.creature.sequence[0].design;
  legacy.version = 1;
  legacy.rhythm.specialCooldownMs = 30000;
  legacy.animation = { frames: ['<.>', '< >', '\u0085'], trail: '.', advance: 3, frameMs: 2000 };
  createGMConfigStore(w.db);
  w.db.prepare('INSERT INTO gm_config_versions(created_at,body) VALUES (?,?)').run(0, JSON.stringify(legacy));
  const store = createGMConfigStore(w.db);
  assert.equal(createGMConfigStore(w.db).current().revision, 3);
  assert.equal(
    JSON.parse(w.db.prepare('SELECT body FROM gm_config_versions WHERE revision=2').get().body).version,
    1
  );
  const old = store.current(),
    design = old.config.creatures.legacy;
  assert.equal(design.frameMs, 2000);
  assert.ok(design.lifeMs > design.frames.length * design.frameMs);
  assert.deepEqual(design.frames[1].rows, ['< >']);
  assert.deepEqual(design.frames[2].rows, ['\u0085']);
  const edited = structuredClone(old.config);
  delete edited.creatures.legacy;
  assert.throws(() => validateGMConfig(edited), /도안/);
  edited.actions.creature.sequence[0].design = 'walker';
  const fresh = store.save(edited, old.revision);
  assert.deepEqual(store.rollback(2, fresh.revision).config, old.config);
  const withOldControl = structuredClone(legacy);
  withOldControl.animation.trail = '\u0085';
  assert.throws(() => validateGMConfig(withOldControl));
  const body = JSON.stringify(withOldControl);
  w.db.prepare('INSERT INTO gm_config_versions(created_at,body) VALUES (?,?)').run(0, body);
  assert.equal(createGMConfigStore(w.db).current().config.creatures.legacy.trail, null);
  assert.ok(w.db.prepare('SELECT revision FROM gm_config_versions WHERE body=?').get(body));
});

test('repainting and vacating either half of newer ink clear complete glyphs in the same commit', t => {
  const w = new World({storagePath:':memory:'});
  t.after(()=>w.close());
  const sprite = instance(w,'gm');
  const pos = {x:0,y:2};
  const write = (id,x,text) => w.applyWrite({author:'person',id,epoch:w.epoch,x,y:2,text});
  const at = x => w.getCell(x,2);
  write('before',w.width-1,'글');
  sprite.paint(frame(['o']),pos,'transparent');
  assert.deepEqual([at(-1).text,at(0).text,at(-1).version], ['', 'o',at(0).version]);
  write('during',0,'界');
  sprite.paint(frame(['o']),pos,'transparent');
  assert.deepEqual([at(0).text,at(1).text],['o','']);
  write('later',w.width-1,'별');
  sprite.paint(null,pos);
  assert.deepEqual([at(-1).text,at(0).text,at(-1).version],['','',at(0).version]);
});
