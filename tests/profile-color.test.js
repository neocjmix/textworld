import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { World } from '../server/world.js';
import { Observer } from '../server/visibility.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';

test('palette changes preserve the color of old writing across restart and allow shared palette choices', () => {
 const dir = mkdtempSync(join(tmpdir(), 'textworld-color-')), path = join(dir, 'world.sqlite');
 let world = new World({ storagePath: path });
 try {
  world.reserveAuthor('one', '#123456'); world.persistAuthor('one');
  const write = (id, x, text) => world.applyWrite({ author:'one', id, epoch:world.epoch, x, y:2, text });
  const first = write('one', 2, 'A');
  world.setAuthorPalette('one', 1);
  const second = write('two', 3, 'B');
  world.db.exec("CREATE TRIGGER reject_palette BEFORE INSERT ON author_color_changes WHEN NEW.palette=7 BEGIN SELECT RAISE(ABORT,'reject palette'); END");
  assert.throws(() => world.setAuthorPalette('one', 7), /reject palette/);
  assert.equal(world.authorColorAt('one',second.seq), PROFILE_COLORS[1].ink);
  world.db.exec('DROP TRIGGER reject_palette');
  world.setAuthorPalette('one', 7);
  const third = write('three', 4, '한');
  world.reserveAuthor('two', '#234567');
  world.setAuthorPalette('two', 2);
  world.applyWrite({ author:'other', id:'other', epoch:world.epoch, x:8, y:2, text:'D' });
  world.setAuthorPalette('two', 7);
  assert.equal(world.db.prepare('SELECT COUNT(*) AS count FROM author_color_changes WHERE author=?').get('two').count, 1, 'selections before writing are coalesced');
  world.persistAuthor('two');
  const fourth = world.applyWrite({ author:'two', id:'same-palette', epoch:world.epoch, x:6, y:2, text:'C' });
  assert.equal(world.authorColorAt('one', first.seq), '#123456');
  assert.equal(world.authorColorAt('one', second.seq), PROFILE_COLORS[1].ink);
  assert.equal(world.authorColorAt('one', third.seq), PROFILE_COLORS[7].ink);
  assert.equal(world.authorColorAt('two', fourth.seq), PROFILE_COLORS[7].ink);
  const peer={id:'observer',name:'observer',x:4,y:2,color:'#202020'};
  let observation = new Observer({world,peer,view:{cols:20,rows:8}}).read([]);
  assert.equal(observation.colors[second.seq], PROFILE_COLORS[1].ink);
  assert.equal(observation.colors[third.seq], PROFILE_COLORS[7].ink);
  world.resize(136,64,[],{seed:42});
  for (const [version, color] of [[first.seq,'#123456'], [second.seq,PROFILE_COLORS[1].ink], [third.seq,PROFILE_COLORS[7].ink]]) {
    const cell = [...world.cells.values()].find(item => item.version === version && item.text);
    assert.ok(cell, 'resize preserves this sparse test glyph');
    assert.equal(world.authorColorAt(cell.author,cell.version),color);
  }
  world.close(); world = new World({ storagePath:path });
  observation = new Observer({world,peer,view:{cols:20,rows:8}}).read([]);
  assert.equal(observation.colors[first.seq], '#123456');
  assert.equal(observation.colors[second.seq], PROFILE_COLORS[1].ink);
  assert.equal(observation.colors[third.seq], PROFILE_COLORS[7].ink);
 } finally { world.close(); rmSync(dir, {recursive:true,force:true}); }
});

test('restart discards orphaned choices without deleting colors still referenced by cells', () => {
 const dir=mkdtempSync(join(tmpdir(),'textworld-orphan-')), path=join(dir,'world.sqlite');
 let world=new World({storagePath:path});
 try {
  world.reserveAuthor('orphan','#123456'); world.setAuthorPalette('orphan',1);
  world.reserveAuthor('survivor','#234567'); world.setAuthorPalette('survivor',7);
  world.applyWrite({author:'survivor',id:'text',epoch:world.epoch,x:3,y:2,text:'X'});
  world.db.prepare('DELETE FROM author_colors WHERE author=?').run('orphan');
  world.db.prepare('DELETE FROM author_colors WHERE author=?').run('survivor');
  world.close(); world=new World({storagePath:path});
  assert.equal(world.colorChanges.has('orphan'),false);
  const cell=[...world.cells.values()].find(item=>item.text==='X');
  assert.equal(world.authorColorAt('survivor',cell.version),PROFILE_COLORS[7].ink);
 } finally {world.close();rmSync(dir,{recursive:true,force:true});}
});
