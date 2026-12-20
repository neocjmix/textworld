// Keyword things on the real map, independent of how they are drawn: which
// models a scene places where (in world px), their back-to-front order for
// the isometric camera, and a sprite cache that blits onto one multiply
// canvas over the field. A renderer (things-render-3d.js or
// things-render-2d.js) turns one placement into a sprite, once.
import { visibleInstances } from './paint-damage.js';
import { CELL, hash } from './things-scene.js';
import { UNIT, RIGHT, UP, groundOf, yawOf } from './things-style.js';

export { UNIT };
// Small things are drawn a little larger than life so they read beside text.
const SIZE = { flower: 1.8, house: 1.15, stones: 1.4, pond: 1.1, pine: .95, lamp: 1.25, signpost: 1.3, well: 1.1 };
// Where a standing thing's ground sits relative to the scene's anchor (px).
const FOOT = { tree: 1, house: 5, flower: -1 };
// Ribbons are wider on the map than in the lab so they read under a line of text.
const RIBBON = { stream: 1.25, road: 1 };
const BUILDINGS = ['apartment', 'shops', 'tower', 'hall'], TILE = 12;
const VARIANTS = 4, SCALES = [1, 1.5, 2, 3, 4], MAX_SPRITES = 320, BUDGET_MS = 10;
const quant = (v, step) => Math.round(v / step) * step;

