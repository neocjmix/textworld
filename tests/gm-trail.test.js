import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrail, createSprite } from '../server/gm-sprite.js';
import { gmConfigSchema } from '../server/gm-config.js';
import { World } from '../server/world.js';

const schema = gmConfigSchema.shape.creatures.valueType.shape.trail;
const noRandom = () => assert.fail('fixed intervals and ordered characters do not need randomness');
function record(trail, moves) {
  return Array.from({ length: moves }, () => {
    const text = trail.onMove();
    if (text !== null) trail.placed();
    return text;
  });
}

test('ordered trails count actual moves independently for each creature and never double their endpoints', () => {
  const config = {characters: ['·', '˚', '星'], selection: 'pingpong', every: 1};
  const a = createTrail(config, noRandom), b = createTrail(config, noRandom);
  assert.deepEqual(record(a, 4), ['·', '˚', '星', '˚']);
  assert.deepEqual(record(b, 2), ['·', '˚']);
  assert.deepEqual(record(a, 3), ['·', '˚', '星']);
  assert.deepEqual(record(createTrail({...config, selection:'sequence'}, noRandom), 4), ['·', '˚', '星', '·']);
  const legacy = {text: '⋆', every: 2};
  assert.deepEqual(record(createTrail(legacy, noRandom), 4), [null, '⋆', null, '⋆']);
  assert.deepEqual(record(createTrail({characters:['⋆'], selection:'pingpong', every:[2,2]}, noRandom), 4),
    record(createTrail(legacy, noRandom), 4));
  assert.equal(createTrail(null, noRandom), null);
});

test('random trails draw an inclusive interval at birth and after placement; blocked attempts keep their choice', () => {
  const draws = [0.99, 0.50, 0.00, 0.99, 0.51, 0.00, 0.00];
  const rng = () => { assert.ok(draws.length); return draws.shift(); };
  const trail = createTrail({characters:['·','⁺','∴','⋆'], selection:'random', every:[1,3]}, rng);
  assert.deepEqual(record(trail, 2), [null, null]);
  assert.equal(trail.onMove(), '∴');
  assert.equal(trail.onMove(), '∴'); // collision or denied write
  trail.placed();
  assert.deepEqual(record(trail, 3), ['⋆', null, '·']);
  assert.equal(draws.length, 0);
});

test('trail schemas accept single world graphemes and bound character lists and intervals', () => {
  const base = {characters:['·','˚','°','⁺','∴','⋆','e\u0301','한','👩🏽‍🚀'], selection:'random', every:[1,100]};
  for (const v of [null, {text:'·',every:3}, base]) assert.deepEqual(schema.parse(v),v);
  for (const ch of ['', '··', '\n', '\r\n', '\t', '\u0000', '\u0085', '\u2028', '\u2029', '\u202e', '\ud800', '\udfff']) {
    for (const variant of [{text:ch, every:1}, {...base, characters:[ch]}]) assert.equal(schema.safeParse(variant).success,false);
  }
  for (const every of [0,101,1.5,[0,2],[3,2],[1,101],[1],[1,2,3]]) assert.equal(schema.safeParse({...base,every}).success,false);
  for (const invalid of [{...base,characters:[]},{...base,characters:Array(33).fill('·')},{...base,text:'·'},{...base,selection:'shuffle'}])
    assert.equal(schema.safeParse(invalid).success,false);
});

test('wide trails overwrite both cells atomically, obey budgets and weather normally across a seam', t => {
  const w = new World({storagePath:':memory:'});
  t.after(()=>w.close());
  let deny = false, published = 0;
  const actor = {peer:{id:'resident'},policy:{charge(){if(deny) throw Object.assign(new Error('busy'),{status:429});}}};
  const sprite = createSprite(w,actor,()=>published++);
  const tail = {x:w.width-1,y:2,text:'👩🏽‍🚀'};
  const position = {x:0,y:2};
  const frame = {rows:['B'],anchor:[0,0]};
  assert.equal(sprite.paint(frame,position,'transparent',tail).trailPlaced,false); // tail would cover body
  w.applyWrite({author:'person',id:'ink',epoch:w.epoch,...position,text:'X'});
  deny=true;
  assert.throws(()=>sprite.paint(null,position,'transparent',tail),/busy/);
  assert.equal(w.getCell(tail.x,2),undefined);
  assert.equal(w.getCell(0,2).text,'X');
  deny=false;
  const before = published;
  assert.equal(sprite.paint(null,position,'transparent',tail).trailPlaced,true);
  assert.equal(published,before+1);
  const head=w.getCell(tail.x,2), continuation=w.getCell(0,2);
  assert.deepEqual([head.width,continuation.width,continuation.leadX,continuation.version],[2,0,head.x,head.version]);
  sprite.paint(null,position);
  assert.equal(w.getCell(head.x,2).text,tail.text);
  w.conditionalDelete({id:'weather',epoch:w.epoch,candidates:[head]});
  assert.deepEqual([w.getCell(head.x,2).text,w.getCell(0,2).text],['','']);
  assert.equal(sprite.paint(null,position,'transparent',{...tail,text:'e\u0301'}).trailPlaced,true);
  assert.equal(w.getCell(head.x,2).text,'é');
});

test('large hollow sprites emit behind the union of anchored poses in every direction, including seams', t => {
  const w = new World({storagePath:':memory:'});
  t.after(()=>w.close());
  const actor={peer:{id:'resident'},policy:{charge(){}}};
  const frame={rows:['+     +','       ','+     +'],anchor:[3,1]};
  const wing={rows:['   界'],anchor:[0,2]};
  const sprite=createSprite(w,actor,()=>{},{frames:[frame],facings:{east:[wing]},spaces:'transparent',trail:{text:'·',every:1}});
  const pos={x:0,y:0};
  const outside = (x,y) => w.getCell(x,y)?.text;
  assert.deepEqual(sprite.trailBehind(pos,1,0,'界'),{x:w.width-5,y:0,text:'界'});
  assert.deepEqual(sprite.trailBehind(pos,-1,0,'.'),{x:5,y:0,text:'.'});
  assert.deepEqual(sprite.trailBehind(pos,0,1,'.'),{x:0,y:w.height-3,text:'.'});
  assert.deepEqual(sprite.trailBehind(pos,1,-1,'.'),{x:w.width-2,y:2,text:'.'});
  assert.deepEqual(sprite.trailBehind(pos,8,1,'.'),{x:w.width-8,y:w.height-1,text:'.'});
  assert.equal(sprite.paint(frame,pos,'transparent',{x:w.width-4,y:0,text:'界'}).trailPlaced,false);
  assert.equal(sprite.paint(frame,pos,'transparent',{...pos,text:'·'}).trailPlaced,false);
  const mark=sprite.trailBehind(pos,1,0,'界');
  assert.ok(sprite.paint(frame,pos,'transparent',mark).trailPlaced);
  // Turn back until just the continuation enters the transparent middle row.
  sprite.paint(frame,{x:w.width-1,y:0},'transparent');
  assert.deepEqual([outside(-5,0),outside(-4,0)],['','']);
  assert.ok(sprite.paint(frame,pos,'transparent',mark).trailPlaced);
  w.applyWrite({author:'person',id:'replace',epoch:w.epoch,x:mark.x,y:0,text:'글'});
  sprite.paint(frame,{x:w.width-1,y:0},'transparent');
  assert.equal(outside(-5,0),'글','the empty interior is not filled or erased as a rectangle');
});
