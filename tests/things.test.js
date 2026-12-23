import test from 'node:test';
import assert from 'node:assert/strict';
import { writePlan, cellKey } from '../shared/world.js';
import { buildScene, findWords, keywordOf } from '../public/things-scene.js';

const world = { width: 200, height: 100 };
function field(lines) {
  const cells = new Map();
  for (const [text, x, y] of lines) for (const cell of writePlan(text, x, y, world).cells) cells.set(cellKey(cell.x, cell.y), cell);
  return cells;
}
const kinds = items => items.map(i => i.kind).sort();

test('words are runs between blanks, wide glyphs counted once', () => {
  const words = findWords(field([['나무 집에 가자', 10, 5]]), world);
  assert.deepEqual(words.map(w => w.text).sort(), ['가자', '나무', '집에']);
});

test('a keyword may carry one particle but not become another word', () => {
  assert.equal(keywordOf('물을'), '물');
  assert.equal(keywordOf('집에'), '집');
  assert.equal(keywordOf('나무'), '나무');
  assert.equal(keywordOf('물건'), null);
  assert.equal(keywordOf('집중'), null);
  assert.equal(keywordOf('꽃집'), null);
  // Later one-syllable words take only noun particles, so verbs and adverbs stay text.
  for (const w of ['새로', '돌아', '산다', '차다', '풀어']) assert.equal(keywordOf(w), null, w);
  assert.equal(keywordOf('배를'), '배');
  assert.equal(keywordOf('소나무'), '소나무');
  assert.equal(keywordOf('꽃밭에'), '꽃밭');
});

test('every word the map knows draws something it can render', async () => {
  const { placements } = await import('../public/things-layer.js');
  const { KINDS, PIECES } = await import('../public/things-3d.js');
  const { KINDS_2D } = await import('../public/things-render-2d.js').catch(() => ({ KINDS_2D: null }));
  const words = ['숲', '소나무', '산', '바위', '돌', '풀', '밭', '사람', '의자', '구름', '새', '우물', '분수', '울타리', '가로등', '표지판', '빌딩', '가게', '시청', '꽃밭', '호수', '배', '차', '다리'];
  const items = buildScene(field(words.map((w, i) => [w, 4 + (i % 6) * 30, 4 + Math.floor(i / 6) * 6])), world);
  const ids = new Set(items.flatMap(it => placements(it)).map(p => p.id));
  for (const id of ['pine', 'mountain', 'rock', 'grass', 'field', 'person', 'bench', 'cloud', 'bird', 'well', 'fence', 'lamp', 'signpost', 'building', 'flower', 'tiles', 'boat', 'car', 'bridge'])
    assert.ok(ids.has(id), id);
  for (const id of ids) {
    assert.ok(PIECES[id] || KINDS[id], '3d ' + id);
    if (KINDS_2D) assert.ok(KINDS_2D.includes(id), '2d ' + id);
  }
});

test('a car keeps to a road and a boat to water, beside the words', () => {
  const lines = [['길', 20, 4], ['길', 20, 5], ['길', 20, 6], ['차', 25, 5], ['물', 60, 8], ['물', 65, 8], ['물', 70, 8], ['배', 63, 6], ['배', 120, 20]];
  const items = buildScene(field(lines), world);
  const car = items.find(i => i.kind === 'car'), boats = items.filter(i => i.kind === 'boat');
  // On the isometric lattice the road runs along a ground axis, so the car does too.
  const axis = Math.atan2(13, 27), a = ((car.ang % Math.PI) + Math.PI) % Math.PI;
  assert.ok(Math.abs(car.x - 21 * 9) < 30, `car beside the road, x ${car.x}`);
  assert.ok(Math.min(Math.abs(a - axis), Math.abs(a - (Math.PI - axis))) < .02, `car along an axis, ${car.ang}`);
  const moored = boats.find(b => !b.alone), lone = boats.find(b => b.alone);
  assert.ok(moored && Math.abs(moored.y - (8 * 26 + 13)) < 14);
  assert.ok(lone);
});

