// Keyword things: a few ordinary words are also drawn as little hand-made
// objects beside the text. Nothing here is stored or owned: the scene is
// derived from the cells every viewer already has, so it appears and goes
// with the word. Pure functions; the renderer lives in things-3d-layer.js.
import { cellKey, wrap } from '../shared/world.js';
import { groundOf, project, UNIT } from './things-style.js';

export const CELL = { width: 9, height: 26 };
// Words that draw something, and what. A few name a variant (a pine, a
// building type) or a small group (a grove, a flower bed).
const WORDS = {
  '나무': ['tree'], '소나무': ['tree', { pine: true }], '숲': ['grove'],
  '집': ['house'], '건물': ['house', { type: 'apartment' }], '아파트': ['house', { type: 'apartment' }], '빌딩': ['house', { type: 'tower' }],
  '가게': ['house', { type: 'shops' }], '상점': ['house', { type: 'shops' }], '시청': ['house', { type: 'hall' }],
  '꽃': ['flower'], '꽃밭': ['flowerbed'], '물': ['water'], '연못': ['water'], '호수': ['lakeword'], '길': ['path'], '도로': ['path'],
  '산': ['mountain'], '바위': ['rock'], '돌': ['rock'], '풀': ['grass'], '밭': ['field'], '사람': ['person'], '의자': ['bench'], '벤치': ['bench'],
  '차': ['car'], '자동차': ['car'], '배': ['boat'], '보트': ['boat'], '구름': ['cloud'], '새': ['bird'],
  '우물': ['well'], '분수': ['well'], '울타리': ['fence'], '다리': ['bridgeword'], '가로등': ['lamp'], '표지판': ['signpost'],
};
export const KEYWORDS = Object.fromEntries(Object.entries(WORDS).map(([w, [k]]) => [w, k]));
const FIRST = new Set(['나무', '집', '꽃', '물', '길']);
// A keyword followed by one common particle still counts: "물을", "집에".
const PARTICLES = new Set(['', '이', '가', '은', '는', '을', '를', '에', '도', '들', '야', '의', '로', '으로', '에서', '처럼', '다', '이다', '아', '요']);
// Later words are mostly one syllable that ends many verbs and adverbs ("새로",
// "돌아", "산다", "차다"), so they take only plain noun particles.
const NOUN_PARTICLES = new Set(['', '이', '가', '은', '는', '을', '를', '에', '도', '들', '의', '에서', '처럼']);
const LINK = 56, FOREST = 62, GROUP = 70, VILLAGE = 96, MAX_WORDS = 600;

export const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const blank = cell => !cell || (cell.text === '' && cell.width !== 0) || cell.text === ' ';

/** Whole words, left to right, as runs of occupied cells between blanks. */
export function findWords(cells, world) {
  const words = [];
  for (const cell of cells.values()) {
    if (blank(cell) || cell.width === 0) continue;
    if (!blank(cells.get(cellKey(wrap(cell.x - 1, world.width), cell.y)))) continue;
    const parts = [];
    let x = cell.x;
    for (let n = 0; n < 12; n++) {
      const here = cells.get(cellKey(wrap(x, world.width), cell.y));
      if (blank(here)) break;
      if (here.width === 0) { x++; continue; }
      parts.push(here); x += here.width || 1;
    }
    words.push({ x: cell.x, y: cell.y, cells: parts, text: parts.map(c => c.text).join('') });
  }
  return words;
}

/** The keyword a word stands for, and the cells it covers. */
export function keywordOf(text) {
  let best = null;
  for (const word of Object.keys(WORDS)) {
    if (text.startsWith(word) && (FIRST.has(word) ? PARTICLES : NOUN_PARTICLES).has(text.slice(word.length)) && (!best || word.length > best.length)) best = word;
  }
  return best;
}

const shortest = (d, period) => wrap(d + period / 2, period) - period / 2;

/**
 * World-pixel scene for the given cells: standing things, the edges that join
 * water into streams and paths into roads, isolated ponds and stepping stones,
 * bridges where a road crosses a stream, and forests cut as one piece.
 * `alpha(cell)` gives the word's current ink opacity so things age with it.
 */
