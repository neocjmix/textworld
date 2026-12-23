// World laws 3.1 in the live engine: retirements are version-conditional
// deletions, time alone never ages event-weathered text, the wall-clock
// backstop and the legacy fifteen-minute life still apply, automatic
// participants yield to public text, and policy state survives restarts and
// resizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World } from '../server/world.js';
import { expire } from '../server/expiration.js';
import { attachWeathering, weatheringConfig } from '../server/weathering/runtime.js';
import { RegionHub } from '../server/regions.js';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';

const config = (extra = {}) => ({ ...weatheringConfig({}), ...extra });
const settle = () => new Promise(resolve => setImmediate(resolve));
const text = (world, x, y) => world.getCell(x, y)?.text ?? '';
let ids = 0;
const write = (world, author, x, y, value) => world.applyWrite({ author, id: 'w' + ids++, epoch: world.epoch, x, y, text: value });
const line = '가나다라마바사아'; // eight wide glyphs: one 16-column phrase

function fill(world, authors, rows, x0 = 0) {
  for (let i = 0; i < rows; i++) write(world, authors[i % authors.length], x0, i % 16, line);
}

test('later public ink in the same windows retires the oldest text with a conditional delete', async t => {
  const world = new World({ width: 1024, height: 512 }); t.after(() => world.close());
  const published = [];
  const runtime = attachWeathering(world, { config: config(), publishCells: cells => published.push(...cells) });
  write(world, 'first', 0, 0, line);
  // Twelve other sessions fill the square round-robin; the first phrase fades then leaves.
  const authors = Array.from({ length: 12 }, (_, i) => 'p' + i);
  let faded = false;
  for (let i = 0; i < 40 && text(world, 0, 0); i++) {
    write(world, authors[i % 12], 16 * ((i >> 4) % 2), 1 + (i % 15), line);
    await settle();
    if (runtime.stage(world.getCell(0, 0)) > 0) faded = true;
  }
  assert.ok(faded, 'the first phrase shows a fading stage before it goes');
  assert.equal(text(world, 0, 0), '', 'the first phrase was retired');
  assert.ok(published.some(cell => cell.x === 0 && cell.y === 0 && cell.text === '가'), 'stage changes were republished');
  const history = world.db.prepare("SELECT count(*) AS n FROM history WHERE reason='weather'").get().n;
  assert.ok(history > 0, 'retirements are recorded as weathering');
  assert.equal(runtime.policy.ink, [...world.cells.values()].filter(c => c.text.trim() && c.width).reduce((n, c) => n + c.width, 0));
});

test('quiet text keeps its event rank but leaves after half a day, legacy ink after fifteen minutes', async t => {
  let now = 10_000_000;
  const world = new World({ width: 1024, height: 512, now: () => now }); t.after(() => world.close());
  write(world, 'before', 100, 100, '옛글'); // written before the switch: keeps fifteen minutes
  attachWeathering(world, { config: config() });
  write(world, 'quiet', 0, 0, '조용한곳');
  now += EXPIRY_AGE_MS + 6000;
  expire(world);
  assert.equal(text(world, 100, 100), '', 'legacy text still leaves after fifteen minutes');
  assert.equal(text(world, 0, 0), '조', 'event-weathered text stays without later ink');
  now += 11 * 3600_000;
  expire(world);
  assert.equal(text(world, 0, 0), '조');
  now += 3600_000 + 6000;
  while (expire(world)) { /* drain */ }
  assert.equal(text(world, 0, 0), '', 'the wall-clock backstop ends it');
});

