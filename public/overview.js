// Torus overview: the whole toroidal world seen from outside.
// The view rotates over the surface; the cursor never moves here. Closing
// rotates back to the cursor and lands on the ordinary 2D view.
import { CHART, geography } from '../shared/geography.js';
import { LAND_WIDTH, LAND_HEIGHT, LAND_BITS } from './overview-land.js';
import { PROFILE_COLORS } from '/shared/profile-colors.js';

const FOV = 34 * Math.PI / 180, TUBE = 2;
// While zooming out the world flows this far along the tube, so the cursor ends
// where the tilted camera looks most directly at the surface.
const SURFACE_SHIFT = .12;
const smooth = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrapUnit = v => v - Math.floor(v);
const shortestUnit = v => v - Math.round(v);
export const progressForZoom = value => Math.min(1, Math.max(0, Math.log(.6 / value) / Math.log(.6 / .15)));

// Background bodies: huge, soft, irregular. Pastels carry the field and a few
// fluorescent accents sit closer. Each layer is painted once at low
// resolution (radial gradients only, no filter) and then only translated with
// the view rotation, so a frame costs a few drawImage calls.
const PASTEL = ['#cdb8ff', '#ffc9b5', '#b5f0df', '#a9d4ff', '#fff0a6', '#ffbfe3'];
const NEON = ['#d6ff3d', '#ff4fd8', '#39f3ff', '#ff8a3d', '#7b5cff'];
const SKY_LAYERS = [
  { colors: PASTEL, bodies: 6, size: [46, 88], alpha: .9, lobes: [3, 6], parallax: 1, seed: 11 },
  { colors: NEON, bodies: 5, size: [16, 34], alpha: .85, lobes: [2, 4], parallax: 1.7, seed: 29 },
];
export const SKY = Object.freeze({ width: 384, height: 256, layers: SKY_LAYERS.length });
function paintSky(layer) {
  const canvas = document.createElement('canvas');
  canvas.width = SKY.width; canvas.height = SKY.height;
  const g = canvas.getContext('2d');
  let seed = layer.seed;
  const random = () => (seed = Math.imul(seed ^ seed >>> 15, 2246822507) + 0x9e3779b9 | 0, ((seed ^ seed >>> 13) >>> 0) / 4294967296);
  const between = ([a, b]) => a + (b - a) * random();
  for (let n = 0; n < layer.bodies; n++) {
    const cx = random() * SKY.width, cy = random() * SKY.height, size = between(layer.size);
    const color = layer.colors[Math.floor(random() * layer.colors.length)];
    const lobes = Math.round(between(layer.lobes));
    for (let l = 0; l < lobes; l++) {
      const angle = random() * Math.PI * 2, reach = size * .75 * random(), r = size * between([.4, .8]);
      const x = cx + Math.cos(angle) * reach, y = cy + Math.sin(angle) * reach * .7;
      // Draw every wrapped copy so the panorama tiles in both directions.
      for (const ox of [-SKY.width, 0, SKY.width]) for (const oy of [-SKY.height, 0, SKY.height]) {
        if (x + ox + r < 0 || x + ox - r > SKY.width || y + oy + r < 0 || y + oy - r > SKY.height) continue;
        const gradient = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        gradient.addColorStop(0, `rgba(${cr},${cg},${cb},${layer.alpha / Math.sqrt(lobes)})`);
        gradient.addColorStop(.4, `rgba(${cr},${cg},${cb},${layer.alpha * .7 / Math.sqrt(lobes)})`);
        gradient.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        g.fillStyle = gradient; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  return canvas;
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const PALETTE_RGB = PROFILE_COLORS.map(color => rgb(color.ink)), NEUTRAL = rgb('#202020');
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const land = (() => {
  const raw = atob(LAND_BITS), out = new Float32Array(LAND_WIDTH * LAND_HEIGHT);
  for (let k = 0; k < out.length; k++) out[k] = (raw.charCodeAt(k >> 3) >> (k & 7)) & 1;
  return out;
})();
function bilinear(grid, cols, rows, u, v) {
  const x = wrapUnit(u) * cols - .5, y = wrapUnit(v) * rows - .5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i, j) => grid[((j % rows + rows) % rows) * cols + ((i % cols + cols) % cols)];
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

// Plane → cylinder → torus. a is along the toroidal direction, b along the poloidal one.
export function morph(a, b, s1, s2, R, r = TUBE) {
  let y, z;
  if (s1 < 1e-4) { y = b; z = 0; } else { const p = r / s1, an = b / p; y = p * Math.sin(an); z = -p * (1 - Math.cos(an)); }
  let x;
  if (s2 < 1e-4) x = a; else { const th = a * s2 / R, p2 = (R + r) / s2, D = p2 + z; x = D * Math.sin(th); z = -p2 + D * Math.cos(th); }
  return [x, y, z];
}
const MORPH_GLSL = `
uniform float uS1, uS2, uR, ur;
vec3 morph(float a, float b) {
  float y, z;
  if (uS1 < 1e-4) { y = b; z = 0.0; } else { float p = ur / uS1; float an = b / p; y = p * sin(an); z = -p * (1.0 - cos(an)); }
  float x;
  if (uS2 < 1e-4) { x = a; } else { float th = a * uS2 / uR; float p2 = (uR + ur) / uS2; float D = p2 + z; x = D * sin(th); z = -p2 + D * cos(th); }
  return vec3(x, y, z);
}
vec3 normalAt(float a, float b, vec3 p) {
  float e = 0.02;
  return normalize(cross(morph(a + e, b) - p, morph(a, b + e) - p));
}`;
const POINT_VS = `precision highp float;
attribute vec2 aPlane; attribute float aSize; attribute vec3 aColor;
uniform mat4 uViewProj; uniform vec3 uEye; uniform float uPixels;
varying vec3 vColor; varying float vAlpha;
${MORPH_GLSL}
void main() {
  vec3 p = morph(aPlane.x, aPlane.y); vec3 n = normalAt(aPlane.x, aPlane.y, p);
  vec3 lift = p + n * 0.012 * length(uEye - p) / 10.0;
  gl_Position = uViewProj * vec4(lift, 1.0);
  float facing = dot(n, normalize(uEye - p));
  vAlpha = smoothstep(-0.05, 0.2, facing);
  gl_PointSize = clamp(aSize * uPixels / length(uEye - p), 1.0, 22.0);
  vColor = aColor;
}`;
const POINT_FS = `precision mediump float;
varying vec3 vColor; varying float vAlpha;
void main() { vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(vColor, vAlpha); }`;
const SURFACE_VS = `precision highp float;
attribute vec2 aPlane; uniform mat4 uViewProj; uniform vec3 uEye; uniform float uInflate;
${MORPH_GLSL}
void main() {
  vec3 p = morph(aPlane.x, aPlane.y); vec3 n = normalAt(aPlane.x, aPlane.y, p);
  gl_Position = uViewProj * vec4(p + n * uInflate * length(uEye - p) / 10.0, 1.0);
}`;
const SURFACE_FS = `precision mediump float; uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.0); }`;

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(eye, target) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = zz, xy = 0, xz = -zx; l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l; // up = +y
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
}
function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

/** Camera and geometry for overview progress t ∈ [0, 1]. Exported for tests. */
export function overviewFrame({ t, world, rows, width, height }) {
  const ratio = Math.min(4, Math.max(1.6, world.width / world.height));
  const R = TUBE * ratio, planeW = 2 * Math.PI * R, planeH = 2 * Math.PI * TUBE;
  const s1 = smooth(.05, .5, t), s2 = smooth(.42, .92, t);
  const aspect = width / Math.max(1, height), tan = Math.tan(FOV / 2);
  const near = Math.max(.02, rows / world.height * planeH) / (2 * tan);
  const far = Math.max((R + TUBE) * 1.18 / (tan * aspect), (R + TUBE) * .86 / tan);
  const k = smooth(0, 1, t), distance = near * Math.pow(far / near, k), elevation = smooth(.35, 1, t) * 36 * Math.PI / 180;
  const target = [0, 0, -(R + TUBE) * smooth(.3, .95, t)];
  const eye = [target[0], target[1] + distance * Math.sin(elevation), target[2] + distance * Math.cos(elevation)];
  const viewProj = multiply(perspective(FOV, aspect, Math.max(.005, distance / 100), distance * 4 + 40), lookAt(eye, target));
  return { t, R, planeW, planeH, s1, s2, eye, viewProj, pixels: height / (2 * tan) };
}

export function createOverview({ host, state, onActive = () => {}, onTransition = () => {}, fetchSummary = () => fetch('/api/overview').then(r => r.json()) }) {
  const root = document.createElement('div');
  root.id = 'overview'; root.hidden = true;
  root.setAttribute('aria-label', '세계 전체 보기. 드래그로 돌려 보고, 확대하거나 Esc를 누르면 내 커서로 돌아갑니다.');
  const skyCanvas = document.createElement('canvas'), glCanvas = document.createElement('canvas'), overlay = document.createElement('canvas');
  skyCanvas.className = 'overview-sky';
  root.append(skyCanvas, glCanvas, overlay); host.append(root);
  const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
  const g2 = overlay.getContext('2d'), sky = skyCanvas.getContext('2d');
  let skyLayers = null;
  let orientation, captions=[], locality='';
  function chartNames(world) {
    import('./places.js').then(module=>{
      if (world.epoch !== chartEpoch) return;
      orientation=module.orientation(world);
      if (p>0) schedule();
    }).catch(()=>{});
  }
  let chartEpoch = null, surfaceLand = land, sampling = 0;
  // Resample coastlines once per topology. The activity grid is already in
  // the new coordinates and must never be warped a second time. Bound each
  // batch so neither a gesture nor text input waits for the full raster.
  function setWorld(world) {
    if (world.epoch === chartEpoch) return;
    chartEpoch = world.epoch;
    orientation = null; captions=[]; locality='';
    chartNames(world);
    summary = null;
    clearTimeout(sampling);
    surfaceLand = land;
    if (!world.geography?.length) { if (p > 0) schedule(); return; }
    const map = geography(world), next = new Float32Array(land.length);
    let k = 0;
    const sample = () => {
      const start = performance.now();
      while (k < next.length) {
        const q = map.inverse((k % LAND_WIDTH + .5) * world.width / LAND_WIDTH,
          (Math.floor(k / LAND_WIDTH) + .5) * world.height / LAND_HEIGHT);
        next[k++] = bilinear(land, LAND_WIDTH, LAND_HEIGHT, q.x / CHART.width, q.y / CHART.height);
        if ((k & 127) === 0 && performance.now()-start >= 3) break;
      }
      if (k < next.length) sampling = setTimeout(sample, 12);
      else { surfaceLand = next; if (p > 0) schedule(); }
    };
    sampling = setTimeout(sample, 120);
  }
  let p = 0, target = 0, driven = false, du = 0, dv = 0, vu = 0, vv = 0, last = 0, frame = null, summary = null, refresh = null;
  let lastCursor = null, pointCount = 0, buffers = null, programs = null, gridKey = '', mesh = null, cssSize = { width: 1, height: 1 }, dpr = 1;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function compile(vs, fs) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const uniforms = {}, count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) { const name = gl.getActiveUniform(program, i).name; uniforms[name] = gl.getUniformLocation(program, name); }
    return { program, uniforms, attribute: name => gl.getAttribLocation(program, name) };
  }
  function setup() {
    if (programs || !gl) return;
    programs = { points: compile(POINT_VS, POINT_FS), surface: compile(SURFACE_VS, SURFACE_FS) };
    buffers = { plane: gl.createBuffer(), size: gl.createBuffer(), color: gl.createBuffer() };
  }
  // A fixed point grid on the plane; the world's data flows across it.
  function grid(frameInfo) {
    const key = frameInfo.R.toFixed(3);
    if (key === gridKey) return;
    gridKey = key;
    const rows = 112, cols = Math.round(rows * frameInfo.R / TUBE);
    pointCount = rows * cols;
    const plane = new Float32Array(pointCount * 2);
    for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k++) {
      plane[k * 2] = ((i + .5) / cols - .5) * frameInfo.planeW; plane[k * 2 + 1] = (.5 - (j + .5) / rows) * frameInfo.planeH;
    }
    grid.cols = cols; grid.rows = rows;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.plane); gl.bufferData(gl.ARRAY_BUFFER, plane, gl.STATIC_DRAW);
    grid.size = new Float32Array(pointCount); grid.color = new Float32Array(pointCount * 3);
    const mu = 160, mv = 80, verts = [], index = [];
    for (let j = 0; j <= mv; j++) for (let i = 0; i <= mu; i++) verts.push((i / mu - .5) * frameInfo.planeW, (.5 - j / mv) * frameInfo.planeH);
    for (let j = 0; j < mv; j++) for (let i = 0; i < mu; i++) { const k = j * (mu + 1) + i; index.push(k, k + mu + 1, k + 1, k + 1, k + mu + 1, k + mu + 2); }
    mesh ||= { vertices: gl.createBuffer(), index: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vertices); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
    mesh.count = index.length;
  }
  function shadePoints(ou, ov, spacing) {
    const { cols, rows } = grid, ink = summary?.inkGrid, fresh = summary?.freshGrid;
    for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k++) {
      const u = (i + .5) / cols - .5 + ou, v = (j + .5) / rows - .5 + ov;
      const l = bilinear(surfaceLand, LAND_WIDTH, LAND_HEIGHT, u, v);
      const d = ink ? bilinear(ink, summary.cols, summary.rows, u, v) : 0;
      const f = fresh && d > .01 ? bilinear(fresh, summary.cols, summary.rows, u, v) : 0;
      const inked = smooth(.02, .55, d);
      grid.size[k] = spacing * ((.18 + .54 * l) + inked * .53);
      const base = .91 - .53 * l;
      // Pointillism: each point takes one writing colour in proportion to its bin's ink.
      let paint = NEUTRAL;
      if (inked > 0 && summary) {
        const shares = summary.colors.get(Math.min(summary.rows - 1, Math.floor(wrapUnit(v) * summary.rows)) * summary.cols
          + Math.min(summary.cols - 1, Math.floor(wrapUnit(u) * summary.cols)));
        if (shares) {
          let pick = hash(Math.floor(wrapUnit(u) * cols * 4), Math.floor(wrapUnit(v) * rows * 4)) * 255;
          for (let n = 0; n < shares.length; n += 2) { pick -= shares[n + 1]; if (pick < 0) { paint = PALETTE_RGB[shares[n]] || NEUTRAL; break; } }
        }
      }
      // Older writing fades toward the paper, like the 2D view.
      const strength = inked * (.62 + .38 * f);
      for (let c = 0; c < 3; c++) grid.color[k * 3 + c] = base + (paint[c] - base) * strength;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.size); gl.bufferData(gl.ARRAY_BUFFER, grid.size, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.color); gl.bufferData(gl.ARRAY_BUFFER, grid.color, gl.DYNAMIC_DRAW);
  }
  function uniforms(program, info) {
    const u = program.uniforms;
    gl.uniform1f(u.uS1, info.s1); gl.uniform1f(u.uS2, info.s2); gl.uniform1f(u.uR, info.R); gl.uniform1f(u.ur, TUBE);
    gl.uniformMatrix4fv(u.uViewProj, false, info.viewProj); gl.uniform3fv(u.uEye, info.eye);
  }
  function attribute(program, name, buffer, size) {
    const location = program.attribute(name); if (location < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
  }
  function resize() {
    const rect = root.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    cssSize = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
    const width = Math.round(cssSize.width * dpr), height = Math.round(cssSize.height * dpr);
    for (const c of [glCanvas, overlay, skyCanvas]) if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
  }
  function offsets(t) {
    const { world, cursor } = state();
    return { ou: (cursor.x + .5) / world.width + du, ov: (cursor.y + .5) / world.height + dv + SURFACE_SHIFT * smooth(.35, 1, t) };
  }
  function project(info, a, b) {
    const [x, y, z] = morph(a, b, info.s1, info.s2, info.R);
    const m = info.viewProj, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    const e = .02, pa = morph(a + e, b, info.s1, info.s2, info.R), pb = morph(a, b + e, info.s1, info.s2, info.R);
    const A = [pa[0] - x, pa[1] - y, pa[2] - z], B = [pb[0] - x, pb[1] - y, pb[2] - z];
    const n = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]];
    const toEye = [info.eye[0] - x, info.eye[1] - y, info.eye[2] - z];
    const facing = (n[0] * toEye[0] + n[1] * toEye[1] + n[2] * toEye[2]) / (Math.hypot(...n) * Math.hypot(...toEye) || 1);
    return { x: (sx + 1) / 2 * cssSize.width, y: (1 - sy) / 2 * cssSize.height, facing, visible: w > 0 };
  }
  // The transition starts where the map left off: the own cursor is pinned to
  // the map cursor's screen position (a screen-space shift of the projection),
  // releasing into the overview's own framing as the torus forms.
  function anchor(info, ou, ov) {
    const { world, cursor, cursorScreen } = state();
    const weight = 1 - smooth(0, .5, info.t);
    if (!cursorScreen || weight <= 0) return;
    const me = project(info, ...planeOf((cursor.x + .5) / world.width, (cursor.y + .5) / world.height, ou, ov, info));
    if (!me.visible) return;
    const ox = (cursorScreen.x - me.x) / cssSize.width * 2 * weight, oy = -(cursorScreen.y - me.y) / cssSize.height * 2 * weight;
    const m = info.viewProj = Float32Array.from(info.viewProj);
    for (let column = 0; column < 4; column++) { m[column * 4] += ox * m[column * 4 + 3]; m[column * 4 + 1] += oy * m[column * 4 + 3]; }
  }
  const planeOf = (u, v, ou, ov, info) => [shortestUnit(u - ou) * info.planeW, -shortestUnit(v - ov) * info.planeH];
  function drawOverlay(info, ou, ov) {
    g2.setTransform(dpr, 0, 0, dpr, 0, 0); g2.clearRect(0, 0, cssSize.width, cssSize.height);
    const { world, cursor, selfColor } = state();
    // Cursors arrive per summary bin; nearby bins merge in screen space.
    const points = [];
    const ownX = Math.min(summary?.cols - 1, Math.floor(cursor.x * (summary?.cols || 0) / world.width));
    const ownY = Math.min(summary?.rows - 1, Math.floor(cursor.y * (summary?.rows || 0) / world.height));
    if (summary) for (let [gx, gy, count, palette] of summary.cursors) {
      // The summary counts this participant too; the own cursor is drawn separately.
      if (gx === ownX && gy === ownY) count--;
      if (count <= 0) continue;
      const s = project(info, ...planeOf((gx + .5) / summary.cols, (gy + .5) / summary.rows, ou, ov, info));
      if (s.visible && s.facing > .05) points.push({ ...s, count, color: PROFILE_COLORS[palette]?.ink || '#303030' });
    }
    const clusters = [];
    for (const point of points.sort((a, b) => b.count - a.count)) {
      const near = clusters.find(c => Math.hypot(c.x - point.x, c.y - point.y) < 22);
      if (near) { near.count += point.count; near.colors.add(point.color); } else clusters.push({ x: point.x, y: point.y, count: point.count, colors: new Set([point.color]) });
    }
    g2.textAlign = 'center'; g2.textBaseline = 'middle';
    for (const c of clusters) {
      if (c.count === 1) {
        g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(c.x, c.y, 3.6, 0, 7); g2.fill();
        g2.fillStyle = [...c.colors][0]; g2.beginPath(); g2.arc(c.x, c.y, 2.6, 0, 7); g2.fill(); continue;
      }
      const radius = 5 + Math.log2(c.count) * 1.5;
      g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(c.x, c.y, radius + 1.5, 0, 7); g2.fill();
      g2.fillStyle = '#202020'; g2.beginPath(); g2.arc(c.x, c.y, radius, 0, 7); g2.fill();
      [...c.colors].slice(0, 5).forEach((color, k, all) => {
        const angle = -Math.PI / 2 + (k - (all.length - 1) / 2) * .55;
        g2.fillStyle = color; g2.beginPath(); g2.arc(c.x + Math.cos(angle) * (radius + 3), c.y + Math.sin(angle) * (radius + 3), 1.7, 0, 7); g2.fill();
      });
      g2.fillStyle = '#fff'; g2.font = 'bold 9px Arial, sans-serif'; g2.fillText(c.count > 999 ? '999+' : String(c.count), c.x, c.y + .5);
    }
    // The own cursor is always marked, through the surface when it faces away.
    const me = project(info, ...planeOf((cursor.x + .5) / world.width, (cursor.y + .5) / world.height, ou, ov, info));
    lastCursor = me;
    captions=[];
    locality=orientation?.nearby(cursor) || '';
    // Name only a few front-facing places. Ink, readers and the home
    // position keep the foreground, even on a narrow phone.
    if (orientation && info.t>.24) {
      const wide=info.t>.76;
      const fade=wide ? smooth(.76,.91,info.t) : smooth(.24,.36,info.t)*(1-smooth(.63,.76,info.t));
      g2.save(); g2.textAlign='center'; g2.textBaseline='middle';
      g2.lineJoin='round';g2.font='500 '+(wide?10:11)+'px "Textworld Sarasa", sans-serif';
      g2.fillStyle='#384f52';g2.strokeStyle='#fff';g2.lineWidth=3;
      for (const a of wide ? orientation.continents : orientation.cities) {
        const loc=project(info,...planeOf((a.x+.5)/world.width,(a.y+.5)/world.height,ou,ov,info));
        if (!loc.visible || loc.facing < .36 || loc.x<36 || loc.x>cssSize.width-36 ||
            loc.y<58 || loc.y>cssSize.height-48 || (loc.x>cssSize.width-82 && loc.y<220)) continue;
        const close=(q,dx,dy)=>Math.abs(loc.x-q.x)<dx && Math.abs(loc.y-q.y)<dy;
        if (close(me,78,35) || clusters.some(c=>close(c,44,23)) || captions.some(c=>close(c,78,30))) continue;
        g2.globalAlpha=fade*smooth(.36,.74,loc.facing)*.88;
        g2.strokeText(a.label,loc.x,loc.y);
        g2.fillText(a.label,loc.x,loc.y);
        captions.push({label:a.label,x:loc.x,y:loc.y});
        if (captions.length>=4) break;
      }
      g2.restore();
    }
    if (me.visible) {
      const color = selfColor || '#235a9c';
      if (me.facing > .02) {
        g2.fillStyle = color + '33'; g2.beginPath(); g2.arc(me.x, me.y, 10, 0, 7); g2.fill();
        g2.fillStyle = color; g2.strokeStyle = '#fff'; g2.lineWidth = 1.5; g2.beginPath(); g2.arc(me.x, me.y, 4, 0, 7); g2.fill(); g2.stroke();
      } else {
        g2.setLineDash([2, 2]); g2.strokeStyle = color; g2.lineWidth = 1.5; g2.beginPath(); g2.arc(me.x, me.y, 6.5, 0, 7); g2.stroke(); g2.setLineDash([]);
      }
      g2.font = 'bold 11px "Textworld Sarasa", sans-serif'; g2.textAlign = 'left'; g2.fillStyle = color;
      if (info.s1 > .2) {
        const label=me.facing<=.02 ? '나 (뒤편)' : locality ? '나 · '+locality : '나';
        const w=g2.measureText(label).width;
        const x=me.x+w+14>cssSize.width ? me.x-w-9 : me.x+9;
        g2.lineJoin='round'; g2.lineWidth=3.5; g2.strokeStyle='#fff';
        g2.strokeText(label,x,me.y-10); g2.fillText(label,x,me.y-10);
      }
    }
  }
  // The bodies turn with the view: a full turn around the world is a full turn
  // of the panorama; the nearer, fluorescent layer turns faster.
  // Panorama shift in turns: positive slides the bodies left/up on screen.
  // The surface slides against du/dv, so the far sky slides with them: it
  // turns against the surface, as a backdrop does around an orbited object.
  const skyShift = k => ({ u: -du * k, v: -dv * k * .5 });
  function drawSky(info) {
    if (!sky) return;
    skyLayers ||= SKY_LAYERS.map(paintSky);
    sky.setTransform(1, 0, 0, 1, 0, 0); sky.clearRect(0, 0, skyCanvas.width, skyCanvas.height);
    sky.globalAlpha = smooth(.25, .85, info.t);
    if (!sky.globalAlpha) return;
    sky.imageSmoothingEnabled = true; sky.imageSmoothingQuality = 'low';
    const w = Math.max(skyCanvas.width, skyCanvas.height * 1.5) * 2.2, h = w * SKY.height / SKY.width;
    skyLayers.forEach((image, index) => {
      const shift = skyShift(SKY_LAYERS[index].parallax);
      const x = -wrapUnit(shift.u) * w, y = -wrapUnit(shift.v) * h;
      for (let ox = x; ox < skyCanvas.width; ox += w) for (let oy = y; oy < skyCanvas.height; oy += h) sky.drawImage(image, ox, oy, w, h);
    });
    sky.globalAlpha = 1;
  }
  function render() {
    const { world } = state();
    if (!world || !gl) return;
    setup(); resize();
    const rows = cssSize.height / (26 * .6);
    const info = overviewFrame({ t: p, world, rows, width: cssSize.width, height: cssSize.height });
    grid(info);
    const { ou, ov } = offsets(p);
    anchor(info, ou, ov);
    shadePoints(ou, ov, info.planeH / grid.rows);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    drawSky(info);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    const surface = programs.surface;
    gl.useProgram(surface.program); uniforms(surface, info);
    attribute(surface, 'aPlane', mesh.vertices, 2); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 2);
    gl.uniform1f(surface.uniforms.uInflate, 0); gl.uniform3fv(surface.uniforms.uColor, [1, 1, 1]);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    const outline = smooth(.25, .5, p);
    if (outline > 0) {
      // Inflated back faces draw the silhouette as a single pen line.
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      gl.uniform1f(surface.uniforms.uInflate, .03); gl.uniform3fv(surface.uniforms.uColor, Array(3).fill(1 - .87 * outline));
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE);
    }
    const points = programs.points;
    gl.useProgram(points.program); uniforms(points, info);
    gl.uniform1f(points.uniforms.uPixels, info.pixels * dpr);
    attribute(points, 'aPlane', buffers.plane, 2); attribute(points, 'aSize', buffers.size, 1); attribute(points, 'aColor', buffers.color, 3);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, pointCount);
    gl.depthMask(true); gl.disable(gl.BLEND);
    for (const location of [points.attribute('aSize'), points.attribute('aColor')]) if (location >= 0) gl.disableVertexAttribArray(location);
    drawOverlay(info, ou, ov);
    root.style.opacity = String(smooth(0, .1, p));
  }
  function tick(time) {
    frame = null;
    const dt = Math.min(64, last ? time - last : 16); last = time;
    if (!driven) {
      const rate = reduced() ? 1 : 1 - Math.exp(-dt / 170);
      p += (target - p) * rate;
      if (Math.abs(target - p) < .002) p = target;
    }
    if (target === 0 && !driven) {
      const decay = reduced() ? 0 : Math.exp(-dt / 140);
      du *= decay; dv *= decay; vu = vv = 0;
    } else if (!drag) {
      du += vu * dt; dv += vv * dt; const friction = Math.exp(-dt / 260); vu *= friction; vv *= friction;
      if (Math.abs(vu) + Math.abs(vv) < 1e-6) vu = vv = 0;
    }
    du = shortestUnit(du); dv = shortestUnit(dv);
    const visibleNow = p > .0005;
    root.hidden = !visibleNow;
    if (visibleNow) render();
    if (!visibleNow && target === 0 && !driven) { p = 0; du = dv = 0; stopRefresh(); onActive(false); last = 0; return; }
    if (driven || p !== target || vu || vv || drag || (target === 0 && (du || dv))) schedule();
    else last = 0;
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(tick); }
  function load() {
    fetchSummary().then(value => {
      if (!value || value.version !== 1 || (value.epoch != null && value.epoch !== state().world?.epoch)) return;
      const decode = text => { const raw = atob(text), out = new Float32Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i) / 255; return out; };
      const colors = new Map();
      for (const [k, ...shares] of value.colors || []) colors.set(k, shares);
      summary = { cols: value.cols, rows: value.rows, cursors: value.cursors, colors, inkGrid: decode(value.ink), freshGrid: decode(value.fresh) };
      if (p > 0) schedule();
    }).catch(() => {});
  }
  function startRefresh() { if (refresh) return; load(); refresh = setInterval(load, 3000); }
  function stopRefresh() { clearInterval(refresh); refresh = null; }
  function activate() {
    if (!gl) return false;
    if (root.hidden && !api.active) onActive(true);
    startRefresh();
    return true;
  }

  // Pointer interaction inside the overview: rotate, pinch, wheel.
  const pointers = new Map();
  let drag = null, pinch = null;
  root.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (event.isPrimary && pointers.size) { pointers.clear(); drag = null; pinch = null; }
    try { root.setPointerCapture(event.pointerId); } catch {}
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    vu = vv = 0;
    if (pointers.size === 1) drag = { x: event.clientX, y: event.clientY, time: performance.now() };
    else { drag = null; const [a, b] = [...pointers.values()]; pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), progress: p }; driven = true; }
  });
  root.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch) {
      const [a, b] = [...pointers.values()];
      p = Math.min(1, Math.max(0, pinch.progress + Math.log(pinch.distance / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))) / Math.log(4)));
      follow(); schedule(); return;
    }
    if (!drag) return;
    const now = performance.now(), dt = Math.max(1, now - drag.time);
    const scale = .55 / Math.max(cssSize.width, cssSize.height);
    const ddu = -(event.clientX - drag.x) * scale, ddv = -(event.clientY - drag.y) * scale;
    du += ddu; dv += ddv; vu = ddu / dt; vv = ddv / dt;
    drag = { x: event.clientX, y: event.clientY, time: now };
    schedule();
  });
  const endPointer = event => {
    if (!pointers.delete(event.pointerId)) return;
    if (pinch && pointers.size < 2) { pinch = null; release(); }
    if (!pointers.size) { if (drag && performance.now() - drag.time > 80) vu = vv = 0; drag = null; }
    schedule();
  };
  root.addEventListener('pointerup', endPointer);
  root.addEventListener('pointercancel', endPointer);
  root.addEventListener('lostpointercapture', endPointer);
  root.addEventListener('wheel', event => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) { target = event.deltaY > 0 ? 1 : 0; commit(target === 1); schedule(); return; }
    const scale = .35 / Math.max(cssSize.width, cssSize.height);
    du += (event.shiftKey ? event.deltaY : event.deltaX) * scale; dv += (event.shiftKey ? 0 : event.deltaY) * scale;
    schedule();
  }, { passive: false });
  addEventListener('keydown', event => {
    if (!api.active || event.metaKey || event.ctrlKey || event.altKey) return;
    const step = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] }[event.key];
    if (step) { event.preventDefault(); event.stopImmediatePropagation(); du += step[0]; dv += step[1]; schedule(); return; }
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); api.close(); return; }
    // Writing happens at the cursor: typing returns there.
    if (event.key.length === 1 || ['Enter', 'Backspace', 'Delete', 'Process'].includes(event.key)) api.close();
  }, { capture: true });
  addEventListener('resize', () => { if (!root.hidden) schedule(); });

  // The committed side (map or overview) changes once per transition: a pinch
  // crossing the middle (with hysteresis), or an explicit open/close.
  let side = false;
  function commit(next) { if (next !== side) { side = next; onTransition(next); } }
  const follow = () => commit(side ? p > .45 : p > .55);
  function release() { driven = false; target = p > .5 ? 1 : 0; commit(target === 1); schedule(); }
  const api = {
    get active() { return target > 0 || p > 0 || driven; },
    get progress() { return p; },
    supported: !!gl,
    setWorld,
    open() { if (!activate()) return; target = 1; driven = false; commit(true); schedule(); },
    close() { target = 0; driven = false; commit(false); schedule(); },
    toggle() { if (target > 0) api.close(); else api.open(); },
    /** Drive the transition directly from an outer pinch gesture. */
    drive(progress) {
      if (progress <= 0 && !api.active) return;
      if (!activate()) return;
      driven = true; p = progress; target = progress; follow(); schedule();
    },
    release() { if (driven) release(); },
    inspect: () => ({ progress: p, chartEpoch, locality, captions, mappedLand: surfaceLand !== land, cursor: lastCursor && { x: lastCursor.x, y: lastCursor.y }, sky: skyShift(1) }),
  };
  return api;
}