test('building words raise that building, even alone', async () => {
  const { placements } = await import('../public/things-layer.js');
  const items = buildScene(field([['빌딩', 10, 5], ['가게', 80, 5]]), world);
  const types = items.filter(i => i.kind === 'village').flatMap(placements).filter(p => p.id === 'building').map(p => p.opts.type).sort();
  assert.deepEqual(types, ['shops', 'tower']);
});

test('a lone house with flowers gets a garden fence', () => {
  const items = buildScene(field([['집', 10, 5], ['꽃', 16, 6]]), world);
  assert.equal(items.filter(i => i.kind === 'fence').length, 1);
});

test('lone words become single things', () => {
  assert.deepEqual(kinds(buildScene(field([['나무', 10, 5], ['집', 40, 5], ['꽃', 70, 5], ['물', 100, 5], ['길', 130, 5]]), world)),
    ['flower', 'house', 'pond', 'stones', 'tree']);
});

test('water words on neighbouring rows join into a stream instead of ponds', () => {
  const lines = [['물', 10, 5], ['물', 14, 6], ['물', 18, 6]];
  const items = buildScene(field(lines), world);
  assert.equal(items.filter(i => i.kind === 'pond').length, 0);
  const [net] = items.filter(i => i.kind === 'streamnet');
  assert.ok(net.cells.length >= 3);
  assert.equal(buildScene(field(lines), world, undefined, { grid: 'none' }).find(i => i.kind === 'streamnet').segs.length, 2);
});

test('a road across a stream gets one bridge', () => {
  const lines = [];
  for (let y = 2; y < 10; y++) lines.push(['길', 20, y]);
  for (const x of [5, 11, 17, 23, 29]) lines.push(['물', x, 6]);
  const items = buildScene(field(lines), world);
  assert.equal(items.filter(i => i.kind === 'bridge').length, 1);
});

test('crowded trees are cut as one forest sheet', () => {
  const items = buildScene(field([['나무', 10, 5], ['나무', 15, 5], ['나무', 12, 6], ['나무', 17, 7], ['나무', 120, 30]]), world);
  const forests = items.filter(i => i.kind === 'forest');
  assert.equal(forests.length, 1);
  assert.ok(forests[0].members.length >= 4);
  assert.equal(items.filter(i => i.kind === 'tree').length, 1);
});

test('streams join across the torus seam', () => {
  const items = buildScene(field([['물', 198, 5], ['물', 3, 5]]), world);
  assert.equal(items.filter(i => i.kind === 'pond').length, 0);
  const [[x0, , x1]] = items.find(i => i.kind === 'streamnet').segs;
  assert.ok(Math.abs(x1 - x0) < 60, `short edge across the seam, got ${x1 - x0}`);
});

test('things fade with their word', () => {
  const cells = field([['집', 10, 5]]);
  const [house] = buildScene(cells, world, () => .4);
  assert.equal(house.alpha, .4);
});

test('gathered houses become a city block, more houses more buildings', async () => {
  const items = buildScene(field([['집', 10, 5], ['집', 16, 5], ['집', 13, 6], ['집', 120, 30]]), world);
  const villages = items.filter(i => i.kind === 'village');
  assert.equal(villages.length, 1);
  assert.equal(villages[0].count, 3);
  assert.equal(items.filter(i => i.kind === 'house').length, 1);
  const { placements } = await import('../public/things-layer.js');
  const small = placements(villages[0]);
  assert.ok(small.some(p => p.id === 'tiles' && p.opts.kind === 'block'));
  const lots = small.filter(p => p.id === 'building').length;
  assert.ok(lots >= 1);
  const many = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) many.push(['집', 40 + c * 6, 10 + r]);
  const [big] = buildScene(field(many), world).filter(i => i.kind === 'village');
  assert.equal(big.count, 20);
  const bigPlaced = placements(big);
  assert.ok(bigPlaced.filter(p => p.id === 'building').length > lots + 6);
  const xs = bigPlaced.filter(p => p.id === 'building').map(p => p.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 150, 'the block spreads under the words');
});

