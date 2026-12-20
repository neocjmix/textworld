// The ground of keyword things as vector line art: roads, streams, lakes and
// the pavement of city blocks are flat tiles on the isometric lattice, so they
// are drawn straight onto a 2D canvas instead of through WebGL. The union of a
// network's square cells gets rounded outer corners and filleted inner ones,
// the slab's front edge shows its thickness, and water and roads carry their
// ripples and pebbles. Thickness and details come from the 3D models, baked by
// scripts/bake-ground.mjs into things-ground-baked.js.
import { project } from './things-style.js';
import { GROUND } from './things-ground-baked.js';

export const GROUND_IDS = new Set(['tiles', 'block']);
// Corner radius as a share of half a tile, and points per quarter arc. Water
// is fully round; a one-cell road running diagonally on screen is a staircase,
// and large radii keep its edge a gentle wave rather than a spring.
const ROUND = { water: 1, road: 1, block: .45 }, ARC = 5;
const random = seed => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

/**
 * The outline pieces of a set of square cells on a lattice of `size` (ground
 * x/z centres): one polygon per cell with its exposed corners rounded, plus a
 * fillet in every inner corner. Filled together (nonzero) they are one shape.
 */
export function groundShapes(cells, size, round = ROUND.road) {
  if (!cells.length) return [];
  const [ox, oz] = cells[0], at = (i, j) => i + ',' + j;
  const idx = cells.map(([x, z]) => [Math.round((x - ox) / size), Math.round((z - oz) / size)]);
  const has = new Set(idx.map(([i, j]) => at(i, j))), h = size / 2 + .002, r = round * size / 2, out = [];
  const arc = (cx, cz, a0, a1, poly) => { for (let k = 0; k <= ARC; k++) { const a = a0 + (a1 - a0) * k / ARC; poly.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } };
  for (const [i, j] of idx) {
    const x = ox + i * size, z = oz + j * size, poly = [];
    // Counter-clockwise in (x, z): each corner turns through 90° about its own angle.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = has.has(at(i + sx, j)), b = has.has(at(i, j + sz)), base = Math.atan2(sz, sx);
      if (!a && !b) arc(x + sx * (h - r), z + sz * (h - r), base - Math.PI / 4, base + Math.PI / 4, poly);
      else poly.push([x + sx * h, z + sz * h]);
      if (a && b && !has.has(at(i + sx, j + sz))) {
        // The empty diagonal corner gets a fillet: a square of r minus a quarter disc.
        const cx = x + sx * h, cz = z + sz * h, fil = [[cx, cz]];
        const a0 = Math.atan2(-sz, 0), a1 = Math.atan2(0, -sx), d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
        for (let k = 0; k <= ARC; k++) { const t = a0 + d * k / ARC; fil.push([cx + sx * r + Math.cos(t) * r, cz + sz * r + Math.sin(t) * r]); }
        out.push(area(fil) < 0 ? fil.reverse() : fil);
      }
    }
    out.push(poly);
  }
  return out;
}
const area = poly => poly.reduce((s, [x, z], k) => { const [X, Z] = poly[(k + 1) % poly.length]; return s + x * Z - X * z; }, 0) / 2;

/** Draws one ground placement as a sprite: { canvas, ox, oy, ppu } with (ox, oy) on its origin. */
export function groundSprite(p, ppu, scale, style, rgb) {
  const o = p.opts ?? {}, kind = p.id === 'block' ? 'block' : o.kind ?? 'road', cells = o.cells ?? o.lots ?? [[0, 0]], size = o.size ?? 1.73;
  const spec = GROUND[kind] ?? GROUND.road, top = spec.top, pieces = groundShapes(cells, size, o.round ?? ROUND[kind] ?? ROUND.road);
  const P = (x, y, z) => { const [sx, sy] = project(x, y, z); return [sx * ppu, sy * ppu]; };
  const w = Math.max(1, style.lineWidth * scale), pad = Math.ceil(w * 2 + 2);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of pieces) for (const [x, z] of poly) for (const y of [0, top]) { const [sx, sy] = P(x, y, z); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
  x0 = Math.floor(x0) - pad; y0 = Math.floor(y0) - pad; x1 = Math.ceil(x1) + pad; y1 = Math.ceil(y1) + pad;
  if (p.crop) { x0 = Math.max(x0, Math.floor(p.crop[0] * ppu)); x1 = Math.min(x1, Math.ceil(p.crop[1] * ppu)); y0 = Math.max(y0, Math.floor(-p.crop[3] * ppu)); y1 = Math.min(y1, Math.ceil(-p.crop[2] * ppu)); }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, x1 - x0); canvas.height = Math.max(1, y1 - y0);
  if (x1 <= x0 || y1 <= y0) return { canvas, ox: 0, oy: 0, ppu };
  const g = canvas.getContext('2d'), ink = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  g.translate(-x0, -y0); g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = ink; g.fillStyle = '#fff';
  // The slab's foot, then its top: a doubled stroke under a fill leaves only the outer edge,
  // and the foot shows below the top's front edges as the slab's thickness.
  for (const y of [0, top]) {
    const path = new Path2D();
    for (const poly of pieces) { poly.forEach(([x, z], k) => { const [sx, sy] = P(x, y, z); if (k) path.lineTo(sx, sy); else path.moveTo(sx, sy); }); path.closePath(); }
    g.lineWidth = 2 * w; g.stroke(path); g.fill(path);
  }
  // Details, seeded by the cell so every crop that holds it agrees.
  const d = spec.detail, tries = Math.ceil(d.rate), chance = tries ? d.rate / tries * (kind === 'water' ? Math.min(1, style.ripple / .45) : 1) : 0;
  g.lineWidth = w * .9;
  for (const [x, z] of cells) {
    const rand = random(101 + Math.round(x * 131 + z * 173)), y = top;
    for (let k = 0; k < tries; k++) {
      if (rand() >= chance) continue;
      const along = rand() < .5, len = d.length * size * (.8 + .4 * rand()), spread = size * (.5 - d.length / 2) * .8;
      const cx = x + (rand() * 2 - 1) * spread, cz = z + (rand() * 2 - 1) * spread;
      g.beginPath();
      if (kind === 'water') {
        const [ax, az] = along ? [len / 2, 0] : [0, len / 2];
        g.moveTo(...P(cx - ax, y, cz - az)); g.lineTo(...P(cx + ax, y, cz + az));
      } else {
        const [sx, sy] = P(cx, y, cz), rr = Math.max(.8, len / 2 * ppu);
        g.ellipse(sx, sy, rr, rr * .55, 0, 0, Math.PI * 2);
      }
      g.stroke();
    }
  }
  return { canvas, ox: -x0, oy: -y0, ppu };
}
