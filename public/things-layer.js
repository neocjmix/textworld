// Keyword things on the real map, independent of how they are drawn: which
// models a scene places where (in world px), their back-to-front order for
// the isometric camera, and a sprite cache that blits onto one multiply
// canvas over the field. A renderer (things-render-3d.js or
// things-render-2d.js) turns one placement into a sprite, once.
import { visibleInstances } from './paint-damage.js';
import { CELL, hash } from './things-scene.js';
import { UNIT, RIGHT, UP, groundOf, yawOf, project } from './things-style.js';

export { UNIT };
// Small things are drawn a little larger than life so they read beside text.
const SIZE = { flower: 1.8, house: 1.15, stones: 1.4, pond: 1.1, pine: .95, lamp: 1.25, signpost: 1.3, well: 1.1, mountain: 1.1, rock: 1.3, grass: 1.3, field: 1.3, person: 1.6, bench: 1.3, car: 1.4, boat: 1.1, cloud: 1.2, bird: 1 };
// Where a standing thing's ground sits relative to the scene's anchor (px).
const FOOT = { tree: 1, house: 5, flower: -1 };
// Ribbons are wider on the map than in the lab so they read under a line of text.
const RIBBON = { stream: 1.25, road: 1 };
const BUILDINGS = ['apartment', 'shops', 'tower', 'hall'], TILE = 12;
// A building is as wide as its word (front width in model units per text column), within limits.
const PER_COLUMN = { apartment: 1, shops: 1.05, tower: .85, hall: 1.1 }, FLOORS = { apartment: [3, 2], shops: [2, 1], tower: [4, 3], hall: [2, 1] };
// The lattice guide: shown within GUIDE_NEAR px of paved cells, GUIDE_R cells around the cursor.
const GUIDE_NEAR = 80, GUIDE_R = 3.2;
const VARIANTS = 4, SCALES = [1, 1.5, 2, 3, 4], MAX_SPRITES = 480, BUDGET_MS = 10;
// The big canvas reaches MARGIN CSS px past each edge, so a camera move within
// it is a translation; the cursor's patch covers PATCH px (x zoom) around it,
// past the step-aside (58) and the lattice guide.
const MARGIN = 64, PATCH = 120;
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
    case 'tree': case 'house': case 'flower': case 'mountain': case 'rock': case 'grass': case 'field': case 'person': case 'bench': case 'cloud': case 'bird':
      return [{ ...standing(item, item.x, item.y), shadow: item.kind !== 'cloud' && item.kind !== 'bird' }];
    case 'fence': return [{ id: 'fence', variant, x: item.x, y: item.y, size: 1, yaw: 0, shadow: true, opts: { length: item.length ?? 2.2 } }];
    case 'car': case 'boat': {
      // Turned to run along the road or the water under it.
      const g = groundOf(Math.cos(item.ang ?? 0), Math.sin(item.ang ?? 0));
      return [{ id: item.kind, variant, x: item.x, y: item.y, size: SIZE[item.kind], yaw: quant(yawOf(g), Math.PI / 18), shadow: item.kind === 'car', opts: item.kind === 'boat' ? { alone: !!item.alone } : null }];
    }
    case 'forest': return item.members.map(t => standing(t, item.x + t.x, item.y + t.y));
    case 'village': {
      // A city block: the pavement under its words (see buildScene), and one
      // building standing on each word, as wide as the word.
      const out = item.cells ? paved(item, 'block', -.5) : [], seed = item.seed ?? 0, many = (item.count ?? 0) >= 6;
      for (const [dx, dy, type0, span = 2, ink] of item.members ?? [[0, 0]]) {
        const h = k => hash(seed + Math.round(dx) * 131 + Math.round(dy) * 37, k);
        const type = type0 ?? BUILDINGS[Math.floor(h(11) * BUILDINGS.length)], [f0, fr] = FLOORS[type];
        const floors = Math.min(7, f0 + Math.floor(h(17) * (fr + 1)) + (many ? 1 : 0));
        const wide = quant(Math.min(3.6, Math.max(1.6, span * PER_COLUMN[type])), .1);
        out.push({ id: 'building', variant: 0, x: item.x + dx, y: item.y + dy + 2, size: 1, yaw: 0, shadow: true, ink: ink || undefined,
          // Tone only changes part colours, which line art barely shows (mean pixel
          // difference under 0.1 of 255), so every building shares one: more reuse.
          opts: { floors, wide, type, tone: 0 } });
      }
      return out;
    }
    case 'lake': {
      if (item.cells) return paved(item, 'water', -3);
      const points = item.points.map(([dx, dy]) => groundOf(dx / UNIT, dy / UNIT).map(v => quant(v, .1)));
      const reach = Math.max(...item.points.map(([dx, dy]) => Math.hypot(dx, dy))) + 40;
      return [{ id: 'lake', variant, x: item.x, y: item.y + 2, z: -3, size: 1, yaw: 0, shadow: false, opts: { points }, reach }];
    }
    case 'roadnet': case 'streamnet': if (item.cells) return paved(item, item.kind === 'roadnet' ? 'road' : 'water', item.z);
    {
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
        // A tile builds only the segments that can reach it: far ones add
        // nothing to the soft-min field, and the whole network is too slow.
        const mine = crop ? segs.filter(g => near(g, crop, pad + 1.5, proj)) : segs;
        out.push({ id, variant, x: item.x, y: item.y, z: item.z, size: 1, yaw: 0, shadow: false, opts: { segs: mine, width: RIBBON[kind] }, crop,
          reach: Math.hypot(Math.max(-X0, X1), Math.max(-U0, U1)) * UNIT });
      }
      return out;
    }
    case 'lamp': case 'signpost': case 'well': return [{ id: item.kind, variant, x: item.x, y: item.y, size: SIZE[item.kind], yaw: 0, shadow: true }];
    case 'pond': case 'stones': return [{ id: item.kind, variant, x: item.x, y: item.y + 2, size: SIZE[item.kind], yaw: 0, shadow: true }];
    case 'bridge': {
      // Long enough on screen (about 3.4 units) whichever way the road runs.
      const g = groundOf(Math.cos(item.ang), Math.sin(item.ang)), n = Math.hypot(...g) || 1, size = 1.3;
      const shown = Math.hypot(g[0] / n * RIGHT[0] + g[1] / n * RIGHT[2], g[0] / n * UP[0] + g[1] / n * UP[2]);
      const span = quant(Math.min(3, Math.max(1.4, 3.4 / shown / 2 / size)), .2);
      return [{ id: 'bridge', variant, x: item.x, y: item.y, size, yaw: quant(yawOf(g), Math.PI / 36), shadow: true, opts: { span } }];
    }
    case 'tape': {
      // A ribbon from one word to the next, a little past both so joints overlap.
      const r = ribbonFrom(item.tape === 'water' ? 'stream' : 'road', item.x, item.y, item.dx, item.dy, item.tape === 'water' ? .5 : .4, item.z);
      return r ? [r] : [];
    }
  }
  return [];
}
// Paved ground: one square per lattice cell, drawn as one rounded shape
// (things-ground.js), cut into screen tiles when large.
function paved(item, kind, z) {
  const size = item.step, out = [];
  const screen = ([gx, gz]) => [gx * RIGHT[0] + gz * RIGHT[2], -(gx * UP[0] + gz * UP[2])];
  const pts = item.cells.map(screen), pad = size * .75 + .5;
  const X0 = Math.min(...pts.map(q => q[0])) - pad, X1 = Math.max(...pts.map(q => q[0])) + pad, V0 = Math.min(...pts.map(q => q[1])) - pad, V1 = Math.max(...pts.map(q => q[1])) + pad;
  const nx = Math.ceil((X1 - X0) / TILE), nu = Math.ceil((V1 - V0) / TILE);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nu; j++) {
    const crop = nx * nu === 1 ? null : [X0 + i * TILE, Math.min(X1, X0 + (i + 1) * TILE), -Math.min(V1, V0 + (j + 1) * TILE), -(V0 + j * TILE)];
    // A cell a little outside the tile still shapes its rounded corners.
    const mine = crop ? item.cells.filter((c, k) => pts[k][0] > crop[0] - pad - size && pts[k][0] < crop[1] + pad + size && -pts[k][1] > crop[2] - pad - size && -pts[k][1] < crop[3] + pad + size) : item.cells;
    if (!mine.length) continue;
    out.push({ id: 'tiles', variant: 0, x: item.x, y: item.y, z, size: 1, yaw: 0, shadow: false, opts: { cells: mine, size, kind }, crop, ground: true,
      reach: Math.hypot(Math.max(-X0, X1), Math.max(-V0, V1)) * UNIT });
  }
  return out;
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
export const keyOf = p => [modelKey(p), p.size, p.yaw.toFixed(3), p.crop ? p.crop.map(v => v.toFixed(2)).join(',') : '', p.ink || ''].join('|');