test('a block keeps to its words: buildings on the words, pavement under the text', async () => {
  const { placements } = await import('../public/things-layer.js');
  const { project } = await import('../public/things-style.js');
  const words = [['집', 10, 5], ['아파트', 14, 5], ['집', 12, 6], ['빌딩', 18, 6]];
  const [v] = buildScene(field(words), world).filter(i => i.kind === 'village');
  assert.equal(v.count, 4);
  const rects = words.map(([w, c, r]) => { const span = [...w].length * 2; return [c * 9, r * 26, (c + span) * 9, r * 26 + 26]; });
  const inside = (x, y, m) => rects.some(([x0, y0, x1, y1]) => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m);
  // Every word raises one building, standing on the word itself.
  const buildings = placements(v).filter(p => p.id === 'building');
  assert.equal(buildings.length, 4);
  for (const b of buildings) assert.ok(inside(b.x, b.y, 3), `building at ${b.x},${b.y} sits on a word`);
  // The longer word raises the wider building.
  assert.ok(Math.max(...buildings.map(b => b.opts.wide)) > Math.min(...buildings.map(b => b.opts.wide)));
  // Pavement: the cells under the words and the few that join them, not a filled rectangle.
  const cells = v.cells.map(([gx, gz]) => { const [sx, sy] = project(gx, 0, gz); return [v.x + sx * 11, v.y + sy * 11]; });
  const under = cells.filter(([x, y]) => inside(x, y, 0)).length;
  assert.ok(under / cells.length > .7, `${under} of ${cells.length} cells under the text`);
  assert.ok(cells.every(([x, y]) => inside(x, y, 30)), 'no cell strays far from the words');
});

test('words carry their colour to the things they make', async () => {
  const { orderedPlacements } = await import('../public/things-layer.js');
  const cells = field([['나무', 10, 5], ['집', 30, 5], ['길', 50, 8], ['길', 54, 8], ['길', 58, 8]]);
  const colour = cell => (cell.x < 20 ? '#c0392b' : cell.x < 40 ? '#2e86de' : '#27ae60');
  const items = buildScene(cells, world, () => 1, { ink: colour });
  assert.equal(items.find(i => i.kind === 'tree').ink, '#c0392b');
  assert.equal(items.find(i => i.kind === 'house').ink, '#2e86de');
  assert.equal(items.find(i => i.kind === 'roadnet').ink, '#27ae60');
  const placed = orderedPlacements(items);
  assert.ok(placed.filter(p => p.id === 'tiles').every(p => p.ink === '#27ae60'));
  assert.ok(placed.some(p => p.ink === '#c0392b'));
});

test('a lake is the cells under its water words, bays filled', async () => {
  const { project } = await import('../public/things-style.js');
  const words = [['물', 40, 5], ['물', 44, 5], ['물', 41, 6], ['물', 45, 6]];
  const [lake] = buildScene(field(words), world).filter(i => i.kind === 'lake');
  const pts = lake.cells.map(([gx, gz]) => { const [sx, sy] = project(gx, 0, gz); return [lake.x + sx * 11, lake.y + sy * 11]; });
  const rects = words.map(([, c, r]) => [c * 9, r * 26, (c + 2) * 9, r * 26 + 26]);
  assert.ok(pts.length >= 10 && pts.length <= 24, `${pts.length} cells`);
  assert.ok(pts.every(([x, y]) => rects.some(([x0, y0, x1, y1]) => x > x0 - 30 && x < x1 + 30 && y > y0 - 16 && y < y1 + 16)));
});

test('water gathered over two rows becomes a lake, a line stays a stream', () => {
  const lake = buildScene(field([['물', 40, 5], ['물', 44, 5], ['물', 41, 6], ['물', 45, 6]]), world);
  assert.equal(lake.filter(i => i.kind === 'lake').length, 1);
  assert.equal(lake.filter(i => i.kind === 'tape').length, 0);
  const line = buildScene(field([['물', 10, 5], ['물', 14, 5], ['물', 18, 6], ['물', 22, 6], ['물', 26, 7]]), world);
  assert.equal(line.filter(i => i.kind === 'lake').length, 0);
});

