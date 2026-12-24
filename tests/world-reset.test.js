import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { World } from '../server/world.js';
test('startup preserves unmarked databases, writing, history, receipts and GM settings', () => {
 const dir=mkdtempSync(join(tmpdir(),'tw-reset-')), path=join(dir,'world.sqlite');
 let world=new World({storagePath:path});
 try {
  world.reserveAuthor('old',0);world.persistAuthor('old');
  world.applyWrite({author:'old',id:'before',epoch:world.epoch,x:3,y:3,text:'before'});
  world.db.exec("CREATE TABLE gm_config_versions (revision INTEGER PRIMARY KEY, created_at INTEGER, body TEXT); INSERT INTO gm_config_versions VALUES (1,1,'saved');");
  world.close();world=new World({storagePath:path});
  assert.equal(world.seq,1);assert.equal(world.getCell(3,3).text,'b');
  assert.ok(world.db.prepare('SELECT COUNT(*) n FROM history').get().n>0);
  assert.ok(world.db.prepare('SELECT COUNT(*) n FROM operations').get().n>0);
  assert.equal(world.db.prepare('SELECT body FROM gm_config_versions WHERE revision=1').get().body,'saved');
  world.applyWrite({author:'new',id:'after',epoch:world.epoch,x:4,y:4,text:'new'});
  world.close();world=new World({storagePath:path});
  assert.equal(world.getCell(4,4).text,'n');assert.equal(world.seq,2);
 }finally{world.close();rmSync(dir,{recursive:true,force:true});}
});