/**
 * Every placement of a scene, back to front. Flat things (lakes, streams,
 * roads) first; then by ground line. At equal depth (the same screen row) the
 * isometric camera sees two neighbours split equally along x and z, and a
 * house's footprint is wider than deep, so they part along z first: the right
 * one is nearer and is drawn last.
 */
export function orderedPlacements(items) {
  const out = [];
  for (const item of items) for (const p of placements(item)) { p.alpha = item.alpha; p.z ??= 0; p.ink ??= item.ink || undefined; out.push(p); }
  return out.sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
}

const BLACK = [0, 0, 0];
/** A renderer's answer for a sprite being made elsewhere: it will say when (subscribe). */
export const WAITING = Object.freeze({ wait: true });
/**
 * Line art drawn in black over white, recoloured: screen with the line colour
 * turns black into it and keeps white white (1 - (1 - g)(1 - c)); the
 * sprite's own alpha is then put back.
 */
export function tint(sp, rgb) {
  const c = document.createElement('canvas'); c.width = sp.canvas.width; c.height = sp.canvas.height;
  const g = c.getContext('2d');
  g.drawImage(sp.canvas, 0, 0);
  g.globalCompositeOperation = 'screen'; g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(sp.canvas, 0, 0);
  return { ...sp, canvas: c };
}