/** What one scene item draws: a list of model placements in world px (y is the ground line). */
export function placements(item) {
  const variant = item.seed == null ? 0 : Math.floor(hash(item.seed, 41) * VARIANTS);
  const standing = (t, x, y) => {
    const id = t.kind !== 'tree' ? t.kind : t.pine ? 'pine' : hash(t.seed ?? 0, 43) > .78 ? 'fruitTree' : 'tree';
    const v = t.seed == null ? variant : Math.floor(hash(t.seed, 41) * VARIANTS);
    return { id, variant: v, x, y: y + (FOOT[t.kind] || 0), size: quant((SIZE[id] || 1) * (t.s || 1), .1), yaw: 0, shadow: true,
      opts: id === 'house' ? { roof: v } : null };
  };
  const ribbonFrom = (id, x, y, dx, dy, ext, z) => {
    const g = groundOf(dx / UNIT, dy / UNIT), reach = Math.hypot(...g);
    if (reach < .05) return null;
    return { id, variant, x, y, z, size: 1, yaw: quant(yawOf(g), Math.PI / 90), shadow: false,
      opts: { length: quant(reach + 2 * ext, .2), width: RIBBON[id] }, start: ext };
  };
  switch (item.kind) {
    case 'tree': case 'house': case 'flower': return [standing(item, item.x, item.y)];
    case 'forest': return item.members.map(t => standing(t, item.x + t.x, item.y + t.y));
    case 'village': {
      // Houses that gathered become one bigger building, taller with more houses.
      const floors = Math.min(7, Math.max(3, item.count + 1)), wide = Math.min(4, 2.6 + .3 * (item.count - 3));
      // Which kind of building and wall tone come from the village's own seed.
      const type = BUILDINGS[Math.floor(hash(item.seed ?? 0, 47) * BUILDINGS.length)], tone = Math.floor(hash(item.seed ?? 0, 53) * 4);
      return [{ id: 'building', variant, x: item.x, y: item.y, size: 1.1, yaw: 0, shadow: true, opts: { floors, wide: quant(wide, .1), type, tone } }];
    }
    case 'lake': {
      const points = item.points.map(([dx, dy]) => groundOf(dx / UNIT, dy / UNIT).map(v => quant(v, .1)));
      const reach = Math.max(...item.points.map(([dx, dy]) => Math.hypot(dx, dy))) + 40;
      return [{ id: 'lake', variant, x: item.x, y: item.y + 2, z: -3, size: 1, yaw: 0, shadow: false, opts: { points }, reach }];
    }
    case 'roadnet': case 'streamnet': {
      // One surface for the whole network, so junctions are filleted rather
      // than ribbons stacked. Dead ends run a little past their word.
      const id = item.kind, kind = id === 'roadnet' ? 'road' : 'stream', ext = kind === 'road' ? .4 : .5;
      const segs = item.segs.map(([x0, y0, x1, y1]) => [...groundOf(x0 / UNIT, y0 / UNIT), ...groundOf(x1 / UNIT, y1 / UNIT)].map(v => quant(v, .05)));
      const ends = new Map(), keyOf = (x, z) => x.toFixed(2) + ',' + z.toFixed(2);
      for (const g of segs) for (const k of [keyOf(g[0], g[1]), keyOf(g[2], g[3])]) ends.set(k, (ends.get(k) || 0) + 1);
      for (const g of segs) {
        const L = Math.hypot(g[2] - g[0], g[3] - g[1]) || 1, ux = (g[2] - g[0]) / L, uz = (g[3] - g[1]) / L;
        if (ends.get(keyOf(g[0], g[1])) === 1) { g[0] = quant(g[0] - ux * ext, .05); g[1] = quant(g[1] - uz * ext, .05); }
        if (ends.get(keyOf(g[2], g[3])) === 1) { g[2] = quant(g[2] + ux * ext, .05); g[3] = quant(g[3] + uz * ext, .05); }
      }
      // Big networks are cut into screen tiles drawn from the same model; a
      // tile edge draws no line, so the pieces join without a seam.
      const proj = (x, z) => [x * RIGHT[0] + z * RIGHT[2], x * UP[0] + z * UP[2]], pts = segs.flatMap(g => [proj(g[0], g[1]), proj(g[2], g[3])]), pad = RIBBON[kind] / 2 + .8;
      const X0 = Math.min(...pts.map(q => q[0])) - pad, X1 = Math.max(...pts.map(q => q[0])) + pad, U0 = Math.min(...pts.map(q => q[1])) - pad, U1 = Math.max(...pts.map(q => q[1])) + pad;
      const nx = Math.ceil((X1 - X0) / TILE), nu = Math.ceil((U1 - U0) / TILE), out = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < nu; j++) {
        const crop = nx * nu === 1 ? null : [X0 + i * TILE, Math.min(X1, X0 + (i + 1) * TILE), U0 + j * TILE, Math.min(U1, U0 + (j + 1) * TILE)];
        if (crop && !segs.some(g => near(g, crop, pad, proj))) continue;
        out.push({ id, variant, x: item.x, y: item.y, z: item.z, size: 1, yaw: 0, shadow: false, opts: { segs, width: RIBBON[kind] }, crop,
          reach: Math.hypot(Math.max(-X0, X1), Math.max(-U0, U1)) * UNIT });
      }
      return out;
    }
    case 'lamp': case 'signpost': return [{ id: item.kind, variant, x: item.x, y: item.y, size: SIZE[item.kind], yaw: 0, shadow: true }];
    case 'pond': case 'stones': return [{ id: item.kind, variant, x: item.x, y: item.y + 2, size: SIZE[item.kind], yaw: 0, shadow: true }];
    case 'bridge': return [{ id: 'bridge', variant, x: item.x, y: item.y, size: 1, yaw: quant(yawOf(groundOf(Math.cos(item.ang), Math.sin(item.ang))), Math.PI / 36), shadow: true }];
    case 'tape': {
      // A ribbon from one word to the next, a little past both so joints overlap.
      const r = ribbonFrom(item.tape === 'water' ? 'stream' : 'road', item.x, item.y, item.dx, item.dy, item.tape === 'water' ? .5 : .4, item.z);
      return r ? [r] : [];
    }
  }
  return [];
}
// Whether a segment's projection comes within `pad` of a tile.
function near([x0, z0, x1, z1], [a, b, c, d], pad, proj) {
  for (let t = 0; t <= 1; t += 1 / 16) {
    const [x, u] = proj(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
    if (x > a - pad && x < b + pad && u > c - pad && u < d + pad) return true;
  }
  return false;
}
export const modelKey = p => p.id + '|' + p.variant + '|' + (p.opts ? JSON.stringify(p.opts) : '');
export const keyOf = p => [modelKey(p), p.size, p.yaw.toFixed(3), p.crop ? p.crop.map(v => v.toFixed(2)).join(',') : ''].join('|');

/**
 * Every placement of a scene, back to front. Flat things (lakes, streams,
 * roads) first; then by ground line. At equal depth (the same screen row) the
 * isometric camera sees two neighbours split equally along x and z, and a
 * house's footprint is wider than deep, so they part along z first: the right
 * one is nearer and is drawn last.
 */
export function orderedPlacements(items) {
  const out = [];
  for (const item of items) for (const p of placements(item)) { p.alpha = item.alpha; p.z ??= 0; out.push(p); }
  return out.sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
}

export function createThingLayer(canvas, { renderer, onPending } = {}) {
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  let signature = '', list = [], version = 0, rendered = 0;
  const sprite = (p, scale, budget) => {
    const id = keyOf(p) + '@' + scale; let hit = cache.get(id);
    if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
    if (performance.now() > budget) return null;
    hit = renderer?.render(p, UNIT * scale, scale); if (!hit) return null;
    rendered++; cache.set(id, hit);
    if (cache.size > MAX_SPRITES) cache.delete(cache.keys().next().value);
    return hit;
  };
  return {
    pending: false,
    get available() { return renderer?.available !== false; },
    /** Swap how things are drawn (a new style); every sprite is drawn again. */
    setRenderer(next) { renderer = next; cache.clear(); signature = ''; },
    get rendered() { return rendered; },
    setItems(next) { list = orderedPlacements(next); version++; signature = ''; },
    clear() { if (signature === 'clear') return; signature = 'clear'; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
    /** camera in cells; cursor in viewport CSS px (or null); pixel size of the field canvas. */
    draw({ world, camera, zoom, width, height, pixelWidth, pixelHeight, dpr, cursor }) {
      const sig = [version, camera.x, camera.y, zoom, width, height, pixelWidth, pixelHeight, cursor?.x, cursor?.y].join(':');
      if (sig === signature && !this.pending) return;
      signature = sig; this.pending = false;
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, pixelWidth, pixelHeight); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!list.length || !world || !renderer || renderer.available === false) return;
      const need = zoom * Math.min(dpr, 3), scale = SCALES.find(s => s >= need - 1e-6) || SCALES[SCALES.length - 1];
      const W = world.width * CELL.width, H = world.height * CELL.height, cx = camera.x * CELL.width, cy = camera.y * CELL.height;
      const viewW = width / zoom, viewH = height / zoom, budget = performance.now() + BUDGET_MS;
      for (const p of list) {
        if (!(p.alpha > .02)) continue;
        ctx.globalAlpha = Math.min(1, p.alpha);
        const mx = Math.max(160, p.reach || 0), my = Math.max(160, p.reach || 0);
        for (const Y of visibleInstances(p.y, H, cy - my, cy + viewH + my)) for (const X of visibleInstances(p.x, W, cx - mx, cx + viewW + mx)) {
          if (p.crop) { // a tile knows where it lands before it is drawn
            const tx = (X - cx) * zoom + p.crop[0] * UNIT * zoom, ty = (Y - cy) * zoom - p.crop[3] * UNIT * zoom;
            if (tx > width || ty > height || tx + (p.crop[1] - p.crop[0]) * UNIT * zoom < 0 || ty + (p.crop[3] - p.crop[2]) * UNIT * zoom < 0) continue;
          }
          const sp = sprite(p, scale, budget);
          if (!sp) { this.pending = renderer.available !== false; continue; }
          const k = zoom * UNIT / sp.ppu, sx = (X - cx) * zoom - sp.ox * k, sy = (Y - cy) * zoom - sp.oy * k, w = sp.canvas.width * k, h = sp.canvas.height * k;
          if (sx > width || sy > height || sx + w < 0 || sy + h < 0) continue;
          ctx.drawImage(sp.canvas, sx, sy, w, h);
        }
      }
      ctx.globalAlpha = 1;
      // Things step aside around your own cursor so you can always see what you write.
      if (cursor) {
        const rg = ctx.createRadialGradient(cursor.x, cursor.y, 12 * zoom, cursor.x, cursor.y, 58 * zoom);
        rg.addColorStop(0, 'rgba(0,0,0,.8)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = rg; ctx.fillRect(0, 0, width, height); ctx.globalCompositeOperation = 'source-over';
      }
      if (this.pending) onPending?.();
    },
  };
}