// The isometric ground lattice: a city lot is one ground diamond (54 x 26 px).
export const LOT = 54 / UNIT / Math.SQRT2;
export const GRIDS = { none: 0, half: LOT / 2, lot: LOT, tiles: LOT / 2 };

/**
 * `grid` snaps roads and streams to the ground lattice so they run along the
 * two isometric axes. 'tiles' (default) paves half-lot cells (27 x 13 px diamonds);
 * 'half' and 'lot' draw a centre-line ribbon on that lattice; 'none' joins words straight.
 */
export function buildScene(cells, world, alpha = () => 1, { grid = 'tiles' } = {}) {
  const STEP = GRIDS[grid] ?? 0, TILES = grid === 'tiles';
  const W = world.width * CELL.width, H = world.height * CELL.height;
  const nodes = [];
  for (const word of findWords(cells, world)) {
    const key = keywordOf(word.text);
    if (!key) continue;
    const span = [...key].length * 2;
    nodes.push({ kind: WORDS[key][0], ...WORDS[key][1], col: word.x, row: word.y, x: (word.x + span / 2) * CELL.width, y: word.y * CELL.height + CELL.height / 2,
      alpha: alpha(word.cells[0]) });
    if (nodes.length >= MAX_WORDS) break;
  }
  const delta = (a, b) => [shortest(b.x - a.x, W), shortest(b.y - a.y, H)];
  const near = (a, b, r) => { const [dx, dy] = delta(a, b); return Math.hypot(dx, dy) < r; };
  const items = [];
  const graph = list => {
    const deg = list.map(() => 0), edges = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], [dx] = delta(a, b), dr = Math.abs(shortest(b.row - a.row, world.height));
      if (dr <= 1 && Math.abs(dx) <= LINK) { const [ddx, ddy] = delta(a, b); edges.push({ a, b, i, j, x0: a.x, y0: a.y, x1: a.x + ddx, y1: a.y + ddy, d: Math.hypot(ddx, ddy) }); }
    }
    // Relative neighbourhood graph: drop a link when a shorter two-step route
    // through a third word exists, so a crossing does not sprout diagonals.
    const linked = new Map(edges.map(e => [e.i + ':' + e.j, e.d]));
    const dist = (i, j) => linked.get(Math.min(i, j) + ':' + Math.max(i, j));
    const kept = edges.filter(e => !list.some((_, k) => k !== e.i && k !== e.j && dist(e.i, k) < e.d && dist(k, e.j) < e.d));
    for (const e of kept) { deg[e.i]++; deg[e.j]++; }
    return { edges: kept, deg };
  };
  const water = nodes.filter(n => n.kind === 'water'), path = nodes.filter(n => n.kind === 'path');
  const Wg = graph(water), Pg = graph(path);
  // Connected pieces of a keyword graph, as lists of node indexes.
  const components = (list, g) => {
    const root = list.map((_, i) => i), find = i => (root[i] === i ? i : (root[i] = find(root[i])));
    for (const e of g.edges) root[find(list.indexOf(e.a))] = find(list.indexOf(e.b));
    const out = new Map();
    list.forEach((_, i) => { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i); });
    return [...out.values()];
  };
  // Water gathered into a body, not a line, is a lake: at least four words with
  // two or more stacked on top of each other.
  const inLake = new Set();
  // Only the body is lake: a word with water right above or below it and
  // beside it on its own row. A river or a column leaving the lake stays a stream.
  const stackedWith = (a, b) => { const [dx] = delta(a, b), dr = Math.abs(shortest(b.row - a.row, world.height)); return dr === 1 && Math.abs(dx) <= 30; };
  const besideOf = (a, b) => { const [dx] = delta(a, b); return a !== b && a.row === b.row && Math.abs(dx) <= LINK; };
  const body = water.map(n => water.some(o => o !== n && stackedWith(n, o)) && water.some(o => besideOf(n, o)));
  const bodyEdges = { edges: Wg.edges.filter(e => body[e.i] && body[e.j]) };
  for (const part of components(water, bodyEdges)) {
    if (part.length < 4 || !part.every(i => body[i])) continue;
    let stacked = 0;
    for (const i of part) for (const j of part) if (i < j && stackedWith(water[i], water[j])) stacked++;
    if (stacked < 2) continue;
    const anchor = part.map(i => water[i]).reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
    for (const i of part) inLake.add(water[i]);
    items.push({ kind: 'lake', x: anchor.x, y: anchor.y, points: part.map(i => delta(anchor, water[i])), z: -3,
      seed: Math.round(anchor.x * 5 + anchor.y * 11), alpha: Math.max(...part.map(i => water[i].alpha)) });
  }
  // A road network of four or more words gets lamps, and a signpost where
  // roads meet from three or more directions.
  for (const part of components(path, Pg)) {
    if (part.length < 4) continue;
    const info = part.map(i => {
      const n = path[i], sectors = new Set();
      for (const e of Pg.edges) {
        if (e.a !== n && e.b !== n) continue;
        const [dx, dy] = e.a === n ? [e.x1 - e.x0, e.y1 - e.y0] : [e.x0 - e.x1, e.y0 - e.y1];
        sectors.add(Math.round(Math.atan2(dy, dx) / (Math.PI / 2)) & 3);
      }
      return { n, sectors: sectors.size, deg: Pg.deg[i] };
    }).sort((a, b) => b.sectors - a.sectors || b.deg - a.deg || a.n.y - b.n.y || a.n.x - b.n.x);
    const placed = [], free = (x, y, r) => placed.every(([px, py]) => Math.hypot(shortest(px - x, W), shortest(py - y, H)) > r);
    for (const { n, sectors } of info) {
      if (sectors < 3 || !free(n.x, n.y, 80)) continue;
      placed.push([n.x, n.y]);
      items.push({ kind: 'signpost', x: n.x + 12, y: n.y - 6, seed: Math.round(n.x * 5 + n.y * 11), alpha: n.alpha });
    }
    let lamps = 0;
    for (const { n } of info.slice().sort((a, b) => hash(a.n.col, a.n.row) - hash(b.n.col, b.n.row))) {
      if (lamps >= Math.ceil(part.length / 8) || !free(n.x, n.y, 120)) continue;
      placed.push([n.x, n.y]); lamps++;
      items.push({ kind: 'lamp', x: n.x + (hash(n.row, n.col) < .5 ? -14 : 14), y: n.y - 8, seed: Math.round(n.x * 7 + n.y * 13), alpha: n.alpha });
    }
  }
  // Four roads closing a small loop make a roundabout: a fountain in the middle.
  const linkedTo = path.map(() => new Set());
  for (const e of Pg.edges) { linkedTo[e.i].add(e.j); linkedTo[e.j].add(e.i); }
  const rounds = new Set();
  for (let a = 0; a < path.length; a++) for (let c = a + 1; c < path.length; c++) {
    if (linkedTo[a].has(c)) continue;
    const both = [...linkedTo[a]].filter(k => linkedTo[c].has(k));
    if (both.length < 2) continue;
    const loop = [a, c, both[0], both[1]].sort((x, y) => x - y), key = loop.join(':');
    if (rounds.has(key)) continue;
    rounds.add(key);
    const o = path[a], [sx, sy] = loop.reduce(([X, Y], k) => { const [dx, dy] = delta(o, path[k]); return [X + dx, Y + dy]; }, [0, 0]);
    items.push({ kind: 'well', x: wrap(o.x + sx / 4, W), y: wrap(o.y + sy / 4 + 4, H), seed: Math.round(o.x * 3 + o.y * 17), alpha: Math.max(...loop.map(k => path[k].alpha)) });
  }
  // Ground lattice routing: each link becomes steps along the two isometric
  // axes, interleaved evenly, merged into straight runs between turns and junctions.
  const toGround = (px, py) => groundOf(px / UNIT, py / UNIT);
  const toScreen = (gx, gz) => { const [sx, sy] = project(gx, 0, gz); return [sx * UNIT, sy * UNIT]; };
  const lattice = (anchor, edges) => {
    const base = toGround(anchor.x, anchor.y);
    const cellOf = n => { const [dx, dy] = delta(anchor, n), g = toGround(dx, dy); return [Math.round((base[0] + g[0]) / STEP), Math.round((base[1] + g[1]) / STEP)]; };
    const unit = new Map(), key = (i, j, d) => i + ',' + j + ',' + d, visited = new Map();
    const visit = (i, j) => visited.set(i + ',' + j, [i * STEP - base[0], j * STEP - base[1]]);
    for (const e of edges) {
      let [i, j] = cellOf(e.a); visit(i, j);
      const [bi, bj] = cellOf(e.b), ni = Math.abs(bi - i), nj = Math.abs(bj - j), si = Math.sign(bi - i), sj = Math.sign(bj - j);
      for (let ki = 0, kj = 0; ki < ni || kj < nj;) {
        if (kj >= nj || (ki < ni && (ki + .5) / ni <= (kj + .5) / nj)) { const a = si > 0 ? i : i - 1; unit.set(key(a, j, 0), [a, j, 0]); i += si; ki++; visit(i, j); }
        else { const b = sj > 0 ? j : j - 1; unit.set(key(i, b, 1), [i, b, 1]); j += sj; kj++; visit(i, j); }
      }
    }
    const deg = new Map(), pk = (i, j) => i + ',' + j, bump = k => deg.set(k, (deg.get(k) || 0) + 1);
    for (const [i, j, d] of unit.values()) { bump(pk(i, j)); bump(d ? pk(i, j + 1) : pk(i + 1, j)); }
    const next = ([i, j], d, k) => (d ? [i, j + k] : [i + k, j]), runs = [], used = new Set();
    for (const [k0, [i, j, d]] of unit) {
      if (used.has(k0)) continue;
      let a = [i, j];
      for (let b = next(a, d, -1); unit.has(key(...b, d)) && deg.get(pk(...a)) === 2; b = next(a, d, -1)) a = b;
      let b = a;
      for (;;) { const k = key(...b, d); if (!unit.has(k) || used.has(k)) break; used.add(k); b = next(b, d, 1); if (deg.get(pk(...b)) !== 2) break; }
      runs.push([a, b]);
    }
    const segs = runs.map(([[i0, j0], [i1, j1]]) => [...toScreen(i0 * STEP - base[0], j0 * STEP - base[1]), ...toScreen(i1 * STEP - base[0], j1 * STEP - base[1])]);
    segs.cells = [...visited.values()].map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
    return segs;
  };
  // Each connected road or stream is one network, drawn as one surface so junctions join smoothly.
  // Returns its segments in world px, for bridges and for what keeps to roads and water.
  const networks = (list, g, kind, z) => {
    const out = [];
    for (const part of components(list, g)) {
      const set = new Set(part.map(i => list[i])), edges = g.edges.filter(e => set.has(e.a));
      if (!edges.length) continue;
      const own = [...new Set(edges.flatMap(e => [e.a, e.b]))];
      const anchor = own.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a)), alpha = Math.max(...own.map(n => n.alpha));
      const segs = STEP ? lattice(anchor, edges) : edges.map(e => { const [x0, y0] = delta(anchor, e.a); return [x0, y0, x0 + e.x1 - e.x0, y0 + e.y1 - e.y0]; });
      if (!segs.length) continue;
      items.push({ kind, x: anchor.x, y: anchor.y, z, seed: Math.round(anchor.x * 5 + anchor.y * 11), segs, alpha, ...(TILES ? { cells: segs.cells, step: STEP } : {}) });
      for (const [x0, y0, x1, y1] of segs) out.push({ x0: anchor.x + x0, y0: anchor.y + y0, x1: anchor.x + x1, y1: anchor.y + y1, a: { alpha } });
    }
    return out;
  };
  const lakeEdges = Wg.edges.filter(e => inLake.has(e.a) && inLake.has(e.b));
  Wg.edges = Wg.edges.filter(e => !inLake.has(e.a) || !inLake.has(e.b));
  const waterEdges = [...networks(water, Wg, 'streamnet', -2), ...lakeEdges];
  const roadEdges = networks(path, Pg, 'roadnet', -1);
  water.forEach((n, i) => { if (!Wg.deg[i] && !inLake.has(n)) items.push({ kind: 'pond', x: n.x, y: n.y + 1, seed: Math.round(n.x * 5 + n.y * 11), alpha: n.alpha }); });
  path.forEach((n, i) => { if (!Pg.deg[i]) items.push({ kind: 'stones', x: n.x, y: n.y, seed: Math.round(n.x * 5 + n.y * 11), alpha: n.alpha }); });
  const crossed = [];
  for (const p of roadEdges) for (const q of waterEdges) {
    // Put the water edge in the path edge's frame of reference first.
    const [ox, oy] = [shortest(q.x0 - p.x0, W), shortest(q.y0 - p.y0, H)];
    const r = [p.x1 - p.x0, p.y1 - p.y0], s = [q.x1 - q.x0, q.y1 - q.y0], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-6) continue;
    const t = (ox * s[1] - oy * s[0]) / den, u = (ox * r[1] - oy * r[0]) / den;
    if (t < -.01 || t > 1.01 || u < -.01 || u > 1.01) continue;
    const X = wrap(p.x0 + r[0] * t, W), Y = wrap(p.y0 + r[1] * t, H);
    if (crossed.some(c => Math.hypot(shortest(c[0] - X, W), shortest(c[1] - Y, H)) < (STEP ? 40 : 14))) continue;
    crossed.push([X, Y]);
    items.push({ kind: 'bridge', x: X, y: Y, ang: Math.atan2(r[1], r[0]), seed: Math.round(X * 5 + Y * 11), alpha: Math.min(p.a.alpha, q.a.alpha) });
  }
  // Standing things sit just above their word so the word stays readable.
  const trees = nodes.filter(n => n.kind === 'tree'), standing = [];
  const forestOf = trees.map(t => trees.filter(o => o !== t && near(t, o, FOREST)).length >= 2);
  trees.forEach((t, i) => standing.push({ kind: 'tree', x: t.x, y: t.row * CELL.height - 3, s: forestOf[i] ? 1.3 : 1,
    pine: t.pine || (forestOf[i] && hash(t.col, t.row) > .5), forest: forestOf[i], alpha: t.alpha }));
  // "숲" is a small wood on its own; "꽃밭" a bed of flowers.
  for (const n of nodes.filter(n => n.kind === 'grove')) for (const [k, [dx, dy]] of [[-24, -8], [0, -16], [24, -8], [-12, 8], [13, 8]].entries())
    standing.push({ kind: 'tree', x: wrap(n.x + dx, W), y: wrap(n.row * CELL.height - 3 + dy, H), s: 1.2 + hash(n.col + k, n.row) * .2, pine: hash(n.col, n.row + k) > .45, forest: true, alpha: n.alpha });
  for (const n of nodes.filter(n => n.kind === 'flowerbed')) for (const [dx, dy] of [[-20, -6], [-4, -10], [14, -6], [-12, 6], [6, 6], [22, 4]])
    standing.push({ kind: 'flower', x: wrap(n.x + dx, W), y: wrap(n.row * CELL.height + dy, H), alpha: n.alpha });
  const forest = trees.filter((t, i) => forestOf[i]);
  for (let a = 0; a < forest.length; a++) for (let b = a + 1; b < forest.length; b++) {
    const A = forest[a], B = forest[b];
    if (!near(A, B, FOREST) || hash(A.col * 31 + B.col, A.row * 17 + B.row) <= .35) continue;
    const [dx, dy] = delta(A, B), k = hash(B.col + 7, A.row + 3);
    standing.push({ kind: 'tree', x: wrap(A.x + dx / 2 + (hash(B.row, A.col) - .5) * 10, W), y: wrap(A.row * CELL.height + dy / 2 - 12, H),
      s: .8 + k * .3, pine: hash(B.col, A.col + 7) > .4, forest: true, alpha: Math.min(A.alpha, B.alpha) });
  }
  // Houses with two or more neighbours form a village, drawn as a city block
  // of buildings on the isometric ground grid (not a row of copies).
  const houses = nodes.filter(n => n.kind === 'house');
  const villager = houses.map(h => h.type || houses.filter(o => o !== h && near(h, o, VILLAGE)).length >= 2);
  const villages = [];
  houses.forEach((h, i) => {
    if (!villager[i]) return;
    const joined = villages.filter(v => v.some(o => near(o, h, VILLAGE)));
    for (const v of joined) villages.splice(villages.indexOf(v), 1);
    villages.push([h, ...joined.flat()]);
  });
  const inVillage = new Set(villages.flat());
  for (const v of villages) {
    // The houses' own positions: the renderer lays them out as lots of a city block.
    const anchor = v.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
    items.push({ kind: 'village', x: anchor.x, y: wrap(anchor.row * CELL.height - 2, H), count: v.length, members: v.map(h => [...delta(anchor, h), h.type ?? null]),
      seed: Math.round(anchor.x * 7 + anchor.y * 13), alpha: Math.max(...v.map(h => h.alpha)) });
  }
  for (const n of nodes) {
    if (n.kind === 'house' && !inVillage.has(n)) standing.push({ kind: 'house', x: n.x, y: n.row * CELL.height - 7, alpha: n.alpha });
    if (n.kind === 'flower') standing.push({ kind: 'flower', x: n.x, y: n.row * CELL.height - 1, alpha: n.alpha });
  }
  // Nearest point on any edge of a graph within r of a word: [x, y, angle].
  const onEdge = (n, edges, r, aside = 9) => {
    let best = null, bd = r;
    for (const e of edges) {
      const [ox, oy] = [shortest(e.x0 - n.x, W), shortest(e.y0 - n.y, H)], vx = e.x1 - e.x0, vy = e.y1 - e.y0;
      const t = Math.max(0, Math.min(1, -(ox * vx + oy * vy) / (vx * vx + vy * vy || 1))), px = ox + vx * t, py = oy + vy * t, d = Math.hypot(px, py);
      if (d < bd) {
        // The middle of the segment, between its words, a little toward this word's side: words cover what sits on them.
        const L = Math.hypot(vx, vy) || 1, side = Math.sign(-(ox + vx / 2) * -vy / L + -(oy + vy / 2) * vx / L) || 1;
        bd = d; best = [wrap(n.x + ox + vx / 2 + side * -vy / L * aside, W), wrap(n.y + oy + vy / 2 + side * vx / L * aside, H), Math.atan2(vy, vx)];
      }
    }
    return best;
  };
  const SIMPLE = { mountain: -4, rock: -2, grass: -1, field: 6, person: -2, bench: -3, cloud: -4, bird: -6 };
  for (const n of nodes) {
    const seed = Math.round(n.x * 7 + n.y * 13);
    if (n.kind in SIMPLE) standing.push({ kind: n.kind, x: n.x, y: n.row * CELL.height + SIMPLE[n.kind], alpha: n.alpha });
    else if (n.kind === 'well' || n.kind === 'lamp' || n.kind === 'signpost') items.push({ kind: n.kind, x: n.x, y: n.row * CELL.height - 4, seed, alpha: n.alpha });
    else if (n.kind === 'fence') items.push({ kind: 'fence', x: n.x - 12, y: n.row * CELL.height + 2, length: 2.4, seed, alpha: n.alpha });
    else if (n.kind === 'car') {
      // A car keeps to the nearest road, facing along it.
      const at = onEdge(n, roadEdges, 60);
      items.push({ kind: 'car', x: at ? at[0] : n.x, y: at ? at[1] + 2 : n.row * CELL.height + 2, ang: at ? at[2] : 0, seed, alpha: n.alpha });
    } else if (n.kind === 'boat') {
      // A boat floats on the nearest water: a stream, a lake or a pond.
      const at = onEdge(n, waterEdges, 80) ?? water.map(w => [w.x, w.y, 0, Math.hypot(shortest(w.x - n.x, W), shortest(w.y - n.y, H))]).filter(w => w[3] < 80).sort((a, b) => a[3] - b[3])[0];
      items.push({ kind: 'boat', x: at ? at[0] : n.x, y: at ? at[1] + 2 : n.row * CELL.height + 2, ang: at ? at[2] : 0, alone: !at, seed, alpha: n.alpha });
    } else if (n.kind === 'bridgeword') {
      // "다리" spans the nearest water, across its flow.
      const at = onEdge(n, waterEdges, 70, 0);
      items.push({ kind: 'bridge', x: at ? at[0] : n.x, y: at ? at[1] : n.row * CELL.height + 6, ang: at ? at[2] + Math.PI / 2 : 0, seed, alpha: n.alpha });
    } else if (n.kind === 'lakeword') {
      items.push({ kind: 'lake', x: n.x, y: n.y, points: [[-36, 0], [-12, -6], [14, -2], [38, 2], [-24, 22], [2, 26], [26, 22]], z: -3, seed, alpha: n.alpha });
    }
  }
  // A lone house with flowers by it gets a garden fence.
  for (const h of standing.filter(t => t.kind === 'house')) {
    if (!standing.some(f => f.kind === 'flower' && Math.hypot(shortest(f.x - h.x, W), shortest(f.y - h.y, H)) < 80)) continue;
    items.push({ kind: 'fence', x: wrap(h.x - 14, W), y: wrap(h.y + 16, H), length: 2.6, seed: Math.round(h.x * 3 + h.y), alpha: h.alpha });
  }
  for (const t of standing) t.seed = Math.round(t.x * 7 + t.y * 13);
  // Neighbouring forest trees are drawn on one cut-out sheet.
  const groups = [];
  for (const t of standing.filter(t => t.forest)) {
    const joined = groups.filter(g => g.some(o => Math.hypot(shortest(o.x - t.x, W), shortest(o.y - t.y, H)) < GROUP));
    for (const g of joined) groups.splice(groups.indexOf(g), 1);
    groups.push([t, ...joined.flat()]);
  }
  for (const g of groups) {
    const anchor = g.reduce((a, b) => (b.y < a.y ? b : a));
    const members = g.map(t => ({ ...t, x: shortest(t.x - anchor.x, W), y: shortest(t.y - anchor.y, H) })).sort((a, b) => a.y - b.y || b.x - a.x);
    items.push({ kind: 'forest', x: anchor.x, y: anchor.y, members, seed: anchor.seed, alpha: Math.max(...g.map(t => t.alpha)) });
  }
  for (const t of standing) if (!t.forest) items.push(t);
  // On the paved lattice a lake is paved too: the cells around its words, holes filled.
  if (TILES) for (const lake of items.filter(i => i.kind === 'lake')) {
    const base = toGround(lake.x, lake.y), cells = new Map(), at = (i, j) => i + ',' + j;
    for (const [dx, dy] of lake.points) {
      const g = toGround(dx, dy), ci = Math.round((base[0] + g[0]) / STEP), cj = Math.round((base[1] + g[1]) / STEP);
      for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) if (Math.abs(di) + Math.abs(dj) <= 3) cells.set(at(ci + di, cj + dj), [ci + di, cj + dj]);
    }
    for (let pass = 0; pass < 2; pass++) for (const [i, j] of [...cells.values()]) for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (cells.has(at(a, b))) continue;
      if ([[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]].filter(([c, d]) => cells.has(at(c, d))).length >= 3) cells.set(at(a, b), [a, b]);
    }
    lake.cells = [...cells.values()].map(([i, j]) => [Math.round((i * STEP - base[0]) * 100) / 100, Math.round((j * STEP - base[1]) * 100) / 100]);
    lake.step = STEP;
  }
  // Lakes, streams and roads lie flat under everything; the rest overlap back to front.
  // The renderer re-sorts every placement for its own camera (orderedPlacements).
  items.sort((a, b) => (a.z || 0) - (b.z || 0) || a.y - b.y || a.x - b.x);
  return items;
}
