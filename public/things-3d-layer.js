// Keyword things on the real map: the procedural 3D models of things-3d.js
// seen from an isometric camera and drawn as line art, white fill with lines
// in the text's ink, a little lighter than the text. Each model is rendered
// once, on one offscreen WebGL context, into a cached 2D sprite; camera frames
// only blit sprites. Lines come from a screen-space pass over the model's
// normals, depth and part colours (silhouettes, creases and part boundaries).
// One multiply canvas over the field: the white fill hides things behind,
// and the text under a thing still reads.
import { visibleInstances } from './paint-damage.js';
import { CELL, hash } from './things-scene.js';
import { THREE, KINDS, PIECES } from './things-3d.js';

// Map pixels per model unit at zoom 1: a tree is about 1.5 lines of text.
export const UNIT = 11;
// Isometric: the ground's diamond lattice is 6 text columns wide and one row
// high (54 × 26 px), so the camera sits at asin(26/54) ≈ 28.8° above the ground.
const AZIMUTH = -45 * Math.PI / 180, ELEVATION = Math.asin(26 / 54);
// Lines: the share of ink in a line's colour (1 would match the text) and
// their width in CSS px at zoom 1.
const LINE_INK = .62, LINE_WIDTH = 1.05, SUPERSAMPLE = 2;
// Small things are drawn a little larger than life so they read beside text.
const SIZE = { flower: 1.8, house: 1.15, stones: 1.4, pond: 1.1, pine: .95, lamp: 1.25, signpost: 1.3, well: 1.1 };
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
      const out = item.members.map(t => standing(t, item.x + t.x, item.y + t.y));
      for (const [ax, ay, bx, by] of item.fences) {
        // Fence the gap between two houses, in front of their walls.
        const L = Math.hypot(bx - ax, by - ay), trim = 17;
        if (L - 2 * trim < 8) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, x = item.x + ax + ux * trim, y = item.y + ay + uy * trim + 4;
        const g = groundOf((L - 2 * trim) * ux / UNIT, (L - 2 * trim) * uy / UNIT);
        out.push({ id: 'fence', variant, x, y, size: 1, yaw: quant(yawOf(g), Math.PI / 90), shadow: false, opts: { length: quant(Math.hypot(...g), .2) } });
      }
      if (item.well) out.push({ id: 'well', variant, x: item.x + item.well[0], y: item.y + item.well[1], size: SIZE.well, yaw: 0, shadow: true });
      return out;
    }
    case 'lake': {
      const points = item.points.map(([dx, dy]) => groundOf(dx / UNIT, dy / UNIT).map(v => quant(v, .1)));
      const reach = Math.max(...item.points.map(([dx, dy]) => Math.hypot(dx, dy))) + 40;
      return [{ id: 'lake', variant, x: item.x, y: item.y + 2, z: -3, size: 1, yaw: 0, shadow: false, opts: { points }, reach }];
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
const modelKey = p => p.id + '|' + p.variant + '|' + (p.opts ? JSON.stringify(p.opts) : '');
const keyOf = p => [modelKey(p), p.size, p.yaw.toFixed(3)].join('|');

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

let gl = null, glFailed = false, buffers = null, inkColor = new THREE.Color('#202020');
const GBUFFER_VS = `attribute vec3 color; attribute float aGloss;
varying vec3 vN; varying vec3 vC; varying float vG; varying float vDepth;
void main() {
  vN = normalize(mat3(modelMatrix) * normal); vC = color; vG = aGloss;
  vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
// Pass 1: world normal and linear depth. Pass 2: part colour, coverage and gloss.
const normalFS = `varying vec3 vN; varying vec3 vC; varying float vG; varying float vDepth;
void main() { vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; gl_FragColor = vec4(n * .5 + .5, vDepth); }`;
const partFS = `varying vec3 vN; varying vec3 vC; varying float vG; varying float vDepth;
void main() { gl_FragColor = vec4(clamp(vC, 0., 1.), .5 + .5 * clamp(vG, 0., 1.)); }`;
const LINES_FS = `uniform sampler2D tA, tB; uniform vec2 uTexel; uniform float uR, uInk, uUnit, uCss; uniform vec3 uColor;
varying vec2 vUv;
float edge(vec4 a0, vec4 b0, vec2 o) {
  vec2 uv = vUv + o * uTexel; vec4 a = texture2D(tA, uv), b = texture2D(tB, uv);
  float c0 = step(.01, b0.a), c = step(.01, b.a);
  if (c0 != c) return 1.;
  if (c0 < .5) return 0.;
  float depth = smoothstep(.16, .3, abs(a0.a - a.a) - uUnit * uR * 2.);
  float crease = smoothstep(.26, .4, 1. - dot(a0.rgb * 2. - 1., a.rgb * 2. - 1.));
  float part = smoothstep(.22, .32, length(b0.rgb - b.rgb));
  return max(depth, max(crease, part));
}
void main() {
  vec4 a0 = texture2D(tA, vUv), b0 = texture2D(tB, vUv);
  float c0 = step(.01, b0.a), e = 0.;
  for (int i = 0; i < 8; i++) {
    float t = float(i) * .785398;
    e = max(e, edge(a0, b0, vec2(cos(t), sin(t)) * uR));
  }
  // Short ripple dashes on open water (glossy, facing up).
  if (c0 > .5 && b0.a > .97 && a0.g > .95) {
    vec2 p = gl_FragCoord.xy / uCss; float row = floor(p.y / 8.);
    float dash = step(fract(p.x / 23. + fract(sin(row * 12.9898) * 43758.5)), .22) * step(fract(p.y / 8.), .13);
    e = max(e, dash * .6);
  }
  float alpha = max(c0, e);
  vec3 col = mix(vec3(1.), uColor, e * uInk);
  gl_FragColor = vec4(col * alpha, alpha);
}`;
function renderer() {
  if (gl || glFailed) return gl;
  try {
    gl = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    gl.setClearColor(0x000000, 0); gl.setPixelRatio(1);
    gl.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); });
    const target = type => new THREE.WebGLRenderTarget(1, 1, { type, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    const shader = fragmentShader => new THREE.ShaderMaterial({ vertexShader: GBUFFER_VS, fragmentShader, side: THREE.DoubleSide });
    const lines = new THREE.ShaderMaterial({
      uniforms: { tA: { value: null }, tB: { value: null }, uTexel: { value: new THREE.Vector2() }, uR: { value: 1 }, uInk: { value: LINE_INK }, uUnit: { value: .03 }, uCss: { value: 1 }, uColor: { value: inkColor } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: LINES_FS, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lines); quad.frustumCulled = false;
    const screen = new THREE.Scene(); screen.add(quad);
    buffers = { a: target(THREE.HalfFloatType), b: target(THREE.UnsignedByteType), normal: shader(normalFS), part: shader(partFS), lines, screen, screenCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  } catch { gl = null; glFailed = true; }
  return gl;
}

// Built models, least recently used first; geometry is freed when it falls out.
const models = new Map();
function model(p) {
  const key = modelKey(p);
  let hit = models.get(key);
  if (hit) { models.delete(key); models.set(key, hit); return hit; }
  const seed = 101 + p.variant * 977 + (p.id.length * 31);
  const built = (PIECES[p.id] ?? KINDS[p.id].make)(seed, p.opts ?? {});
  // Ribbons start at their first word: shift so x=0 is that word.
  if (p.start != null) built.geometry.translate(p.opts.length / 2 - p.start, 0, 0), built.geometry.computeBoundingSphere();
  built.geometry.computeBoundingBox();
  hit = built; models.set(key, hit);
  if (models.size > MAX_MODELS) { const [old, value] = models.entries().next().value; models.delete(old); value.geometry.dispose(); }
  return hit;
}

/** Renders one placement as line art to a 2D canvas at `ppu` pixels per model unit. */
function renderSprite(p, ppu, scale) {
  const r = renderer(); if (!r) return null;
  const { geometry } = model(p), k = p.size;
  const group = new THREE.Group(), mesh = new THREE.Mesh(geometry, buffers.normal);
  group.add(mesh);
  const box = geometry.boundingBox, pts = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
  group.rotation.y = p.yaw; group.scale.setScalar(k); group.updateMatrixWorld(true);
  let x0 = Infinity, x1 = -Infinity, u0 = Infinity, u1 = -Infinity;
  for (const q of pts) { q.applyMatrix4(group.matrixWorld); const x = q.dot(RIGHT), u = q.dot(UP); x0 = Math.min(x0, x); x1 = Math.max(x1, x); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  const pad = 3 / ppu; x0 -= pad; x1 += pad; u0 -= pad; u1 += pad;
  const width = Math.max(1, Math.ceil((x1 - x0) * ppu)), height = Math.max(1, Math.ceil((u1 - u0) * ppu));
  x1 = x0 + width / ppu; u0 = u1 - height / ppu;
  const cam = new THREE.OrthographicCamera(x0, x1, u1, u0, .1, 200);
  cam.position.copy(DIR).multiplyScalar(60); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const scene = new THREE.Scene(); scene.add(group);
  const W = width * SUPERSAMPLE, H = height * SUPERSAMPLE;
  buffers.a.setSize(W, H); buffers.b.setSize(W, H); r.setSize(W, H, false);
  r.setRenderTarget(buffers.a); r.clear(); r.render(scene, cam);
  mesh.material = buffers.part;
  r.setRenderTarget(buffers.b); r.clear(); r.render(scene, cam);
  r.setRenderTarget(null);
  const u = buffers.lines.uniforms, px = SUPERSAMPLE * scale; // supersampled pixels per CSS px at zoom 1
  u.tA.value = buffers.a.texture; u.tB.value = buffers.b.texture; u.uTexel.value.set(1 / W, 1 / H);
  u.uR.value = Math.max(1, LINE_WIDTH * px / 2); u.uUnit.value = 1 / (ppu * SUPERSAMPLE); u.uCss.value = px;
  r.clear(); r.render(buffers.screen, buffers.screenCam);
  const out = document.createElement('canvas'); out.width = width; out.height = height;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(r.domElement, 0, 0, W, H, 0, 0, width, height);
  return { canvas: out, ox: -x0 * ppu, oy: u1 * ppu, ppu };
}

export function createThingLayer(canvas, { onPending, ink } = {}) {
  if (ink) inkColor.set(ink);
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  let signature = '', list = [], version = 0, rendered = 0;
  const sprite = (p, scale, budget) => {
    const id = keyOf(p) + '@' + scale; let hit = cache.get(id);
    if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
    if (performance.now() > budget) return null;
    hit = renderSprite(p, UNIT * scale, scale); if (!hit) return null;
    rendered++; cache.set(id, hit);
    if (cache.size > MAX_SPRITES) cache.delete(cache.keys().next().value);
    return hit;
  };
  return {
    pending: false,
    get available() { return !glFailed; },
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
      if (!list.length || !world || glFailed) return;
      const need = zoom * Math.min(dpr, 3), scale = SCALES.find(s => s >= need - 1e-6) || SCALES[SCALES.length - 1];
      const W = world.width * CELL.width, H = world.height * CELL.height, cx = camera.x * CELL.width, cy = camera.y * CELL.height;
      const viewW = width / zoom, viewH = height / zoom, budget = performance.now() + BUDGET_MS;
      for (const p of list) {
        if (!(p.alpha > .02)) continue;
        ctx.globalAlpha = Math.min(1, p.alpha);
        const mx = Math.max(160, p.reach || 0), my = Math.max(160, p.reach || 0);
        for (const Y of visibleInstances(p.y, H, cy - my, cy + viewH + my)) for (const X of visibleInstances(p.x, W, cx - mx, cx + viewW + mx)) {
          const sp = sprite(p, scale, budget);
          if (!sp) { this.pending = !glFailed; continue; }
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
