// Keyword things: a few ordinary words are also drawn as little hand-made
// objects beside the text. Nothing here is stored or owned: the scene is
// derived from the cells every viewer already has, so it appears and goes
// with the word. Pure functions; the renderer lives in things-3d-layer.js.
import { cellKey, wrap } from '../shared/world.js';

export const CELL = { width: 9, height: 26 };
export const KEYWORDS = { '나무': 'tree', '집': 'house', '꽃': 'flower', '물': 'water', '길': 'path' };
// A keyword followed by one common particle still counts: "물을", "집에".
const PARTICLES = new Set(['', '이', '가', '은', '는', '을', '를', '에', '도', '들', '야', '의', '로', '으로', '에서', '처럼', '다', '이다', '아', '요']);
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
  for (const word of Object.keys(KEYWORDS)) {
    if (text.startsWith(word) && PARTICLES.has(text.slice(word.length))) return word;
  }
  return null;
}

const shortest = (d, period) => wrap(d + period / 2, period) - period / 2;

/**
 * World-pixel scene for the given cells: standing things, the edges that join
 * water into streams and paths into roads, isolated ponds and stepping stones,
 * bridges where a road crosses a stream, and forests cut as one piece.
 * `alpha(cell)` gives the word's current ink opacity so things age with it.
 */