export function createThingLayer(canvas, { renderer, onPending, store = null, patch = null } = {}) {
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  let signature = '', list = [], version = 0, rendered = 0, restored = 0, paving = [], step = 0;
  const recall = id => { const hit = cache.get(id); if (hit) { cache.delete(id); cache.set(id, hit); } return hit; };
  const remember = (id, hit) => { cache.set(id, hit); if (cache.size > MAX_SPRITES) cache.delete(cache.keys().next().value); return hit; };
  // A sprite is drawn once with black lines; each word colour is a cheap tint
  // of it, so the same building written by two people is rendered once.
  // Sprites being read back from the store between visits (things-store.js).
  const loading = new Set();
  const sprite = (p, scale, budget) => {
    const rgb = renderer?.colour?.(p), base = keyOf({ ...p, ink: undefined }) + '@' + scale, id = rgb ? base + '|' + rgb.join(',') : keyOf(p) + '@' + scale;
    const hit = recall(id); if (hit) return hit;
    let plain = rgb ? recall(base) : null;
    if (!plain) {
      // Ground is cheaper to draw than to read back; models are stored.
      const kept = rgb && store && !p.ground && store.has(base);
      if (kept) {
        if (!loading.has(base)) {
          loading.add(base);
          store.get(base).then(sp => { loading.delete(base); if (sp) { remember(base, sp); restored++; } layer.pending = true; onPending?.(); });
        }
        return WAITING;
      }
      if (performance.now() > budget) return null;
      plain = renderer?.render(p, UNIT * scale, scale, rgb ? BLACK : undefined); if (!plain || plain.wait) return plain;
      rendered++;
      if (!rgb) return remember(id, plain);
      remember(base, plain);
      if (store && !p.ground) store.put(base, plain);
    }
    return remember(id, tint(plain, rgb));
  };
  let unlisten = null;
  const listen = () => { unlisten?.(); unlisten = renderer?.subscribe?.(() => { layer.pending = true; onPending?.(); }) ?? null; };
  let ref = null, patchSig = '';
  const hole = canvas.parentElement && canvas.parentElement.classList?.contains('things-hole') ? canvas.parentElement : null;
  // Draws what lies in the viewport rectangle [x0, x0 + w] x [y0, y0 + h] (CSS px)
  // into g: things, then (around a cursor) their step-aside, then the ground
  // beneath. Returns whether a sprite is still to come.
  const paint = (g, { x0, y0, w, h, dpr, zoom, W, H, camX, camY, budget, cursor = null, clip = 0, guide = false }) => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    g.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
    if (clip) { g.save(); g.beginPath(); g.arc(cursor.x, cursor.y, clip, 0, Math.PI * 2); g.clip(); }
    const need = zoom * Math.min(dpr, 3), scale = SCALES.find(s => s >= need - 1e-6) || SCALES[SCALES.length - 1];
    const cx = camX, cy = camY, viewW = w / zoom, viewH = h / zoom, wx0 = cx + x0 / zoom, wy0 = cy + y0 / zoom;
    let again = false;
    const blit = p => {
      g.globalAlpha = Math.min(1, p.alpha);
      const mx = Math.max(160, p.reach || 0), my = Math.max(160, p.reach || 0);
      for (const Y of visibleInstances(p.y, H, wy0 - my, wy0 + viewH + my)) for (const X of visibleInstances(p.x, W, wx0 - mx, wx0 + viewW + mx)) {
        if (p.crop) { // a tile knows where it lands before it is drawn
          const tx = (X - cx) * zoom + p.crop[0] * UNIT * zoom, ty = (Y - cy) * zoom - p.crop[3] * UNIT * zoom;
          if (tx > x0 + w || ty > y0 + h || tx + (p.crop[1] - p.crop[0]) * UNIT * zoom < x0 || ty + (p.crop[3] - p.crop[2]) * UNIT * zoom < y0) continue;
        }
        const sp = sprite(p, scale, budget);
        // Out of time this frame: ask for another. Being made elsewhere: it calls back.
        if (!sp) { again = true; continue; }
        if (sp.wait) { layer.pending = true; continue; }
        const k = zoom * UNIT / sp.ppu, sx = (X - cx) * zoom - sp.ox * k, sy = (Y - cy) * zoom - sp.oy * k, sw = sp.canvas.width * k, sh = sp.canvas.height * k;
        if (sx > x0 + w || sy > y0 + h || sx + sw < x0 || sy + sh < y0) continue;
        g.drawImage(sp.canvas, sx, sy, sw, sh);
      }
    };
    const shown = list.filter(p => p.alpha > .02), ground = shown.filter(p => p.ground);
    for (const p of shown) if (!p.ground) blit(p);
    g.globalAlpha = 1;
    // Things step aside around your own cursor so you can always see what you
    // write. The flat ground stays: it hides no text and is what you aim at.
    if (cursor) {
      const R = 58 * zoom, rg = g.createRadialGradient(cursor.x, cursor.y, 12 * zoom, cursor.x, cursor.y, R);
      rg.addColorStop(0, 'rgba(0,0,0,.8)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = rg; g.fillRect(cursor.x - R, cursor.y - R, 2 * R, 2 * R);
    }
    // The ground goes under what is already drawn, front to back.
    g.globalCompositeOperation = 'destination-over';
    for (let k = ground.length - 1; k >= 0; k--) blit(ground[k]);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    if (guide && cursor) layer.guide(g, { W, H, cx, cy, zoom, cursor });
    if (clip) g.restore();
    return again;
  };
  const layer = {
    pending: false,
    /** Whether the lattice guide shows near paved ground (an option, off by default). */
    showGuide: false,
    get available() { return renderer?.available !== false; },
    /** Swap how things are drawn (a new style); every sprite is drawn again. */
    setRenderer(next) { renderer = next; cache.clear(); signature = ''; patchSig = ''; listen(); },
    get rendered() { return rendered; },
    /** Sprites read back from the store instead of rendered. */
    get restored() { return restored; },
    setItems(next) {
      list = orderedPlacements(next); version++; signature = ''; patchSig = '';
      // Where paved cells lie (world px), so the lattice guide shows up near them.
      paving = []; step = 0;
      for (const item of next) if (item.cells) { step = item.step; for (const [gx, gz] of item.cells) { const [sx, sy] = project(gx, 0, gz); paving.push(item.x + sx * UNIT, item.y + sy * UNIT); } }
    },
    clear() {
      if (signature === 'clear') return; signature = 'clear'; patchSig = '';
      for (const c of [canvas, patch]) if (c) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); }
      if (hole) hole.style.maskImage = hole.style.webkitMaskImage = '';
    },
    /**
     * camera in cells; cursor in viewport CSS px (or null).
     * The big canvas holds every thing and the ground for the view plus a
     * margin, drawn for one camera; while the camera moves within the margin it
     * is only translated (no painting). Around your own cursor, where things
     * step aside so you can see what you write, a small canvas is drawn every
     * frame and the big one has a hole: the step-aside follows the cursor
     * exactly and only that small patch is painted per frame.
     */
    draw({ world, camera, zoom, width, height, dpr, cursor }) {
      if (!list.length || !world || !renderer || renderer.available === false) { this.clear(); return; }
      const W = world.width * CELL.width, H = world.height * CELL.height, camX = camera.x * CELL.width, camY = camera.y * CELL.height;
      const wrapD = (d, span) => d - span * Math.round(d / span);
      // Without a hole to cut (the lab), one canvas for the view, cursor and all.
      const margin = hole && patch ? MARGIN : 0;
      const content = [version, zoom, width, height, dpr, world.width, world.height, ...(margin ? [] : [camX, camY, cursor?.x, cursor?.y, this.showGuide])].join(':');
      let ox = ref ? wrapD(camX - ref[0], W) * zoom : Infinity, oy = ref ? wrapD(camY - ref[1], H) * zoom : Infinity;
      let again = false;
      const budget = performance.now() + BUDGET_MS;
      if (content !== signature || this.pending || Math.abs(ox) > margin || Math.abs(oy) > margin) {
        signature = content; this.pending = false; ref = [camX, camY]; ox = 0; oy = 0;
        const bw = width + 2 * margin, bh = height + 2 * margin, pw = Math.round(bw * dpr), ph = Math.round(bh * dpr);
        if (canvas.width !== pw) canvas.width = pw;
        if (canvas.height !== ph) canvas.height = ph;
        const st = canvas.style, size = [`${-margin}px`, `${-margin}px`, `${bw}px`, `${bh}px`];
        if (margin && st.width !== size[2]) Object.assign(st, { left: size[0], top: size[1], width: size[2], height: size[3] });
        again = paint(canvas.getContext('2d'), { x0: -margin, y0: -margin, w: bw, h: bh, dpr, zoom, W, H, camX, camY, budget,
          ...(margin ? {} : { cursor, guide: this.showGuide }) }) || again;
        patchSig = '';
      }
      if (!margin) { if (again) { this.pending = renderer.available !== false; onPending?.(); } return; }
      // Device-pixel steps keep the translated copy as sharp as a fresh one.
      const tx = Math.round(-ox * dpr) / dpr, ty = Math.round(-oy * dpr) / dpr, transform = `translate3d(${tx}px, ${ty}px, 0)`;
      if (canvas.style.transform !== transform) canvas.style.transform = transform;
      if (patch && hole) {
        const R = PATCH * zoom, sig = cursor ? [signature, ref, camX, camY, cursor.x, cursor.y, this.showGuide].join(':') : 'none';
        if (sig !== patchSig) {
          patchSig = sig;
          const g = patch.getContext('2d');
          if (!cursor) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, patch.width, patch.height); hole.style.maskImage = hole.style.webkitMaskImage = ''; patch.style.display = 'none'; }
          else {
            const side = 2 * R, px = Math.round(side * dpr);
            if (patch.width !== px) { patch.width = px; patch.height = px; }
            Object.assign(patch.style, { display: 'block', left: `${cursor.x - R}px`, top: `${cursor.y - R}px`, width: `${side}px`, height: `${side}px` });
            const mask = `radial-gradient(circle at ${cursor.x}px ${cursor.y}px, transparent ${R - .75}px, #000 ${R + .25}px)`;
            if (hole.style.maskImage !== mask) hole.style.maskImage = hole.style.webkitMaskImage = mask;
            again = paint(g, { x0: cursor.x - R, y0: cursor.y - R, w: side, h: side, dpr, zoom, W, H, camX, camY, budget, cursor, clip: R, guide: this.showGuide }) || again;
          }
        }
      }
      if (again) { this.pending = renderer.available !== false; onPending?.(); }
    },
    /**
     * Near paved ground, the half-lot lattice shows faintly around the cursor,
     * the cell under it a little stronger: words pave the cells their text
     * covers, so this is where the next word will land.
     */
    guide(g, { W, H, cx, cy, zoom, cursor }) {
      if (!step || !paving.length) return false;
      const wx = cx + cursor.x / zoom, wy = cy + cursor.y / zoom, wrapD = (d, span) => d - span * Math.round(d / span);
      let close = false;
      for (let k = 0; k < paving.length && !close; k += 2) close = Math.hypot(wrapD(paving[k] - wx, W), wrapD(paving[k + 1] - wy, H)) < GUIDE_NEAR;
      if (!close) return false;
      const [gx, gz] = groundOf(wx / UNIT, wy / UNIT), ci = Math.round(gx / step), cj = Math.round(gz / step), h = step / 2;
      const at = (x, z) => { const [sx, sy] = project(x, 0, z); return [(wx + wrapD(sx * UNIT - wx, W) - cx) * zoom, (wy + wrapD(sy * UNIT - wy, H) - cy) * zoom]; };
      g.save(); g.lineWidth = 1; g.lineJoin = 'round';
      for (let i = ci - GUIDE_R; i <= ci + GUIDE_R; i++) for (let j = cj - GUIDE_R; j <= cj + GUIDE_R; j++) {
        const d = Math.hypot(i - gx / step, j - gz / step);
        if (d > GUIDE_R) continue;
        const x = i * step, z = j * step, here = i === ci && j === cj;
        g.strokeStyle = `rgba(40,40,40,${(here ? .5 : .22 * (1 - d / GUIDE_R)).toFixed(3)})`;
        g.beginPath(); g.moveTo(...at(x - h, z - h)); g.lineTo(...at(x + h, z - h)); g.lineTo(...at(x + h, z + h)); g.lineTo(...at(x - h, z + h)); g.closePath(); g.stroke();
      }
      g.restore();
      return true;
    },
  };
  listen();
  return layer;
}