test('a road crossing gets one signpost, and lamps keep their distance', () => {
  const lines = [];
  for (let y = 2; y < 9; y++) lines.push(['길', 70, y]);
  for (const x of [62, 66, 74, 78]) lines.push(['길', x, 5]);
  const items = buildScene(field(lines), world);
  assert.equal(items.filter(i => i.kind === 'signpost').length, 1);
  const lamps = items.filter(i => i.kind === 'lamp');
  for (const a of lamps) for (const b of lamps) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 50);
});

test('isometric depth: flat things first, then by ground line, the right of two equals drawn last', async () => {
  const { orderedPlacements } = await import('../public/things-layer.js');
  const lines = [['집', 10, 5], ['집', 14, 5], ['나무', 12, 3]];
  for (const x of [5, 9, 13, 17]) lines.push(['물', x, 8]);
  const order = orderedPlacements(buildScene(field(lines), world));
  assert.equal(order[0].id, 'tiles'); // the stream's paving
  const houses = order.filter(p => p.id === 'house');
  assert.ok(houses[0].x < houses[1].x);
  assert.ok(order.findIndex(p => p.id.includes('ree')) < order.indexOf(houses[0]));
});

test('a connected road is one network surface, cut into tiles when large', async () => {
  const lines = [];
  for (let y = 2; y < 9; y++) lines.push(['길', 70, y]);
  for (const x of [62, 66, 74, 78]) lines.push(['길', x, 5]);
  lines.push(['길', 150, 40]); lines.push(['길', 154, 40]);
  const items = buildScene(field(lines), world, undefined, { grid: 'none' });
  const nets = items.filter(i => i.kind === 'roadnet');
  assert.equal(nets.length, 2);
  assert.equal(items.filter(i => i.kind === 'tape' && i.tape === 'path').length, 0);
  assert.equal(nets.find(n => n.segs.length > 4).segs.length, 10);
  const { placements } = await import('../public/things-layer.js');
  for (const net of nets) assert.ok(placements(net).every(p => p.id === 'roadnet' && p.z === -1));
  const long = { kind: 'roadnet', x: 0, y: 0, seed: 1, alpha: 1, segs: Array.from({ length: 20 }, (_, i) => [i * 36, 0, i * 36 + 36, 0]) };
  const tiles = placements(long);
  assert.ok(tiles.length > 1 && tiles.every(p => p.crop));
  // Each tile builds only the segments that reach it, and together they hold them all.
  assert.ok(tiles.every(p => p.opts.segs.length > 0 && p.opts.segs.length < 20));
  assert.equal(new Set(tiles.flatMap(p => p.opts.segs.map(g => g.join(',')))).size, 20);
});

test('four roads closing a small loop make a roundabout with a fountain', () => {
  const lines = [['길', 48, 23], ['길', 48, 25], ['길', 45, 24], ['길', 50, 24], ['길', 40, 24], ['길', 55, 24]];
  const wells = buildScene(field(lines), world).filter(i => i.kind === 'well');
  assert.equal(wells.length, 1);
  assert.ok(Math.abs(wells[0].x - 49 * 9) < 20 && Math.abs(wells[0].y - (24 * 26 + 13)) < 20);
});

test('roads and streams are paved on the isometric lattice', async () => {
  const { placements } = await import('../public/things-layer.js');
  const { GRIDS, LOT } = await import('../public/things-scene.js');
  const { groundOf } = await import('../public/things-style.js');
  const lines = [];
  for (let y = 2; y < 12; y++) lines.push(['길', 70, y]);
  for (const x of [40, 46, 52, 58, 64]) lines.push(['길', x, 7]);
  const net = buildScene(field(lines), world).find(i => i.kind === 'roadnet');
  // Every cell sits on the half-lot lattice in absolute ground coordinates.
  const base = groundOf(net.x / 11, net.y / 11), step = GRIDS.tiles;
  assert.equal(step, LOT / 2);
  for (const [x, z] of net.cells) for (const v of [(base[0] + x) / step, (base[1] + z) / step]) assert.ok(Math.abs(v - Math.round(v)) < .01);
  // Every run is along one ground axis.
  for (const [x0, y0, x1, y1] of net.segs) { const g = groundOf((x1 - x0) / 11, (y1 - y0) / 11); assert.ok(Math.min(Math.abs(g[0]), Math.abs(g[1])) < .01); }
  const ps = placements(net);
  assert.ok(ps.length > 1 && ps.every(p => p.id === 'tiles' && p.crop && p.opts.cells.length));
});