test('the half-day limit applies on restart without erasing newer ink, including wrapped wide characters', t => {
  const dir = mkdtempSync(join(tmpdir(), 'half-day-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hour = 3600_000, start = 100_000_000;
  let now = start;
  const open = () => new World({ width: 1024, height: 512, now: () => now, storagePath: join(dir, 'map.sqlite') });
  let w = open();
  const old = attachWeathering(w, { config: weatheringConfig({ TEXTWORLD_WEATHERING_MAX_AGE_HOURS: '24' }) });
  write(w, 'old', 1023, 3, '별달');
  assert.ok(old.spread({actor:'a',x:0,y:3,epoch:w.epoch}).hearted);
  now += 4999; // shares the first stamp
  write(w, 'old', 54, 20, '해');
  now = start + 11 * hour;
  write(w, 'new', 1, 3, '밤');
  now = start + 12 * hour + 4999;
  assert.equal(expire(w), 0);
  w.close();

  w = open();
  t.after(() => w.close());
  const current = attachWeathering(w, { config: config() });
  assert.equal(current.config.backstopMs, 12 * hour);
  assert.equal(expire(w), 0, 'observe the whole five-second timestamp guard');
  now++;
  assert.equal(expire(w), 4);
  for (const [x,y] of [[1023,3],[0,3],[54,20],[55,20]]) {
    assert.equal(text(w,x,y), '');
    assert.notEqual(w.getCell(x,y)?.width, 0, 'no orphaned tail');
  }
  assert.equal(text(w,1,3), '밤');
  assert.equal(w.getCell(2,3).width, 0);
  assert.equal(expire(w), 0);
  now += 11 * hour;
  assert.equal(expire(w), 2);
  assert.equal(current.policy.ink, 0);
});

test('an automatic participant yields to public text and keeps the clock lifetime', async t => {
  let now = 10_000_000;
  const world = new World({ width: 1024, height: 512, now: () => now }); t.after(() => world.close());
  const runtime = attachWeathering(world, { config: config() });
  runtime.automaticAuthors.add('gm');
  write(world, 'person', 10, 10, '사람');
  assert.throws(() => write(world, 'gm', 10, 10, ' '), { code: 'AUTOMATIC_YIELD' });
  assert.throws(() => world.erase({ author: 'gm', id: 'e', epoch: world.epoch, x: 11, y: 10 }), { code: 'AUTOMATIC_YIELD' });
  assert.equal(text(world, 10, 10), '사');
  write(world, 'gm', 40, 10, '꽃');
  assert.equal(runtime.stage(world.getCell(40, 10)), null, 'automatic glyphs fade by the clock');
  // A person may write over automatic text.
  write(world, 'person', 40, 10, '나');
  write(world, 'gm', 60, 10, '별');
  now += EXPIRY_AGE_MS + 6000;
  expire(world);
  assert.equal(text(world, 60, 10), '', 'automatic glyphs keep the fifteen-minute life');
  assert.equal(text(world, 10, 10), '사');
  assert.equal(runtime.policy.automatic, 0);
});

test('a heart spreads around the cursor, counts once per glyph and lowers the visible stage', async t => {
  const world = new World({ width: 1024, height: 512 }); t.after(() => world.close());
  const runtime = attachWeathering(world, { config: config() });
  write(world, 'a', 0, 0, '집');           // inside: three columns right of the cursor below
  write(world, 'a', 1020, 1, '물');        // inside across the torus seam (dx = -7 + 4 = -3)
  write(world, 'a', 1021, 10, '멀');       // outside the reach (seven rows below)
  const authors = Array.from({ length: 12 }, (_, i) => 'p' + i);
  let i = 0;
  while (runtime.stage(world.getCell(0, 0)) < 2) { write(world, authors[i % 12], 32 + 16 * ((i >> 4) % 2), 1 + (i % 15), line); i++; await settle(); }
  const before = runtime.stage(world.getCell(0, 0));
  const spread = runtime.spread({ actor: 'b', x: 1021, y: 0, epoch: world.epoch }); // ellipse 6x3 around (1021,0)
  assert.equal(spread.glyphs, 2, 'two glyphs within reach, the far one untouched');
  assert.equal(spread.hearted, 4, 'both get their first heart (2 columns each)');
  assert.equal(runtime.stage(world.getCell(0, 0)), Math.max(0, before - 2));
  assert.equal(runtime.policy.at(1021, 10).h, 0);
  assert.deepEqual(runtime.spread({ actor: 'c', x: 1021, y: 0, epoch: world.epoch }), { hearted: 0, glyphs: 2 }, 'a second heart adds nothing');
  assert.deepEqual(runtime.spread({ actor: 'c', x: 500, y: 300, epoch: world.epoch }), { hearted: 0, glyphs: 0 }, 'empty space: gesture only');
});

test('policy state survives a restart and a resize', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'weathering-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const storagePath = join(dir, 'world.sqlite');
  let world = new World({ width: 1024, height: 512, storagePath });
  let runtime = attachWeathering(world, { config: config() });
  const authors = Array.from({ length: 8 }, (_, i) => 'p' + i);
  fill(world, authors, 20);
  await settle();
  const state = () => [...runtime.policy.glyphs].map(g => [g.x, g.y, g.version, g.source, g.r, g.h, g.d]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const live = state();
  assert.ok(live.some(([, , , , r]) => r > 0), 'some glyphs have aged');
  world.close();
  world = new World({ width: 1024, height: 512, storagePath });
  runtime = attachWeathering(world, { config: config() });
  assert.deepEqual(state(), live, 'restart restores rank, hearts and sources');
  // Continue identically to a world that never restarted.
  const control = new World({ width: 1024, height: 512 });
  const controlRuntime = attachWeathering(control, { config: config() });
  ids = 0; fill(control, authors, 20); await settle();
  write(world, 'z', 0, 3, line); write(control, 'z', 0, 3, line); await settle();
  const controlState = [...controlRuntime.policy.glyphs].map(g => [g.x, g.y, g.version, g.source, g.r, g.h, g.d]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  assert.deepEqual(state(), controlState);
  control.close();
  // Resize: kept glyphs carry their state to the new address.
  const resized = world.resize(1100, 560, [], { seed: 7 });
  assert.equal(resized.changed, true);
  for (const glyph of runtime.policy.glyphs) {
    const cell = world.getCell(glyph.x, glyph.y);
    assert.equal(cell.version, glyph.version);
    assert.equal(cell.text, glyph.text);
  }
  assert.ok([...runtime.policy.glyphs].some(g => g.r > 0), 'ranks survive the resize');
  world.close();
  world = new World({ storagePath });
  runtime = attachWeathering(world, { config: config() });
  assert.ok([...runtime.policy.glyphs].some(g => g.r > 0 && g.source === 'public'), 'remapped state was persisted');
  world.close();
});

test('region frames carry the display stage for event-weathered glyphs only', async t => {
  const world = new World({ width: 1024, height: 512 }); t.after(() => world.close());
  attachWeathering(world, { config: config() });
  write(world, 'before-switch-not-applicable', 2, 2, 'A');
  const hub = new RegionHub({ world, rectangleOf: () => ({ x: 0, y: 0, cols: 32, rows: 16 }), write: () => {}, timers: false });
  const row = hub.cellRow(world.getCell(2, 2), world.now());
  assert.equal(row[8], 0);
  const { encodeFrame, decodeFrame } = await import('../shared/regions.js');
  const frame = ['r', world.epoch, 0, 1, 0, 1, world.now(), [row, [5, 5, '', 1, null, 9, null, 3, null]], [], [], []];
  const decoded = decodeFrame(encodeFrame(frame, world.width), world.width);
  assert.equal(decoded[7][0][8], 0);
  assert.equal(decoded[7][1][8], null);
});

test('attached initials stay attributed until the answer leaves, without blocking a later batch',async t=>{
  let now=10000000;
  const world=new World({width:1024,height:512,now:()=>now});
  t.after(()=>world.close());
  const runtime=attachWeathering(world,{config:config()});
  runtime.automaticAuthors.add('gm');
  const ink=(author,x,y,text)=>world.applyWrite({author,x,y,text,epoch:world.epoch,
    id:author+(author==='gm'?':invitation:verse:10:':':input:')+world.seq});
  const word='봇·처마 밑\n소\n나\n기';
  const first=ink('gm',1023,511,word).seq;
  ink('gm',40,20,word);
  ink('gm',70,20,word);
  ink('gm',100,20,word);
  write(world,'gm',190,20,'꽃');
  now+=60000;
  ink('a',1,0,'리가 들려');
  ink('b',72,22,'도 들었어');
  ink('c',102,23,'다리던 비야');
  const count=runtime.policy.ink;
  await settle();
  now+=EXPIRY_AGE_MS+6000;
  // The very first word is longer than the batch limit.
  assert.ok(expire(world,()=>{},2)>0);
  while (expire(world,()=>{},2)) {}
  assert.equal(world.getCell(1023,0).version,first);
  assert.equal(text(world,1023,511),'봇');
  assert.equal(world.getCell(0,0).leadX,1023);
  assert.equal(text(world,1,0),'리');
  assert.equal(runtime.stage(world.getCell(1023,0)),null);
  assert.equal(runtime.policy.ink,count);
  assert.equal(text(world,40,20),'');
  assert.equal(text(world,190,20),'');
  assert.equal(text(world,70,22),'나');
  assert.equal(text(world,100,23),'기');
  ink('b',72,22,' '.repeat(10));
  ink('d',100,20,'별');
  await settle();
  while (expire(world)) {}
  assert.equal(text(world,70,22),'');
  assert.equal(text(world,100,20),'별');
  assert.equal(text(world,100,23),'');
  assert.equal(text(world,1023,0),'소');
  now+=12*3600000;
  while (expire(world)) {}
  assert.equal(text(world,1023,0),'');
  assert.equal(text(world,1,0),'');
  assert.equal(runtime.policy.automatic,0);
});

test('only a still legible invitation between two distinct hands can outlast the resident',async t=>{
  let now=10000000;
  const w=new World({width:1024,height:512,now:()=>now});
  t.after(()=>w.close());
  const runtime=attachWeathering(w,{config:config()});
  runtime.automaticAuthors.add('gm');
  const bot='봇·그늘에 남은 건…';
  const {writePlan}=await import('../shared/world.js');
  const span=writePlan(bot,0,0,w).cursor.x;
  const add=(author,x,y,text,source='input')=>w.applyWrite({author,x,y,text,epoch:w.epoch,id:author+':'+source+':'+w.seq});
  const ask=(x,y)=>{
    add('a',x,y,'나무');
    return add('gm',x,y+1,bot,'invitation:reply:4:'+span).seq;
  };
  const original=ask(1023,511);
  for(let x=50;x<=350;x+=50)ask(x,41);
  add('gm',400,42,bot,'invitation');
  now+=90000;
  const reply=add('b',1023,1,'반쯤 읽은 책').seq;
  add('a',100,43,'혼자');
  add('b',151,43,'옆집');
  add('b',200,43,'나무 집');
  add('b',250,43,'산책');add('c',252,41,'비');
  add('b',300,43,'열매');add('c',302,42,'색');
  add('b',350,43,'새벽');
  add('b',400,43,'다른 답');
  await settle();
  now+=EXPIRY_AGE_MS+6000;
  while(expire(w,()=>{},2)) {}
  assert.equal(w.getCell(1023,0).version,original);
  assert.equal(w.getCell(1023,1).version,reply);
  for(let x=50;x<=300;x+=50)assert.equal(text(w,x,42),'');
  assert.equal(text(w,302,42),'색');
  assert.equal(text(w,400,42),'');
  assert.equal(text(w,350,42),'봇');
  add('c',350,43,'밤하늘');
  add('b',1023,1,' '.repeat(12));
  await settle();
  while(expire(w)) {}
  assert.equal(text(w,350,42),'');
  assert.equal(text(w,350,43),'밤');
  assert.equal(text(w,1023,0),'');
  assert.equal(text(w,1023,511),'나');
  const next=ask(700,51);
  add('b',700,53,'산책');
  await settle();
  now+=EXPIRY_AGE_MS+6000;
  while(expire(w)) {}
  assert.equal(w.getCell(700,52).version,next);
  now+=12*3600000;
  while(expire(w)) {}
  assert.equal(text(w,700,52),'');
  assert.equal(text(w,700,53),'');
  assert.equal(runtime.policy.automatic,0);
});

test('a live expiry sweep yields on retained rows, resumes inside a batch and restarts across regional resize',async t=>{
  const {reshapeRegion}=await import('../server/regional-resize.js');
  const {RegionalDensity,district}=await import('../server/regional-density.js');
  let now=1e8;
  const w=new World({width:4096,height:2048,now:()=>now});
  t.after(()=>w.close());
  const runtime=attachWeathering(w,{config:config()});
  runtime.automaticAuthors.add('gm');
  for(let i=0;i<25;i++) {
    const x=30*i+3100,y=399;
    w.applyWrite({x,y,text:'봇·처마 밑\n소\n나\n기',author:'gm',epoch:1,id:'gm:invitation:verse:10:'+i});
    w.applyWrite({x:x+2,y:y+1,text:'리가들려',author:'reader',epoch:1,id:'reader:input:'+i});
  }
  for(let y=81;y<=86;y++)write(w,'gm',90,y,'끝'.repeat(30));
  await settle();
  now+=EXPIRY_AGE_MS+10000;
  // Within the first slice there is nothing eligible to delete,
  // while later versions still need attention.
  let scan={};
  const step=()=>expire(w,()=>{},5,null,scan);
  const first=step();
  assert.equal(first,0);
  assert.ok(scan.from!=null,'the pass must continue past retained lines');
  write(w,'editor',90,85,'새 글');
  const resize=await reshapeRegion(w,()=>[],new RegionalDensity(w),{key:district({x:3492,y:402}),delta:8});
  assert.equal(resize.changed,true);
  let turns=0,deleted=first;
  do {
    deleted+=step();
    assert.equal(scan.epoch,w.epoch);
    assert.ok(++turns<130);
  }while(scan.from!=null);
  assert.ok(deleted>300);
  const current=letter=>[...w.cells.values()].filter(c=>c.text===letter);
  assert.equal(current('끝').length,0);
  assert.equal(current('새').length,1);
  assert.equal(current('글').length,1);
  assert.equal(current('봇').length,25);
  assert.equal(expire(w),0);
  now+=12*3600000;
  scan={};turns=0;
  do {step();assert.ok(++turns<230);}while(scan.from!=null);
  assert.equal(current('봇').length,0);
  assert.equal(expire(w),0);
});
