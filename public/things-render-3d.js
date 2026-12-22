// Things as 3D line art: the procedural models of things-3d.js seen from the
// isometric camera. Each sprite renders the model's world normals and linear
// depth, then its part colours, offscreen; a composite pass draws lines at
// silhouettes, depth breaks, folds and part boundaries over a white fill,
// supersampled and scaled down. One WebGL context for every sprite.
import { THREE, KINDS, PIECES } from './things-3d.js';
import { DIR as dir, RIGHT as right, UP as up, lineRGB } from './things-style.js';
import { modelKey, WAITING } from './things-layer.js';
import { GROUND_IDS, groundSprite } from './things-ground.js';

// Models are kept to draw more sprites of them (another zoom or a new word
// colour reuses the sprite, not the model). Capped by vertex bytes, not count:
// a village block or a road network is megabytes, a tree a few KB.
const SUPERSAMPLE = 2, MAX_MODELS = 96, MODEL_BYTES = 12 * 1024 * 1024;
const DIR = new THREE.Vector3(...dir), RIGHT = new THREE.Vector3(...right), UP = new THREE.Vector3(...up);

let gl = null, glFailed = false, buffers = null;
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
const LINES_FS = `uniform sampler2D tA, tB; uniform vec2 uTexel; uniform float uR, uUnit, uCss, uRipple, uCrease, uPart, uDepth; uniform vec3 uColor;
varying vec2 vUv;
float edge(vec4 a0, vec4 b0, vec2 o) {
  vec2 uv = vUv + o * uTexel; vec4 a = texture2D(tA, uv), b = texture2D(tB, uv);
  float c0 = step(.01, b0.a), c = step(.01, b.a);
  if (c0 != c) return 1.;
  if (c0 < .5) return 0.;
  float depth = smoothstep(uDepth, uDepth * 1.9, abs(a0.a - a.a) - uUnit * uR * 2.);
  float crease = smoothstep(uCrease, uCrease * 1.5, 1. - dot(a0.rgb * 2. - 1., a.rgb * 2. - 1.));
  float part = smoothstep(uPart, uPart * 1.45, length(b0.rgb - b.rgb));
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
  if (uRipple > 0. && c0 > .5 && b0.a > .97 && a0.g > .95) {
    vec2 p = gl_FragCoord.xy / uCss; float row = floor(p.y / 8.);
    float dash = step(fract(p.x / 23. + fract(sin(row * 12.9898) * 43758.5)), .36 * uRipple) * step(fract(p.y / 8.), .13);
    e = max(e, dash * .6);
  }
  float alpha = max(c0, e);
  vec3 col = mix(vec3(1.), uColor, e);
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
      uniforms: { tA: { value: null }, tB: { value: null }, uTexel: { value: new THREE.Vector2() }, uR: { value: 1 }, uUnit: { value: .03 }, uCss: { value: 1 }, uColor: { value: new THREE.Color() }, uRipple: { value: .6 }, uCrease: { value: .26 }, uPart: { value: .22 }, uDepth: { value: .16 } },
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
let modelBytes = 0, trimTimer = null;
// Over the budget, models not used for a while go, oldest first. Models used
// together in one drawing pass (a view, the lab's sheet) are never pushed out
// by each other, so a pass that needs more than the budget still completes.
const MODEL_IDLE_MS = 3000;
function trim() {
  trimTimer = null;
  const idle = performance.now() - MODEL_IDLE_MS;
  for (const [key, value] of models) {
    if (models.size <= MAX_MODELS && modelBytes <= MODEL_BYTES) break;
    if (value.used > idle) continue;
    models.delete(key); modelBytes -= value.bytes; value.geometry.dispose();
  }
  if (models.size > MAX_MODELS || modelBytes > MODEL_BYTES) trimTimer = setTimeout(trim, MODEL_IDLE_MS);
}
const keep = (key, built, p) => {
  // Ribbons start at their first word: shift so x=0 is that word.
  if (p.start != null) built.geometry.translate(p.opts.length / 2 - p.start, 0, 0), built.geometry.computeBoundingSphere();
  built.geometry.computeBoundingBox();
  const g = built.geometry;
  built.bytes = Object.values(g.attributes).reduce((sum, a) => sum + a.array.byteLength, g.index ? g.index.array.byteLength : 0);
  built.used = performance.now();
  models.set(key, built); modelBytes += built.bytes;
  if (!trimTimer) trimTimer = setTimeout(trim, MODEL_IDLE_MS);
  return built;
};
// Geometry is built in a worker (things-worker.js) where the page says where
// it is; a model asked for meanwhile is WAITING, and listeners hear when it
// lands. Without a worker, or if it fails, models are built in place.
let worker, failed = false;
const building = new Map(), listeners = new Set();
const ready = () => { for (const fn of listeners) fn(); };
function startWorker() {
  if (worker !== undefined) return worker;
  worker = null;
  const url = typeof document !== 'undefined' && document.querySelector('meta[name="textworld-things-worker"]')?.content;
  if (!url || typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      const p = building.get(data.key); building.delete(data.key);
      if (!p) return;
      if (!data.error) {
        const geometry = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(data.attributes)) geometry.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
        if (data.index) geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
        keep(data.key, { geometry }, p);
      } else failed = true; // build it here next time and every time after
      ready();
    };
    worker.onerror = event => { event.preventDefault?.(); failed = true; worker = null; building.clear(); ready(); };
  } catch { worker = null; }
  return worker;
}
function model(p) {
  const key = modelKey(p);
  let hit = models.get(key);
  if (hit) { models.delete(key); models.set(key, hit); hit.used = performance.now(); return hit; }
  const seed = 101 + p.variant * 977 + (p.id.length * 31);
  const w = failed ? null : startWorker();
  if (w) {
    if (!building.has(key)) { building.set(key, p); w.postMessage({ key, kind: p.id, seed, opts: p.opts ?? {} }); }
    return null;
  }
  return keep(key, (PIECES[p.id] ?? KINDS[p.id].make)(seed, p.opts ?? {}), p);
}

/** Renders one placement as line art to a 2D canvas at `ppu` pixels per model unit. */
function renderSprite(p, ppu, scale, style, rgb) {
  const r = renderer(); if (!r) return null;
  const built = model(p);
  if (!built) return WAITING;
  const { geometry } = built, k = p.size;
  const group = new THREE.Group(), mesh = new THREE.Mesh(geometry, buffers.normal);
  group.add(mesh);
  const box = geometry.boundingBox, pts = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
  group.rotation.y = p.yaw; group.scale.setScalar(k); group.updateMatrixWorld(true);
  let x0 = Infinity, x1 = -Infinity, u0 = Infinity, u1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (const q of pts) { q.applyMatrix4(group.matrixWorld); const x = q.dot(RIGHT), u = q.dot(UP), d = q.dot(DIR); x0 = Math.min(x0, x); x1 = Math.max(x1, x); u0 = Math.min(u0, u); u1 = Math.max(u1, u); d0 = Math.min(d0, d); d1 = Math.max(d1, d); }
  const pad = 3 / ppu; x0 -= pad; x1 += pad; u0 -= pad; u1 += pad;
  if (p.crop) { x0 = Math.max(x0, p.crop[0]); x1 = Math.min(x1, p.crop[1]); u0 = Math.max(u0, p.crop[2]); u1 = Math.min(u1, p.crop[3]); if (x1 <= x0 || u1 <= u0) { const none = document.createElement('canvas'); none.width = none.height = 1; return { canvas: none, ox: 0, oy: 0, ppu }; } }
  const width = Math.max(1, Math.ceil((x1 - x0) * ppu)), height = Math.max(1, Math.ceil((u1 - u0) * ppu));
  x1 = x0 + width / ppu; u0 = u1 - height / ppu;
  // Sliding along the view direction keeps the projection; it only has to
  // put the whole model (a big network reaches far) between near and far.
  const cam = new THREE.OrthographicCamera(x0, x1, u1, u0, .1, d1 - d0 + 20);
  cam.position.copy(DIR).multiplyScalar(d1 + 10); cam.up.set(0, 1, 0); cam.lookAt(cam.position.clone().sub(DIR)); cam.updateMatrixWorld();
  const scene = new THREE.Scene(); scene.add(group);
  const W = width * SUPERSAMPLE, H = height * SUPERSAMPLE;
  buffers.a.setSize(W, H); buffers.b.setSize(W, H); r.setSize(W, H, false);
  r.setRenderTarget(buffers.a); r.clear(); r.render(scene, cam);
  mesh.material = buffers.part;
  r.setRenderTarget(buffers.b); r.clear(); r.render(scene, cam);
  r.setRenderTarget(null);
  const u = buffers.lines.uniforms, px = SUPERSAMPLE * scale; // supersampled pixels per CSS px at zoom 1
  u.tA.value = buffers.a.texture; u.tB.value = buffers.b.texture; u.uTexel.value.set(1 / W, 1 / H);
  u.uR.value = Math.max(1, style.lineWidth * px / 2); u.uUnit.value = 1 / (ppu * SUPERSAMPLE); u.uCss.value = px;
  u.uColor.value.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  u.uRipple.value = style.ripple; u.uCrease.value = style.crease; u.uPart.value = style.part; u.uDepth.value = style.depth;
  r.clear(); r.render(buffers.screen, buffers.screenCam);
  const out = document.createElement('canvas'); out.width = width; out.height = height;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(r.domElement, 0, 0, W, H, 0, 0, width, height);
  return { canvas: out, ox: -x0 * ppu, oy: u1 * ppu, ppu };
}


/**
 * A renderer for the thing layer with this style. Lines take the colour of the
 * word that made the thing (`p.ink`), or `ink`, the text colour. Flat ground
 * (roads, water, pavement) is vector line art, without WebGL.
 */
export function createRenderer(style, ink) {
  return {
    get available() { return !glFailed; },
    /** Calls fn whenever a model built off the main thread is ready to draw. */
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    /** The line colour of a placement; render(p, …, rgb) draws in another (the layer tints black). */
    colour: p => lineRGB(style, p.ink || ink),
    render: (p, ppu, scale, rgb = lineRGB(style, p.ink || ink)) =>
      (GROUND_IDS.has(p.id) ? groundSprite(p, ppu, scale, style, rgb) : renderSprite(p, ppu, scale, style, rgb)),
  };
}