export function buildScene(cells, world, alpha = () => 1) {
  const W = world.width * CELL.width, H = world.height * CELL.height;
  const nodes = [];
  for (const word of findWords(cells, world)) {
    const key = keywordOf(word.text);
    if (!key) continue;
    const span = [...key].length * 2;
    nodes.push({ kind: KEYWORDS[key], col: word.x, row: word.y, x: (word.x + span / 2) * CELL.width, y: word.y * CELL.height + CELL.height / 2,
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
  for (const part of components(water, Wg)) {
    if (part.length < 4) continue;
    let stacked = 0;
    for (const i of part) for (const j of part) if (i < j) {
      const [dx] = delta(water[i], water[j]), dr = Math.abs(shortest(water[j].row - water[i].row, world.height));
      if (dr === 1 && Math.abs(dx) <= 30) stacked++;
    }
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
      if (lamps >= Math.ceil(part.length / 3) || !free(n.x, n.y, 60)) continue;
      placed.push([n.x, n.y]); lamps++;
      items.push({ kind: 'lamp', x: n.x + (hash(n.row, n.col) < .5 ? -14 : 14), y: n.y - 8, seed: Math.round(n.x * 7 + n.y * 13), alpha: n.alpha });
    }
  }
  const waterEdges = Wg.edges;
  Wg.edges = Wg.edges.filter(e => !inLake.has(e.a) || !inLake.has(e.b));
  Wg.edges.forEach((e, k) => items.push({ kind: 'tape', tape: 'water', x: e.x0, y: e.y0, dx: e.x1 - e.x0, dy: e.y1 - e.y0, z: -2, seed: Math.round(e.x0 * 3 + e.y0 * 7 + e.x1), alpha: Math.min(e.a.alpha, e.b.alpha) }));
  Pg.edges.forEach(e => items.push({ kind: 'tape', tape: 'path', x: e.x0, y: e.y0, dx: e.x1 - e.x0, dy: e.y1 - e.y0, z: -1, seed: Math.round(e.x0 * 5 + e.y0 * 11 + e.x1), alpha: Math.min(e.a.alpha, e.b.alpha) }));
  water.forEach((n, i) => { if (!Wg.deg[i] && !inLake.has(n)) items.push({ kind: 'pond', x: n.x, y: n.y + 1, seed: Math.round(n.x * 5 + n.y * 11), alpha: n.alpha }); });
  path.forEach((n, i) => { if (!Pg.deg[i]) items.push({ kind: 'stones', x: n.x, y: n.y, seed: Math.round(n.x * 5 + n.y * 11), alpha: n.alpha }); });
  const crossed = [];
  for (const p of Pg.edges) for (const q of waterEdges) {
    // Put the water edge in the path edge's frame of reference first.
    const [ox, oy] = [shortest(q.x0 - p.x0, W), shortest(q.y0 - p.y0, H)];
    const r = [p.x1 - p.x0, p.y1 - p.y0], s = [q.x1 - q.x0, q.y1 - q.y0], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-6) continue;
    const t = (ox * s[1] - oy * s[0]) / den, u = (ox * r[1] - oy * r[0]) / den;
    if (t < -.01 || t > 1.01 || u < -.01 || u > 1.01) continue;
    const X = p.x0 + r[0] * t, Y = p.y0 + r[1] * t;
    if (crossed.some(c => Math.hypot(shortest(c[0] - X, W), shortest(c[1] - Y, H)) < 14)) continue;
    crossed.push([X, Y]);
    items.push({ kind: 'bridge', x: X, y: Y, ang: Math.atan2(r[1], r[0]), seed: Math.round(X * 5 + Y * 11), alpha: Math.min(p.a.alpha, q.a.alpha) });
  }
  // Standing things sit just above their word so the word stays readable.
  const trees = nodes.filter(n => n.kind === 'tree'), standing = [];
  const forestOf = trees.map(t => trees.filter(o => o !== t && near(t, o, FOREST)).length >= 2);
  trees.forEach((t, i) => standing.push({ kind: 'tree', x: t.x, y: t.row * CELL.height - 3, s: forestOf[i] ? 1.3 : 1,
    pine: forestOf[i] && hash(t.col, t.row) > .5, forest: forestOf[i], alpha: t.alpha }));
  const forest = trees.filter((t, i) => forestOf[i]);
  for (let a = 0; a < forest.length; a++) for (let b = a + 1; b < forest.length; b++) {
    const A = forest[a], B = forest[b];
    if (!near(A, B, FOREST) || hash(A.col * 31 + B.col, A.row * 17 + B.row) <= .35) continue;
    const [dx, dy] = delta(A, B), k = hash(B.col + 7, A.row + 3);
    standing.push({ kind: 'tree', x: wrap(A.x + dx / 2 + (hash(B.row, A.col) - .5) * 10, W), y: wrap(A.row * CELL.height + dy / 2 - 12, H),
      s: .8 + k * .3, pine: hash(B.col, A.col + 7) > .4, forest: true, alpha: Math.min(A.alpha, B.alpha) });
  }
  // Houses with two or more neighbours form a village: fences between
  // neighbours and a well in the middle.
  const houses = nodes.filter(n => n.kind === 'house');
  const villager = houses.map(h => houses.filter(o => o !== h && near(h, o, VILLAGE)).length >= 2);
  const villages = [];
  houses.forEach((h, i) => {
    if (!villager[i]) return;
    const joined = villages.filter(v => v.some(o => near(o, h, VILLAGE)));
    for (const v of joined) villages.splice(villages.indexOf(v), 1);
    villages.push([h, ...joined.flat()]);
  });
  const inVillage = new Set(villages.flat());
  for (const v of villages) {
    const anchor = v.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
    const foot = h => delta(anchor, h); // relative to the anchor house's foot line
    const members = v.map(h => { const [x, y] = foot(h); return { kind: 'house', x, y: y - 5, seed: Math.round(h.x * 7 + (h.row * CELL.height - 7) * 13), alpha: h.alpha }; }); // FOOT.house adds the 5 back
    // Fences along a spanning tree of nearest neighbours (Prim's).
    const fences = [], linked = [0];
    while (linked.length < v.length) {
      let best = null;
      for (const i of linked) for (let j = 0; j < v.length; j++) {
        if (linked.includes(j)) continue;
        const [ax, ay] = foot(v[i]), [bx, by] = foot(v[j]), d = Math.hypot(bx - ax, by - ay);
        if (!best || d < best.d) best = { d, i, j, ax, ay, bx, by };
      }
      linked.push(best.j);
      if (best.d < VILLAGE * 1.2) fences.push([best.ax, best.ay, best.bx, best.by]);
    }
    const feet = v.map(foot), cx = feet.reduce((s, f) => s + f[0], 0) / v.length, cy = feet.reduce((s, f) => s + f[1], 0) / v.length + 10;
    const well = feet.every(([x, y]) => Math.hypot(x - cx, y - cy) > 26) ? [cx, cy] : null;
    items.push({ kind: 'village', x: anchor.x, y: anchor.y - CELL.height / 2 - 2, members, fences, well,
      seed: Math.round(anchor.x * 7 + anchor.y * 13), alpha: Math.max(...v.map(h => h.alpha)) });
  }
  for (const n of nodes) {
    if (n.kind === 'house' && !inVillage.has(n)) standing.push({ kind: 'house', x: n.x, y: n.row * CELL.height - 7, alpha: n.alpha });
    if (n.kind === 'flower') standing.push({ kind: 'flower', x: n.x, y: n.row * CELL.height - 1, alpha: n.alpha });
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
  // Lakes and tapes lie flat under everything; the rest overlap back to front.
  // The sticker camera looks from the front left, so at equal depth (the same
  // screen row) the thing further left is nearer and is drawn last.
  items.sort((a, b) => (a.z || 0) - (b.z || 0) || a.y - b.y || b.x - a.x);
  return items;
}
