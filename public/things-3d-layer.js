// Keyword things on the real map, drawn as the 3D models of things-3d.js in
// the owner's chosen shading (F 확정안). Each model is rendered once, on one
// offscreen WebGL context, from the fixed sticker angle into a cached 2D
// sprite; camera frames only blit sprites. Nothing sits under a thing: no
// paper, no tape. One multiply canvas over the field, so a thing shows its
// own colours on the paper and the text under it still reads.
import { visibleInstances } from './paint-damage.js';
import { CELL, hash } from './things-scene.js';
import { THREE, KINDS, PRESETS, createToonMaterial } from './things-3d.js';

// Map pixels per model unit at zoom 1: a tree is about 1.5 lines of text.
export const UNIT = 11;
const ELEVATION = 32 * Math.PI / 180, AZIMUTH = -24 * Math.PI / 180;
const SETTINGS = PRESETS.chosen;
// Small things are drawn a little larger than life so they read beside text.
const SIZE = { flower: 1.8, house: 1.15, stones: 1.4, pond: 1.1, pine: .95 };
// Where a standing thing's ground sits relative to the scene's anchor (px).
const FOOT = { tree: 1, house: 5, flower: -1 };
// Ribbons are wider on the map than in the lab so they read under a line of text.
const RIBBON = { stream: 1.25, road: 1 };
const VARIANTS = 4, SCALES = [1, 1.5, 2, 3, 4], MAX_SPRITES = 320, MAX_MODELS = 48, BUDGET_MS = 10;

const DIR = new THREE.Vector3(Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(AZIMUTH) * Math.cos(ELEVATION));
const RIGHT = new THREE.Vector3(Math.cos(AZIMUTH), 0, -Math.sin(AZIMUTH));
const UP = new THREE.Vector3().crossVectors(DIR, RIGHT);

/** Ground direction (model units, x/z) whose projection is the screen offset (sx right, sy down). */
export function groundOf(sx, sy) {
  const p = sy / Math.sin(ELEVATION);
  return [sx * Math.cos(AZIMUTH) + p * Math.sin(AZIMUTH), -sx * Math.sin(AZIMUTH) + p * Math.cos(AZIMUTH)];
}
/** Screen offset (right, down) of a ground point, in model units: the inverse of groundOf. */
export function screenOf(x, z) {
  const P = new THREE.Vector3(x, 0, z);
  return [P.dot(RIGHT), -P.dot(UP)];
}
const yawOf = ([gx, gz]) => Math.atan2(-gz, gx);
const quant = (v, step) => Math.round(v / step) * step;

/** What one scene item draws: a list of model placements in world px. */
export function placements(item) {
  const variant = item.seed == null ? 0 : Math.floor(hash(item.seed, 41) * VARIANTS);
  const standing = (t, x, y) => {
    const id = t.kind !== 'tree' ? t.kind : t.pine ? 'pine' : hash(t.seed ?? 0, 43) > .78 ? 'fruitTree' : 'tree';
    return { id, variant: t.seed == null ? variant : Math.floor(hash(t.seed, 41) * VARIANTS), x, y: y + (FOOT[t.kind] || 0),
      size: quant((SIZE[id] || 1) * (t.s || 1), .1), yaw: 0, shadow: true };
  };
  switch (item.kind) {
    case 'tree': case 'house': case 'flower': return [standing(item, item.x, item.y)];
    case 'forest': return item.members.map(t => standing(t, item.x + t.x, item.y + t.y));
    case 'pond': case 'stones': return [{ id: item.kind, variant, x: item.x, y: item.y + 2, size: SIZE[item.kind], yaw: 0, shadow: true }];
    case 'bridge': return [{ id: 'bridge', variant, x: item.x, y: item.y, size: 1, yaw: quant(yawOf(groundOf(Math.cos(item.ang), Math.sin(item.ang))), Math.PI / 36), shadow: true }];
    case 'tape': {
      // A ribbon from one word to the next, a little past both so joints overlap.
      const g = groundOf(item.dx / UNIT, item.dy / UNIT), reach = Math.hypot(...g), ext = item.tape === 'water' ? .5 : .4;
      if (reach < .05) return [];
      return [{ id: item.tape === 'water' ? 'stream' : 'road', variant, x: item.x, y: item.y, size: 1, yaw: quant(yawOf(g), Math.PI / 90),
        length: quant(reach + 2 * ext, .2), start: ext, shadow: false }];
    }
  }
  return [];
}
const keyOf = p => [p.id, p.variant, p.size, p.yaw.toFixed(3), p.length ?? '', p.start ?? ''].join('|');

let gl = null, glFailed = false, material = null, shadowMaterial = null;
function renderer() {
  if (gl || glFailed) return gl;
  try {
    gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    gl.setClearColor(0x000000, 0); gl.setPixelRatio(1);
    gl.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); });
    material = createToonMaterial(); material.apply(SETTINGS);
    const yaw = (SETTINGS.lightYaw ?? -23) * Math.PI / 180;
    material.uniforms.uView.value.copy(DIR);
    material.uniforms.uLight.value.set(Math.sin(yaw) * .75, .85, Math.cos(yaw) * .75).normalize();
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.55)'); grad.addColorStop(.55, 'rgba(0,0,0,.28)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    shadowMaterial = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color(SETTINGS.shadow).multiplyScalar(.55), transparent: true, depthWrite: false });
  } catch { gl = null; glFailed = true; }
  return gl;
}