test('a block mixes building types and heights', async () => {
  const { placements } = await import('../public/things-layer.js');
  const members = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) members.push([c * 54, r * 26]);
  const buildings = placements({ kind: 'village', x: 300, y: 200, count: members.length, members, seed: 9, alpha: 1 }).filter(p => p.id === 'building');
  assert.ok(new Set(buildings.map(b => b.opts.type)).size >= 3);
  assert.ok(new Set(buildings.map(b => b.opts.floors)).size >= 3);
});

test('a river leaving a lake stays a stream; only the body is lake', () => {
  const lines = [['물', 8, 14], ['물', 13, 14], ['물', 6, 15], ['물', 11, 15], ['물', 16, 15], ['물', 9, 16], ['물', 14, 16]];
  for (const [x, y] of [[20, 16], [25, 17], [30, 17], [35, 18], [41, 18], [47, 17]]) lines.push(['물', x, y]);
  const items = buildScene(field(lines), world);
  const [lake] = items.filter(i => i.kind === 'lake');
  assert.equal(lake.points.length, 7);
  const [river] = items.filter(i => i.kind === 'streamnet');
  assert.ok(river.segs.length >= 6, 'the river runs from the shore to its end in one network');
});

test('the baked ground data belongs to the current 3D tiles and block models', async () => {
  const { groundSource } = await import('../scripts/bake-ground.mjs');
  const { SOURCE, GROUND } = await import('../public/things-ground-baked.js');
  assert.equal(SOURCE, groundSource(), 'the 3D ground models changed: run `npm run bake:ground`');
  for (const kind of ['road', 'water', 'block']) assert.ok(GROUND[kind].top > 0);
});

test('ground shapes round outer corners and fillet inner ones', async () => {
  const { groundShapes } = await import('../public/things-ground.js');
  const one = groundShapes([[0, 0]], 2);
  assert.equal(one.length, 1);
  assert.ok(one[0].length > 4 * 5, 'a lone cell is rounded on all four corners');
  // An L of three cells has one inner corner: one fillet.
  const L = groundShapes([[0, 0], [2, 0], [0, 2]], 2);
  assert.equal(L.length, 4);
  // A straight run keeps the shared edges square.
  const run = groundShapes([[0, 0], [2, 0], [4, 0]], 2);
  assert.equal(run.length, 3);
  assert.equal(run[1].length, 4);
});

test('crowded rows soften together and writing over an illustration leaves its contrast alone',()=>{
  const map=cells=>buildScene(cells,world,()=>1,{reading:true});
  const scene=field([['나무',199,0]]);
  assert.equal(map(scene).find(n=>n.kind==='tree').alpha,1);
  const list=field([['나무',199,0],['꽃',6,0],['산',13,0],['길',6,1]]);
  const plain=buildScene(list,world);
  const light=map(list);
  assert.deepEqual(kinds(plain),kinds(light));
  assert.equal(light.find(n=>n.kind==='tree').alpha,.55);
  assert.equal(light.find(n=>n.kind==='stones').alpha,1);
  for(const [key,c] of field([['우리 만날까?',197,99]])) list.set(key,c);
  assert.equal(map(list).find(n=>n.kind==='tree').alpha,.55);
  assert.equal(map(list).find(n=>n.kind==='flower').alpha,.55);
  assert.equal(list.get('199,0').text,'나');
  assert.equal(map(scene).find(n=>n.kind==='tree').alpha,1);
});