// Built models, least recently used first; geometry is freed when it falls out.
const models = new Map();
function model(p) {
  const key = [p.id, p.variant, p.length ?? ''].join('|');
  let hit = models.get(key);
  if (hit) { models.delete(key); models.set(key, hit); return hit; }
  const seed = 101 + p.variant * 977 + (p.id.length * 31);
  const built = KINDS[p.id].make(seed, p.length, RIBBON[p.id]);
  // Ribbons start at their first word: shift so x=0 is that word.
  if (p.length) built.geometry.translate(p.length / 2 - p.start, 0, 0), built.geometry.computeBoundingBox(), built.geometry.computeBoundingSphere();
  if (!built.geometry.boundingBox) built.geometry.computeBoundingBox();
  hit = built; models.set(key, hit);
  if (models.size > MAX_MODELS) { const [old, value] = models.entries().next().value; models.delete(old); value.geometry.dispose(); }
  return hit;
}

const unitPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
/** Renders one placement to a 2D canvas at `ppu` pixels per model unit. */
function renderSprite(p, ppu) {
  const r = renderer(); if (!r) return null;
  const { geometry, shadow } = model(p), k = p.size;
  const group = new THREE.Group(), mesh = new THREE.Mesh(geometry, material);
  group.add(mesh);
  const box = geometry.boundingBox, pts = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
  if (p.shadow && shadow) {
    const plate = new THREE.Mesh(unitPlane, shadowMaterial);
    plate.scale.set(shadow[0] * 2.4, 1, shadow[1] * 2.4); plate.position.y = .005; plate.renderOrder = -1;
    group.add(plate);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push(new THREE.Vector3(sx * shadow[0] * 1.2, 0, sz * shadow[1] * 1.2));
  }
  group.rotation.y = p.yaw; group.scale.setScalar(k); group.updateMatrixWorld(true);
  let x0 = Infinity, x1 = -Infinity, u0 = Infinity, u1 = -Infinity;
  for (const q of pts) { q.applyMatrix4(group.matrixWorld); const x = q.dot(RIGHT), u = q.dot(UP); x0 = Math.min(x0, x); x1 = Math.max(x1, x); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  const pad = 2 / ppu; x0 -= pad; x1 += pad; u0 -= pad; u1 += pad;
  const width = Math.max(1, Math.ceil((x1 - x0) * ppu)), height = Math.max(1, Math.ceil((u1 - u0) * ppu));
  x1 = x0 + width / ppu; u0 = u1 - height / ppu;
  const cam = new THREE.OrthographicCamera(x0, x1, u1, u0, .1, 200);
  cam.position.copy(DIR).multiplyScalar(60); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const scene = new THREE.Scene(); scene.add(group);
  r.setSize(width, height, false);
  r.render(scene, cam);
  const out = document.createElement('canvas'); out.width = width; out.height = height;
  out.getContext('2d').drawImage(r.domElement, 0, 0);
  return { canvas: out, ox: -x0 * ppu, oy: u1 * ppu, ppu };
}

export function createThingLayer(canvas, { onPending } = {}) {
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  let signature = '', items = [], version = 0, plans = new WeakMap(), rendered = 0;
  const sprite = (p, scale, budget) => {
    const id = keyOf(p) + '@' + scale; let hit = cache.get(id);
    if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
    if (performance.now() > budget) return null;
    hit = renderSprite(p, UNIT * scale); if (!hit) return null;
    rendered++; cache.set(id, hit);
    if (cache.size > MAX_SPRITES) cache.delete(cache.keys().next().value);
    return hit;
  };
  const plan = item => { let list = plans.get(item); if (!list) { list = placements(item); plans.set(item, list); } return list; };
  return {
    pending: false,
    get available() { return !glFailed; },
    get rendered() { return rendered; },
    setItems(next) { items = next; version++; signature = ''; },
    clear() { if (signature === 'clear') return; signature = 'clear'; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
    /** camera in cells; cursor in viewport CSS px (or null); pixel size of the field canvas. */
    draw({ world, camera, zoom, width, height, pixelWidth, pixelHeight, dpr, cursor }) {
      const sig = [version, camera.x, camera.y, zoom, width, height, pixelWidth, pixelHeight, cursor?.x, cursor?.y].join(':');
      if (sig === signature && !this.pending) return;
      signature = sig; this.pending = false;
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, pixelWidth, pixelHeight); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!items.length || !world || glFailed) return;
      const need = zoom * Math.min(dpr, 3), scale = SCALES.find(s => s >= need - 1e-6) || SCALES[SCALES.length - 1];
      const W = world.width * CELL.width, H = world.height * CELL.height, cx = camera.x * CELL.width, cy = camera.y * CELL.height;
      const viewW = width / zoom, viewH = height / zoom, budget = performance.now() + BUDGET_MS;
      for (const item of items) {
        if (!(item.alpha > .02)) continue;
        ctx.globalAlpha = Math.min(1, item.alpha);
        for (const p of plan(item)) {
          for (const Y of visibleInstances(p.y, H, cy - 120, cy + viewH + 120)) for (const X of visibleInstances(p.x, W, cx - 160, cx + viewW + 160)) {
            const sp = sprite(p, scale, budget);
            if (!sp) { this.pending = !glFailed; continue; }
            const k = zoom * UNIT / sp.ppu, sx = (X - cx) * zoom - sp.ox * k, sy = (Y - cy) * zoom - sp.oy * k, w = sp.canvas.width * k, h = sp.canvas.height * k;
            if (sx > width || sy > height || sx + w < 0 || sy + h < 0) continue;
            ctx.drawImage(sp.canvas, sx, sy, w, h);
          }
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
