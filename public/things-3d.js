// Keyword things as small 3D models (lab: things-lab.js, map: things-3d-layer.js) with a soft, outline-free toon shader.
// Models are built procedurally (seeded, so a word always grows the same
// thing) out of many small parts merged into one geometry per thing. Every
// vertex carries its own colour, baked ambient occlusion, gloss and height,
// so the shader can do gradients without textures.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Colours are authored and shaded in display space, like the rest of the map.
THREE.ColorManagement.enabled = false;

// ---------------------------------------------------------------- noise
const hash3 = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 1440662683) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const fade = t => t * t * (3 - 2 * t), lerp = (a, b, t) => a + (b - a) * t;
export function noise3(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = fade(x - X), v = fade(y - Y), w = fade(z - Z);
  const c = (i, j, k) => hash3(X + i, Y + j, Z + k);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm = (x, y, z) => noise3(x, y, z) * .6 + noise3(x * 2.1 + 7, y * 2.1, z * 2.1) * .3 + noise3(x * 4.3, y * 4.3 + 3, z * 4.3) * .1;
export const random = seed => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- geometry helpers
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M = () => new THREE.Matrix4();
const compose = (position = V(), rotation = [0, 0, 0], scale = [1, 1, 1]) =>
  M().compose(position, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, 'YXZ')), V(...(Array.isArray(scale) ? scale : [scale, scale, scale])));
const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clamp01 = t => Math.min(1, Math.max(0, t));
const smooth = (a, b, t) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };

// A welded, noise-displaced sphere: the basic soft clump.
function blob(radius = 1, detail = 2, amp = .12, freq = 2.2, seed = 1) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, o = seed * 3.17;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (fbm(x / radius * freq + o, y / radius * freq, z / radius * freq - o) - .5) * 2 * amp;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}
function welded(geometry) {
  geometry.deleteAttribute('normal'); if (geometry.attributes.uv) geometry.deleteAttribute('uv');
  const g = mergeVertices(geometry); g.computeVertexNormals(); return g;
}
const box = (w, h, d, r = .04, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
function tube(points, radius, segments = 16, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => V(...p)));
  return new THREE.TubeGeometry(curve, segments, radius, radial, false);
}

// Collects parts with per-vertex colour, AO and gloss and merges them.
class Model {
  constructor(seed) { this.parts = []; this.rand = random(seed); this.seed = seed; }
  r(a = 0, b = 1) { return a + (b - a) * this.rand(); }
  add(geometry, color, { matrix = null, vary = .07, freq = 2.4, ao = 1, gloss = 0, bend = null, colorAt = null } = {}) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    if (g.attributes.uv) g.deleteAttribute('uv');
    const p = g.attributes.position, n = g.attributes.normal, count = p.count;
    const colors = new Float32Array(count * 3), aos = new Float32Array(count), glosses = new Float32Array(count);
    const base = typeof color === 'function' ? null : rgb(color), pos = V(), nor = V(), off = this.r(0, 50);
    for (let i = 0; i < count; i++) {
      pos.fromBufferAttribute(p, i); nor.fromBufferAttribute(n, i);
      if (bend) {
        const out = pos.clone().sub(bend.center).divide(bend.radii ?? V(1, 1, 1)).normalize();
        nor.lerp(out, bend.amount).normalize(); n.setXYZ(i, nor.x, nor.y, nor.z);
      }
      let c = colorAt ? colorAt(pos, nor) : base ?? color(pos, nor);
      if (typeof c === 'string' || typeof c === 'number') c = rgb(c);
      const k = 1 + (fbm(pos.x * freq + off, pos.y * freq, pos.z * freq) - .5) * 2 * vary;
      colors.set([c[0] * k, c[1] * k, c[2] * k], i * 3);
      aos[i] = typeof ao === 'function' ? ao(pos, nor) : ao;
      glosses[i] = gloss;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('aAO', new THREE.BufferAttribute(aos, 1));
    g.setAttribute('aGloss', new THREE.BufferAttribute(glosses, 1));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aAO', 'aGloss'].includes(name)) g.deleteAttribute(name);
    this.parts.push(g);
    return g;
  }
  build() {
    const g = mergeGeometries(this.parts);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox, p = g.attributes.position, h = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) h[i] = (p.getY(i) - min.y) / Math.max(1e-3, max.y - min.y);
    g.setAttribute('aHeight', new THREE.BufferAttribute(h, 1));
    g.computeBoundingSphere();
    return g;
  }
}
// Darker near the ground (contact occlusion).
const groundAO = (lo = .55, reach = .45) => p => lerp(lo, 1, smooth(0, reach, p.y));

// ---------------------------------------------------------------- shared pieces
function grassTuft(m, at, { count = 9, height = .32, spread = .16, color = '#7fb85a', tip = '#b6dc72' } = {}) {
  const blade = new THREE.ConeGeometry(.035, 1, 4, 3);
  blade.translate(0, .5, 0);
  for (let i = 0; i < count; i++) {
    const a = m.r(0, Math.PI * 2), d = m.r(0, spread), h = height * m.r(.6, 1.15);
    const pos = V(at.x + Math.cos(a) * d, at.y, at.z + Math.sin(a) * d);
    const lean = [m.r(-.35, .35), m.r(0, Math.PI * 2), m.r(-.35, .35)];
    m.add(blade, (p) => mix3(rgb(color), rgb(tip), smooth(at.y, at.y + h, p.y)), {
      matrix: compose(pos, [lean[0], lean[1], lean[2]], [m.r(.8, 1.3), h, m.r(.8, 1.3)]),
      ao: p => lerp(.6, 1, smooth(at.y, at.y + h * .7, p.y)), bend: { center: V(at.x, at.y - .3, at.z), amount: .55 }, vary: .1,
    });
  }
}
function pebble(m, at, size, color = '#bdb3a1') {
  m.add(blob(size, 2, .25, 1.6, m.r(0, 99)), color, { matrix: compose(at, [m.r(-.3, .3), m.r(0, 6), 0], [1, m.r(.45, .7), m.r(.8, 1.1)]), ao: groundAO(.6, size * .8), vary: .12, freq: 6 });
}
function moundOf(m, rx, rz, color, height = .1) {
  const g = blob(1, 4, .08, 1.4, m.r(0, 99));
  m.add(g, color, { matrix: compose(V(0, -height * .35, 0), [0, 0, 0], [rx, height, rz]), ao: p => lerp(.75, 1, smooth(-height * .3, height * .6, p.y)), vary: .1, freq: 1.6 });
}

// ---------------------------------------------------------------- the things
function tree(seed, { fruit = null } = {}) {
  const m = new Model(seed), bark = '#8d5d3d', barkDark = '#6c4430';
  // Trunk with a root flare and a gentle S-bend.
  const trunk = new THREE.CylinderGeometry(.15, .25, 2, 12, 10, true); trunk.translate(0, 1, 0);
  const tp = trunk.attributes.position, lean = m.r(-.08, .08);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i), flare = 1 + .7 * Math.exp(-y * 5);
    tp.setXYZ(i, x * flare + Math.sin(y * 1.6) * .07 + lean * y, y, z * flare);
  }
  trunk.computeVertexNormals();
  m.add(trunk, (p) => mix3(rgb(barkDark), rgb(bark), smooth(0, 1.4, p.y)), { ao: groundAO(.5, .6), vary: .14, freq: 5 });
  for (const side of [-1, 1]) {
    const b = new THREE.CylinderGeometry(.045, .085, .85, 7); b.translate(0, .42, 0);
    m.add(b, bark, { matrix: compose(V(side * .08, 1.45 + m.r(0, .2), 0), [m.r(-.3, .3), 0, -side * m.r(.6, .9)]), vary: .1 });
  }
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + m.r(0, .6); m.add(blob(.16, 1, .2, 2, i), barkDark, { matrix: compose(V(Math.cos(a) * .24, .04, Math.sin(a) * .24), [0, -a, 0], [1.5, .55, .7]), ao: groundAO(.5, .2) }); }
  // Canopy: one soft core plus many clumps, normals bent to the whole crown.
  const c = V(lean * 2.2, 2.6, 0), R = V(1.25, 1.0, 1.2), leafLow = rgb('#4f9443'), leafMid = rgb('#78b553'), leafTop = rgb('#b4d76a');
  const leaf = p => { const t = clamp01((p.y - (c.y - R.y)) / (2 * R.y)); return t < .55 ? mix3(leafLow, leafMid, t / .55) : mix3(leafMid, leafTop, (t - .55) / .45); };
  const crownAO = p => { const d = p.clone().sub(c).divide(R).length(); return clamp01(lerp(.35, 1.05, smooth(.3, 1.05, d)) * lerp(.78, 1, smooth(c.y - R.y, c.y + R.y * .4, p.y))); };
  const crown = { center: c, radii: R, amount: .62 };
  m.add(blob(1, 3, .1, 1.5, seed), leaf, { matrix: compose(c, [0, 0, 0], [R.x * .82, R.y * .82, R.z * .82]), ao: crownAO, bend: crown, vary: .06 });
  const clumps = 30;
  for (let i = 0; i < clumps; i++) {
    const y = 1 - (i + .5) / clumps * 1.75, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.399963 + m.r(-.3, .3);
    const dir = V(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), at = c.clone().add(dir.multiply(R).multiplyScalar(m.r(.68, .82)));
    const size = m.r(.36, .55) * (y < -.4 ? .85 : 1);
    const hue = m.r(-.06, .06);
    m.add(blob(size, 2, .16, 2.6, i + seed), p => { const l = leaf(p); return [l[0] * (1 + hue), l[1] * (1 + hue * .4), l[2]]; }, { matrix: compose(at, [m.r(0, 3), m.r(0, 3), 0], [1, m.r(.8, 1), 1]), ao: crownAO, bend: crown, vary: .08, freq: 4 });
  }
  if (fruit) for (let i = 0; i < 7; i++) {
    const y = m.r(-.2, .75), r = Math.sqrt(1 - y * y), a = m.r(0, Math.PI * 2);
    const at = c.clone().add(V(Math.cos(a) * r, y, Math.sin(a) * r).multiply(R).multiplyScalar(1.02));
    m.add(blob(.085, 2, .05, 2, i), fruit, { matrix: compose(at), gloss: .9, vary: .05 });
  }
  grassTuft(m, V(.3, 0, .25), { count: 8 }); grassTuft(m, V(-.35, 0, .2), { count: 6, height: .25 });
  return { geometry: m.build(), shadow: [1.35, 1.1] };
}

function pine(seed) {
  const m = new Model(seed);
  const trunk = new THREE.CylinderGeometry(.1, .17, 1, 10); trunk.translate(0, .5, 0);
  m.add(trunk, '#7a4f35', { ao: groundAO(.5, .4), vary: .12, freq: 5 });
  // Soft layered skirts: a smooth cone per tier with a ring of puffy needle
  // clumps along its hem, so the edge is scalloped rather than sharp.
  const tiers = 5, dark = rgb('#2c6a4a'), mid = rgb('#3f8f5e'), light = rgb('#86c47e');
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), radius = lerp(1.1, .4, k), height = lerp(1.0, .72, k), base = .6 + t * .55;
    const bottom = base - height / 2, top = base + height / 2;
    const tone = q => { const u = clamp01((q.y - bottom) / height); return mix3(mix3(dark, mid, u), light, smooth(.5, 1, u) * lerp(.5, .85, k)); };
    const ao = q => lerp(.5, 1, smooth(bottom - .05, top - height * .2, q.y));
    const bendTo = { center: V(0, bottom - height * .4, 0), amount: .5 };
    let g = welded(new THREE.ConeGeometry(radius * .9, height, 28, 4));
    m.add(g, tone, { matrix: compose(V(0, base, 0)), ao, bend: bendTo, vary: .07, freq: 5 });
    const clumps = Math.round(9 + radius * 9);
    for (let i = 0; i < clumps; i++) {
      const a = i / clumps * Math.PI * 2 + t * .7 + m.r(-.1, .1), r = radius * m.r(.78, .9);
      const at = V(Math.cos(a) * r, bottom + .1 + m.r(-.03, .05), Math.sin(a) * r);
      m.add(blob(radius * .3 * m.r(.85, 1.1), 2, .15, 2.5, i + t * 31), tone, { matrix: compose(at, [0, -a, m.r(-.2, .2)], [1.1, .62, .9]), ao, bend: bendTo, vary: .08, freq: 5 });
    }
  }
  m.add(blob(.13, 2, .1), mix3(mid, light, .35), { matrix: compose(V(0, .6 + tiers * .55 - .12, 0), [0, 0, 0], [.8, 1.5, .8]), bend: { center: V(0, .6 + tiers * .55 - .4, 0), amount: .4 } });
  grassTuft(m, V(.32, 0, .3), { count: 7, height: .24 });
  return { geometry: m.build(), shadow: [1.2, 1.05] };
}

// Roof colours, so a village is not a row of copies: [tiles, slab, light tiles, ridge, chimney].
export const ROOFS = [
  ['#d8664d', '#c4523f', '#e07a5c', '#b14735', '#c87556'],
  ['#6f8fb8', '#5b79a3', '#86a3c8', '#4f6c94', '#b9876a'],
  ['#6fa37a', '#5a8f67', '#86b88f', '#4c7d59', '#c08262'],
  ['#d9a24a', '#c48c3a', '#e6b660', '#b07a2e', '#c87556'],
];
function house(seed, { roof = 0 } = {}) {
  const m = new Model(seed), [roofA, roofB, roofC, ridgeColor, chimneyColor] = ROOFS[roof % ROOFS.length];
  const W = 2.0, D = 1.6, H = 1.45, rise = .95, wall = '#f6e7c9', wallShade = '#ead4ad', trim = '#fff8ea', wood = '#a96f46';
  m.add(box(W + .16, .24, D + .16, .06), '#bdb19c', { matrix: compose(V(0, .12, 0)), ao: groundAO(.55, .25), vary: .14, freq: 7 });
  m.add(box(W, H, D, .07), p => mix3(rgb(wallShade), rgb(wall), smooth(.2, 1.2, p.y)), { matrix: compose(V(0, .24 + H / 2, 0)), ao: groundAO(.65, .7), vary: .05 });
  // Gables at the left and right, extruded along x.
  const gable = new THREE.Shape(); gable.moveTo(-D / 2, 0); gable.lineTo(D / 2, 0); gable.lineTo(0, rise); gable.lineTo(-D / 2, 0);
  const prism = new THREE.ExtrudeGeometry(gable, { depth: W, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 });
  prism.translate(0, 0, -W / 2); prism.rotateY(Math.PI / 2);
  m.add(prism, wall, { matrix: compose(V(0, .24 + H, 0)), vary: .05 });
  // Roof slabs with rows of tiles.
  const half = D / 2 + .22, slope = Math.atan2(rise, D / 2), len = Math.hypot(half, rise + .12) + .05, top = .24 + H + rise + .1;
  for (const side of [-1, 1]) {
    const frame = M().makeRotationX(side * slope), centre = V(0, top - Math.sin(slope) * len / 2, side * Math.cos(slope) * len / 2);
    const place = (local) => M().makeTranslation(centre.x, centre.y, centre.z).multiply(frame).multiply(local);
    m.add(box(W + .5, .12, len, .05), roofB, { matrix: place(M()), vary: .08 });
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const v = (i + .5) / rows - .5, color = i % 2 ? roofA : roofC;
      m.add(box(W + .52, .07, len / rows * 1.05, .03), color, { matrix: place(M().makeTranslation(0, .07 + i * .004, v * len * side)), vary: .1, freq: 5,
        ao: p => lerp(.8, 1, smooth(0, .3, Math.abs(Math.sin((p.x + .3) * 9)))) });
    }
  }
  const ridge = new THREE.CylinderGeometry(.09, .09, W + .55, 10); ridge.rotateZ(Math.PI / 2);
  m.add(ridge, ridgeColor, { matrix: compose(V(0, top + .07, 0)) });
  // Chimney.
  m.add(box(.32, .8, .32, .04), chimneyColor, { matrix: compose(V(.55, top + .05, -.35)), vary: .18, freq: 9 });
  m.add(box(.42, .1, .42, .03), '#9e5944', { matrix: compose(V(.55, top + .48, -.35)) });
  // Door, step and knob on the front (+z).
  const front = D / 2;
  m.add(box(.58, .95, .06, .05), trim, { matrix: compose(V(-.45, .24 + .46, front + .02)) });
  m.add(box(.46, .85, .08, .06), p => mix3(rgb('#8b5636'), rgb(wood), smooth(.3, 1.1, p.y)), { matrix: compose(V(-.45, .24 + .43, front + .04)), vary: .12, freq: 8 });
  m.add(blob(.04, 1, 0), '#f1c45b', { matrix: compose(V(-.3, .66, front + .1)), gloss: 1 });
  m.add(box(.72, .1, .32, .04), '#c6bba6', { matrix: compose(V(-.45, .05, front + .2)), ao: groundAO(.6, .1) });
  // Window with frame, panes, mullions and a flower box.
  const wx = .45, wy = .24 + .82, wz = front + .03;
  m.add(box(.62, .62, .07, .05), trim, { matrix: compose(V(wx, wy, wz)) });
  m.add(box(.5, .5, .08, .03), p => mix3(rgb('#8fc4dc'), rgb('#d7f0f6'), smooth(wy - .25, wy + .25, p.y + (p.x - wx) * .5)), { matrix: compose(V(wx, wy, wz + .01)), gloss: .9, vary: .02 });
  m.add(box(.05, .52, .1, .02), trim, { matrix: compose(V(wx, wy, wz + .02)) });
  m.add(box(.52, .05, .1, .02), trim, { matrix: compose(V(wx, wy, wz + .02)) });
  for (const side of [-1, 1]) m.add(box(.17, .6, .05, .03), '#6f9c8a', { matrix: compose(V(wx + side * .42, wy, wz)), vary: .08 });
  m.add(box(.66, .14, .18, .04), '#a8653f', { matrix: compose(V(wx, wy - .4, wz + .08)), vary: .1 });
  for (let i = 0; i < 6; i++) {
    const at = V(wx - .26 + i * .105, wy - .3 + m.r(0, .05), wz + .1 + m.r(-.03, .03));
    m.add(blob(.07, 1, .2, 2, i), '#6ea54e', { matrix: compose(at.clone().add(V(0, -.03, 0)), [0, 0, 0], [1.2, .8, 1]) });
    m.add(blob(.05, 1, .1, 2, i), i % 2 ? '#f48fb1' : '#ffd166', { matrix: compose(at.clone().add(V(0, .04, .02))), gloss: .3 });
  }
  // Round window in the gable.
  const round = new THREE.CylinderGeometry(.16, .16, .06, 18); round.rotateZ(Math.PI / 2);
  m.add(round, trim, { matrix: compose(V(W / 2 + .02, .24 + H + .35, 0)) });
  const pane = new THREE.CylinderGeometry(.11, .11, .07, 18); pane.rotateZ(Math.PI / 2);
  m.add(pane, '#a9d6e6', { matrix: compose(V(W / 2 + .03, .24 + H + .35, 0)), gloss: .9 });
  // A bush and stepping stones.
  for (let i = 0; i < 4; i++) m.add(blob(m.r(.22, .3), 2, .15, 2.5, i), p => mix3(rgb('#4f9443'), rgb('#9ccc63'), smooth(0, .55, p.y)), { matrix: compose(V(-1.1 + m.r(-.1, .15), .18 + m.r(0, .1), .6 + m.r(-.25, .15))), ao: groundAO(.5, .4), bend: { center: V(-1.1, 0, .6), amount: .5 } });
  for (let i = 0; i < 3; i++) pebble(m, V(-.45 + m.r(-.1, .1), .02, front + .55 + i * .32), .17, '#cfc4af');
  grassTuft(m, V(1.05, 0, .75), { count: 8 }); grassTuft(m, V(.2, 0, .95), { count: 6, height: .22 });
  return { geometry: m.build(), shadow: [1.6, 1.3] };
}

function flower(seed) {
  const m = new Model(seed);
  // A low rosette of leaves at the root, not a patch of lawn: the map is the ground.
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + m.r(-.2, .2), d = m.r(.12, .3);
    m.add(new THREE.SphereGeometry(1, 12, 8), p => mix3(rgb('#4e8f3e'), rgb('#9acb6c'), smooth(0, .12, p.y)),
      { matrix: compose(V(Math.cos(a) * d, .04, Math.sin(a) * d), [m.r(.1, .35), -a, 0], [.2, .045, .085]), ao: groundAO(.6, .1), vary: .06 });
  }
  const heads = [
    { at: [-.28, .95, .05], color: ['#e8708f', '#ffc2d1'], petals: 6, size: .2 },
    { at: [.18, 1.22, -.12], color: ['#f2a93b', '#ffe08a'], petals: 8, size: .19 },
    { at: [.42, .78, .2], color: ['#9b7fd6', '#d6c8f5'], petals: 5, size: .18 },
  ];
  for (const [index, h] of heads.entries()) {
    const top = V(...h.at), root = V(h.at[0] * .4, .05, h.at[2] * .4);
    const mid = root.clone().lerp(top, .5).add(V(m.r(-.12, .12), 0, m.r(-.08, .08)));
    m.add(tube([root.toArray(), mid.toArray(), top.toArray()], .028, 12, 6), p => mix3(rgb('#4f8a3c'), rgb('#7fb850'), smooth(0, 1, p.y)), { ao: groundAO(.6, .3) });
    for (const side of [-1, 1]) {
      const leaf = new THREE.SphereGeometry(1, 12, 8);
      const at = root.clone().lerp(mid, .6), yaw = m.r(0, Math.PI * 2);
      m.add(leaf, p => mix3(rgb('#4e8f3e'), rgb('#94c86a'), smooth(at.y - .05, at.y + .12, p.y)), {
        matrix: compose(at.clone().add(V(Math.cos(yaw) * side * .13, 0, Math.sin(yaw) * side * .13)), [side * .5, yaw, 0], [.17, .035, .07]), vary: .05 });
    }
    // Petals: a cup of flattened ellipsoids, darker towards the centre.
    const face = [m.r(-.5, -.25), m.r(0, Math.PI * 2), 0];
    const headFrame = compose(top, face);
    const inner = rgb(h.color[0]), outer = rgb(h.color[1]);
    for (let i = 0; i < h.petals; i++) {
      const a = i / h.petals * Math.PI * 2 + index, petal = new THREE.SphereGeometry(1, 12, 8);
      petal.scale(h.size * .62, h.size * .1, h.size * .3); petal.translate(h.size * .6, 0, 0); petal.rotateZ(.32); petal.rotateY(a);
      const local = new THREE.Matrix4().copy(headFrame);
      m.add(petal, p => { const d = p.distanceTo(top) / (h.size * 1.2); return mix3(inner, outer, smooth(.1, .9, d)); }, { matrix: local, vary: .05, gloss: .15 });
    }
    const centre = blob(h.size * .32, 2, .2, 4, index); centre.scale(1, .6, 1);
    m.add(centre, '#f0b030', { matrix: M().copy(headFrame).multiply(M().makeTranslation(0, h.size * .08, 0)), vary: .25, freq: 14, gloss: .2 });
  }
  // A bud and small daisies in the grass.
  m.add(blob(.07, 1, .1), '#f6a5bd', { matrix: compose(V(-.05, .55, .32), [0, 0, 0], [.8, 1.3, .8]) });
  for (let i = 0; i < 4; i++) {
    const at = V(m.r(-.6, .6), .1, m.r(-.35, .45));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; m.add(new THREE.SphereGeometry(.05, 6, 4), '#fffaf0', { matrix: compose(at.clone().add(V(Math.cos(a) * .045, 0, Math.sin(a) * .045)), [0, -a, 0], [1, .35, .55]) }); }
    m.add(new THREE.SphereGeometry(.025, 6, 4), '#f5c242', { matrix: compose(at.clone().add(V(0, .015, 0))) });
  }
  grassTuft(m, V(-.5, .02, -.2), { count: 7, height: .26 }); grassTuft(m, V(.55, .02, -.15), { count: 6, height: .22 });
  return { geometry: m.build(), shadow: [.95, .75] };
}

function blobShape(rx, rz, seed, wobble = .12, n = 48) {
  const s = new THREE.Shape();
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2, k = 1 + (noise3(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, seed) - .5) * 2 * wobble;
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * rz * k;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  return s;
}
function water(m, rx, rz, y, { deep = '#3f97bf', shallow = '#8fd3df', edge = '#c4ece9' } = {}) {
  const g = new THREE.ShapeGeometry(blobShape(rx, rz, m.seed % 97), 24); g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  m.add(g, p => { const d = Math.hypot(p.x / rx, p.z / rz); return d > .82 ? mix3(rgb(shallow), rgb(edge), smooth(.82, 1, d)) : mix3(rgb(deep), rgb(shallow), smooth(.1, .82, d)); }, { gloss: 1, vary: .04, freq: 3 });
}
// A ribbon along x with rounded ends; v runs -1..1 across it.
function ribbon(L, halfWidth, centre, height, segments = 48, across = 8) {
  const g = new THREE.PlaneGeometry(L, 2, segments, across); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), v = p.getZ(i), t = Math.abs(x) / (L / 2), end = Math.max(0, t - .78) / .22;
    const w = halfWidth(x) * Math.sqrt(Math.max(0, 1 - end * end));
    p.setXYZ(i, x, height(x, v), centre(x) + v * w);
  }
  g.computeVertexNormals();
  return g;
}
function pond(seed) {
  const m = new Model(seed);
  // No lawn: a shallow sandy basin sits straight on the paper.
  m.add(blob(1, 4, .07, 1.3, seed), p => mix3(rgb('#cdbb9c'), rgb('#e8dcc4'), smooth(-.02, .05, p.y)), { matrix: compose(V(0, -.02, 0), [0, 0, 0], [1.62, .08, 1.1]), ao: groundAO(.7, .06), vary: .1, freq: 4 });
  water(m, 1.42, .93, .07);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + m.r(-.1, .1), k = m.r(.97, 1.08);
    pebble(m, V(Math.cos(a) * 1.45 * k, .05, Math.sin(a) * .95 * k), m.r(.1, .19), m.rand() < .3 ? '#a9a497' : '#c3b9a6');
  }
  for (let i = 0; i < 3; i++) {
    const pad = new THREE.CylinderGeometry(.2, .2, .025, 20, 1, false, .35, Math.PI * 2 - .35);
    const at = V(m.r(-.8, .5), .09, m.r(-.4, .4));
    m.add(pad, p => mix3(rgb('#4f9a48'), rgb('#86c766'), smooth(-.2, .2, p.x - at.x)), { matrix: compose(at, [0, m.r(0, 6), 0], m.r(.8, 1.2)), gloss: .4 });
    if (i === 0) for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; const petal = new THREE.SphereGeometry(1, 10, 6); petal.scale(.08, .03, .04); petal.translate(.06, 0, 0); petal.rotateZ(.5); petal.rotateY(a);
      m.add(petal, '#f7a9c4', { matrix: compose(at.clone().add(V(0, .06, 0))), gloss: .2 }); }
  }
  // Reeds and cattails growing out of the stones at one end.
  const reedAt = V(1.2, .04, -.5);
  grassTuft(m, reedAt, { count: 12, height: .75, spread: .2, color: '#5f9a45', tip: '#a8cc6a' });
  for (let i = 0; i < 3; i++) {
    const at = reedAt.clone().add(V(m.r(-.15, .15), 0, m.r(-.1, .15))), h = m.r(.75, 1);
    m.add(new THREE.CylinderGeometry(.012, .018, h, 5).translate(0, h / 2, 0), '#6e9c49', { matrix: compose(at) });
    m.add(new THREE.CapsuleGeometry(.04, .16, 4, 8), '#8a5a36', { matrix: compose(at.clone().add(V(0, h - .05, 0))), vary: .1 });
  }
  return { geometry: m.build(), shadow: [1.75, 1.2] };
}

function stones(seed) {
  const m = new Model(seed);
  for (let i = 0; i < 5; i++) {
    const at = V(-1.1 + i * .55, .02, Math.sin(i * 1.3) * .25), size = m.r(.24, .32);
    const moss = rgb('#8cbf62'), rock = rgb(m.rand() < .5 ? '#cbbfa8' : '#bfb6a6');
    m.add(blob(size, 3, .18, 1.6, i + seed), p => mix3(rock, moss, smooth(.62, .75, noise3(p.x * 6, p.y * 6, p.z * 6)) * smooth(at.y, at.y + size * .5, p.y)),
      { matrix: compose(at, [0, m.r(0, 6), 0], [1.15, .42, .9]), ao: groundAO(.55, .12), vary: .12, freq: 7 });
    if (i < 4) grassTuft(m, at.clone().add(V(.28, 0, m.r(-.25, .25))), { count: 5, height: .2, spread: .1 });
    pebble(m, at.clone().add(V(m.r(-.3, .3), 0, m.r(.2, .35))), .05);
  }
  return { geometry: m.build(), shadow: [1.6, .8] };
}

// span: half length. A road running into the screen is foreshortened, so the
// map asks for a longer bridge there to keep it readable.
function bridge(seed, { span = 1.4 } = {}) {
  const m = new Model(seed), arch = .5 + .12 * (span - 1.4), deck = .9;
  const yAt = x => .12 + arch * (1 - (x / span) ** 2), slopeAt = x => Math.atan(-2 * arch * x / span ** 2);
  const planks = Math.round(13 * span / 1.4);
  for (let i = 0; i < planks; i++) {
    const x = -span + (i + .5) / planks * 2 * span, tone = m.rand();
    m.add(box(2 * span / planks * .92, .07, deck, .025), tone < .33 ? '#b9824f' : tone < .66 ? '#a8723f' : '#c39461', { matrix: compose(V(x, yAt(x), 0), [0, 0, slopeAt(x)]), vary: .14, freq: 9 });
  }
  const arc = (z, lift, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const x = -span * 1.05 + i / n * span * 2.1; return [x, yAt(x) + lift, z]; });
  for (const z of [-deck / 2, deck / 2]) {
    m.add(tube(arc(z, -.05), .055, 24, 8), '#8d5a37', { vary: .1 });
    m.add(tube(arc(z, .42), .04, 24, 8), '#b98250', { vary: .1, gloss: .2 });
    for (let i = 0, n = Math.round(5 * span / 1.4); i < n; i++) { const x = -span + .15 + i * (2 * span - .3) / (n - 1); m.add(new THREE.CylinderGeometry(.035, .04, .45, 8).translate(0, .22, 0), '#9c6a40', { matrix: compose(V(x, yAt(x) - .02, z)) }); }
    for (const x of [-span * 1.02, span * 1.02]) m.add(new THREE.CylinderGeometry(.06, .07, .62, 10).translate(0, .31, 0), '#8d5a37', { matrix: compose(V(x, 0, z)), ao: groundAO(.55, .3) });
  }
  return { geometry: m.build(), shadow: [span + .2, .7] };
}

function stream(seed, L = 3.4, Wd = .75) {
  const m = new Model(seed), centre = x => Math.sin(x * 1.6 + seed) * .12;
  // A wet sandy bed a little wider than the water, then the water itself.
  m.add(ribbon(L + .25, x => Wd / 2 + .13 + Math.sin(x * 3.1 + seed) * .03, centre, () => .015), '#dccdb0', { ao: .85, vary: .1, freq: 4 });
  m.add(ribbon(L, () => Wd / 2, centre, (x, v) => .05 + .012 * (1 - v * v)), (q) => {
    const across = Math.abs(q.z - centre(q.x)) / (Wd / 2);
    return mix3(rgb('#3f97bf'), rgb('#bfeae6'), smooth(.15, 1, across));
  }, { gloss: 1, vary: .05 });
  for (let i = 0, n = Math.round(L * 2.5); i < n; i++) {
    const x = -L / 2 + .25 + m.r(0, Math.max(.1, L - .5)), side = m.rand() < .5 ? -1 : 1, z = centre(x) + side * (Wd / 2 + m.r(.02, .12));
    pebble(m, V(x, .03, z), m.r(.06, .13), m.rand() < .4 ? '#a9a497' : '#c6bca9');
  }
  grassTuft(m, V(-L * .2, .02, centre(-L * .2) + Wd / 2 + .18), { count: 6, height: .3 });
  grassTuft(m, V(L * .26, .02, centre(L * .26) - Wd / 2 - .18), { count: 6, height: .28 });
  return { geometry: m.build(), shadow: [L / 2 + .1, .6] };
}

function road(seed, L = 3.4, Wd = .6) {
  const m = new Model(seed);
  // Packed earth with soft, uneven edges and two wheel ruts.
  const half = x => Wd / 2 + (noise3(x * 2.2 + seed, 0, 0) - .5) * .1;
  m.add(ribbon(L, half, () => 0, (x, v) => .02 + .035 * (1 - v * v)), q => {
    const z = Math.abs(q.z) / (Wd / 2), rut = Math.exp(-(((z - .45) / .12) ** 2));
    return mix3(mix3(rgb('#dcc29a'), rgb('#c9a97c'), z), rgb('#a88660'), rut * .75);
  }, { ao: q => lerp(.8, 1, smooth(.01, .04, q.y)), vary: .1, freq: 6 });
  for (let i = 0, n = Math.round(L * 1.2); i < n; i++) pebble(m, V(-L / 2 + .3 + m.r(0, Math.max(.1, L - .6)), .045, m.r(-Wd / 2, Wd / 2)), m.r(.03, .06), '#b5a68d');
  for (let i = 0, n = Math.max(1, Math.floor((L - .6) / .52)); i < n; i++) pebble(m, V(-L / 2 + .4 + i * .52, .02, (i % 2 ? 1 : -1) * (Wd / 2 + .05)), m.r(.05, .08), '#c9bda6');
  grassTuft(m, V(-L * .26, .01, Wd / 2 + .07), { count: 4, height: .18, spread: .08 });
  grassTuft(m, V(L * .32, .01, -Wd / 2 - .07), { count: 4, height: .16, spread: .08 });
  return { geometry: m.build(), shadow: [L / 2, .45] };
}

// ---------------------------------------------------------------- group pieces
// A network (roads, streams) as one surface: a grid clipped to a smooth union
// of its segments (a soft minimum of distances), so pieces that meet flow into
// each other with rounded corners and there is no seam or overlap at a junction.
function netField(segs, K, seed, wobble = .08) {
  const dseg = (x, z, [ax, az, bx, bz]) => {
    const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(x - ax - vx * t, z - az - vz * t);
  };
  // Exponential soft minimum: a fillet of about K where two segments meet.
  const field = (x, z) => { let sum = 0; for (const g of segs) sum += Math.exp(-dseg(x, z, g) / K * 4); return -Math.log(Math.max(sum, 1e-30)) * K / 4; };
  const shaped = (x, z) => field(x, z) - (noise3(x * 2.2 + seed, z * 2.2, 3) - .5) * wobble;
  const nearest = (x, z) => {
    let best = null, bd = Infinity;
    for (const [ax, az, bx, bz] of segs) {
      const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1))), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(x - px, z - pz);
      if (d < bd) { bd = d; best = [px, pz]; }
    }
    return best;
  };
  return { field, shaped, nearest };
}
function netSurface(segs, net, limit, height, step = .16) {
  const inside = (x, z) => net.shaped(x, z) <= limit;
  // The grid sits on world multiples of the step, so tiles built from
  // different subsets of a network share their vertices and join exactly.
  const xs = segs.flatMap(g => [g[0], g[2]]), zs = segs.flatMap(g => [g[1], g[3]]), pad = limit + .4;
  const x0 = Math.floor((Math.min(...xs) - pad) / step) * step, z0 = Math.floor((Math.min(...zs) - pad) / step) * step;
  const nx = Math.ceil((Math.max(...xs) + pad - x0) / step), nz = Math.ceil((Math.max(...zs) + pad - z0) / step);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), mark = new Uint8Array((nx + 1) * (nz + 1));
  // Only vertices near a centre line can be inside; skip the field elsewhere.
  const near = (x, z) => segs.some(([ax, az, bx, bz]) => {
    const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(x - ax - vx * t, z - az - vz * t) < limit + .5;
  });
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    if (near(x, z) && inside(x, z)) mark[j * (nx + 1) + i] = 1;
  }
  const used = new Uint8Array(mark.length);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i;
    if (mark[a] || mark[a + 1] || mark[a + nx + 1] || mark[a + nx + 2]) used[a] = used[a + 1] = used[a + nx + 1] = used[a + nx + 2] = 1;
  }
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    let x = x0 + i * step, z = z0 + j * step;
    const k = j * (nx + 1) + i;
    if (!used[k]) continue;
    if (!mark[k]) {
      // Pull an outside vertex onto the edge along the way to its centre line.
      const [cx, cz] = net.nearest(x, z); let lo = 0, hi = 1;
      for (let n = 0; n < 12; n++) { const t = (lo + hi) / 2; inside(cx + (x - cx) * t, cz + (z - cz) * t) ? (lo = t) : (hi = t); }
      x = cx + (x - cx) * lo; z = cz + (z - cz) * lo;
    }
    pos.set([x, height(net.field(x, z)), z], k * 3);
  }
  const index = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (mark[a] || mark[b] || mark[c]) index.push(a, c, b);
    if (mark[b] || mark[c] || mark[d]) index.push(b, c, d);
  }
  // Keep only the vertices a triangle uses.
  const remap = new Int32Array(mark.length).fill(-1), kept = [];
  const compact = index.map(k => (remap[k] < 0 ? (remap[k] = kept.push(k) - 1) : remap[k]));
  const out = new Float32Array(kept.length * 3); kept.forEach((k, i) => out.set(pos.subarray(k * 3, k * 3 + 3), i * 3));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3)); g.setIndex(compact);
  const normals = new Float32Array(out.length); for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return g;
}
function roadnet(seed, { segs = [[-1.5, 0, 1.5, 0]], width = 1 } = {}) {
  const m = new Model(seed), hw = width / 2, net = netField(segs, .22, seed), field = net.field;
  const g = netSurface(segs, net, hw, d => .02 + .03 * (1 - Math.min(1, (d / hw) ** 2)));
  m.add(g, q => {
    const z = Math.min(1, field(q.x, q.z) / hw), rut = Math.exp(-(((z - .45) / .14) ** 2));
    return mix3(mix3(rgb('#dcc29a'), rgb('#c9a97c'), z), rgb('#a88660'), rut * .5);
  }, { ao: q => lerp(.8, 1, smooth(.01, .04, q.y)), vary: .1, freq: 6 });
  // A few pebbles and tufts along the way, never in a junction; seeded by the
  // segment so every tile that holds it scatters the same ones.
  for (const [ax, az, bx, bz] of segs) {
    m.rand = random(seed + Math.round(ax * 97 + az * 131 + bx * 173 + bz * 211));
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1);
    for (let i = 0, n = Math.round(L * .8); i < n; i++) {
      const t = m.r(.25, .75), side = m.r(-.6, .6) * hw;
      pebble(m, V(ax + (bx - ax) * t - uz * side, .05, az + (bz - az) * t + ux * side), m.r(.03, .06), '#b5a68d');
    }
    if (L > 2 && m.rand() < .6) { const t = m.r(.3, .7), s = m.rand() < .5 ? -1 : 1; grassTuft(m, V(ax + (bx - ax) * t - uz * s * (hw + .08), .01, az + (bz - az) * t + ux * s * (hw + .08)), { count: 4, height: .18, spread: .08 }); }
  }
  return { geometry: m.build(), shadow: null };
}

// A low picket fence from x=0 to x=L.
function fence(seed, { length: L = 2 } = {}) {
  const m = new Model(seed), white = '#e3bd86', shade = '#b98a5a';
  const posts = Math.max(2, Math.round(L / .3) + 1);
  for (let i = 0; i < posts; i++) {
    const x = i / (posts - 1) * L, h = .5 + m.r(-.03, .03);
    m.add(box(.08, h, .06, .025), p => mix3(rgb(shade), rgb(white), smooth(0, h, p.y)), { matrix: compose(V(x, h / 2, 0), [0, 0, m.r(-.05, .05)]), ao: groundAO(.6, .2), vary: .06 });
    const tip = new THREE.ConeGeometry(.05, .09, 4); tip.rotateY(Math.PI / 4);
    m.add(tip, white, { matrix: compose(V(x, h + .04, 0)) });
  }
  for (const y of [.18, .38]) m.add(box(L + .1, .055, .04, .015), white, { matrix: compose(V(L / 2, y, -.04)), vary: .05 });
  for (let i = 0; i < Math.round(L * 2); i++) grassTuft(m, V(m.r(0, L), 0, m.r(.05, .15)), { count: 3, height: .16, spread: .05 });
  return { geometry: m.build(), shadow: null };
}

function well(seed) {
  const m = new Model(seed), R = .55;
  // A ring of rounded stones, two courses high, around dark water.
  for (let course = 0; course < 2; course++) for (let i = 0; i < 11; i++) {
    const a = (i + course * .5) / 11 * Math.PI * 2;
    m.add(blob(.2, 2, .14, 2, i + course * 11), m.rand() < .4 ? '#b9b0a0' : '#cdc3b0', { matrix: compose(V(Math.cos(a) * R, .13 + course * .22, Math.sin(a) * R), [0, -a, 0], [1, .62, .75]), ao: groundAO(.55, .25), vary: .1, freq: 6 });
  }
  const pool = new THREE.CircleGeometry(R * .78, 20); pool.rotateX(-Math.PI / 2);
  m.add(pool, '#3f7f9f', { matrix: compose(V(0, .3, 0)), gloss: 1 });
  for (const side of [-1, 1]) m.add(box(.09, 1.1, .09, .03), '#9c6a40', { matrix: compose(V(side * R * .95, .3 + .55, 0)), vary: .1 });
  const axle = new THREE.CylinderGeometry(.04, .04, R * 2, 8); axle.rotateZ(Math.PI / 2);
  m.add(axle, '#8d5a37', { matrix: compose(V(0, 1.05, 0)) });
  for (const side of [-1, 1]) m.add(box(R * 2.6, .07, .62, .03), side < 0 ? '#c4523f' : '#d8664d', { matrix: compose(V(0, 1.5 - .14, side * .22), [side * .55, 0, 0]), vary: .08 });
  m.add(new THREE.CylinderGeometry(.11, .09, .16, 10), '#a8723f', { matrix: compose(V(.12, .72, 0)), vary: .1 });
  m.add(tube([[.12, .8, 0], [.1, .95, 0], [0, 1.03, 0]], .008, 6, 4), '#6b5440');
  grassTuft(m, V(.55, 0, .5), { count: 6, height: .22 });
  return { geometry: m.build(), shadow: [.85, .75] };
}

function lamp(seed) {
  const m = new Model(seed), h = 1.9;
  m.add(new THREE.CylinderGeometry(.06, .09, h, 10).translate(0, h / 2, 0), p => mix3(rgb('#4c5560'), rgb('#6d7884'), smooth(0, h, p.y)), { ao: groundAO(.6, .3), vary: .05 });
  m.add(new THREE.CylinderGeometry(.13, .16, .12, 10), '#4c5560', { matrix: compose(V(0, .06, 0)), ao: groundAO(.6, .1) });
  const arm = new THREE.TorusGeometry(.16, .025, 6, 12, Math.PI);
  m.add(arm, '#4c5560', { matrix: compose(V(.16, h, 0)) });
  m.add(blob(.15, 2, .02), '#ffe6a0', { matrix: compose(V(.32, h - .2, 0), [0, 0, 0], [1, 1.15, 1]), gloss: .6, ao: 1.15, vary: .02 });
  m.add(new THREE.ConeGeometry(.2, .14, 10), '#4c5560', { matrix: compose(V(.32, h - .02, 0)) });
  grassTuft(m, V(.1, 0, .12), { count: 4, height: .18, spread: .06 });
  return { geometry: m.build(), shadow: [.4, .3] };
}

function signpost(seed) {
  const m = new Model(seed), h = 1.55;
  m.add(box(.1, h, .1, .03), p => mix3(rgb('#8d5a37'), rgb('#a8723f'), smooth(0, h, p.y)), { matrix: compose(V(0, h / 2, 0)), ao: groundAO(.55, .3), vary: .12, freq: 8 });
  const arrow = (y, yaw, color) => {
    const s = new THREE.Shape(); s.moveTo(0, -.1); s.lineTo(.55, -.1); s.lineTo(.68, 0); s.lineTo(.55, .1); s.lineTo(0, .1); s.lineTo(0, -.1);
    const g = new THREE.ExtrudeGeometry(s, { depth: .05, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, bevelSegments: 1 });
    g.translate(-.06, 0, -.025);
    m.add(g, color, { matrix: compose(V(0, y, 0), [0, yaw, 0]), vary: .1, freq: 7 });
  };
  arrow(h - .18, m.r(-.3, .3), '#e8c98f'); arrow(h - .48, Math.PI + m.r(-.4, .4), '#dcb97a'); arrow(h - .76, m.r(1.2, 1.9), '#e8c98f');
  m.add(new THREE.ConeGeometry(.08, .1, 4).rotateY(Math.PI / 4), '#7a4f35', { matrix: compose(V(0, h + .05, 0)) });
  for (let i = 0; i < 3; i++) pebble(m, V(m.r(-.2, .2), .02, m.r(-.2, .2)), .07);
  grassTuft(m, V(-.15, 0, .12), { count: 5, height: .2 });
  return { geometry: m.build(), shadow: [.5, .35] };
}

// Water gathered into one body: overlapping discs around each word's spot
// (ground units). Colour depends only on the distance to the nearest spot, so
// overlaps agree and the water reads as one shape.
function lake(seed, { points = [[0, 0]] } = {}) {
  const m = new Model(seed), RX = 2.1, RZ = 2.9;
  // Fill between neighbouring spots so the discs flow into one body.
  const spots = points.slice();
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const [ax, az] = points[i], [bx, bz] = points[j];
    if (Math.hypot((bx - ax) / RX, (bz - az) / RZ) < 2.4) spots.push([(ax + bx) / 2, (az + bz) / 2]);
  }
  const metric = (x, z, [px, pz]) => Math.hypot((x - px) / RX, (z - pz) / RZ) * (1 + (noise3(x * .9 + seed, z * .9, 1) - .5) * .16);
  const near = (x, z) => Math.min(...spots.map(spot => metric(x, z, spot)));
  // One continuous surface per layer: a grid clipped to the outline, outline
  // vertices pulled onto the shore, so colour flows smoothly across the lake.
  const surface = (limit, y) => {
    const xs = spots.map(p => p[0]), zs = spots.map(p => p[1]), step = .2;
    const x0 = Math.min(...xs) - RX * limit - .4, z0 = Math.min(...zs) - RZ * limit - .4;
    const nx = Math.ceil((Math.max(...xs) + RX * limit + .4 - x0) / step), nz = Math.ceil((Math.max(...zs) + RZ * limit + .4 - z0) / step);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3), inside = new Uint8Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      let x = x0 + i * step, z = z0 + j * step;
      const k = j * (nx + 1) + i;
      if (near(x, z) <= limit) inside[k] = 1;
      else {
        const c = spots.reduce((a, b) => (metric(x, z, b) < metric(x, z, a) ? b : a));
        let lo = 0, hi = 1;
        for (let n = 0; n < 12; n++) { const t = (lo + hi) / 2; near(c[0] + (x - c[0]) * t, c[1] + (z - c[1]) * t) <= limit ? (lo = t) : (hi = t); }
        x = c[0] + (x - c[0]) * lo; z = c[1] + (z - c[1]) * lo;
      }
      pos.set([x, y, z], k * 3);
    }
    const index = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      if (inside[a] || inside[b] || inside[c]) index.push(a, c, b);
      if (inside[b] || inside[c] || inside[d]) index.push(b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(index);
    const normals = new Float32Array(pos.length); for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    return g;
  };
  m.add(surface(1.14, .01), q => mix3(rgb('#e4d6bb'), rgb('#cdbb9c'), smooth(.95, 1.12, near(q.x, q.z))), { ao: .9, vary: .06, freq: 3 });
  m.add(surface(1, .05), q => { const d = near(q.x, q.z); return d > .78 ? mix3(rgb('#6cc0d6'), rgb('#bfe9e6'), smooth(.78, 1, d)) : mix3(rgb('#2a7fb0'), rgb('#6cc0d6'), smooth(.25, .78, d)); },
    { gloss: 1, vary: .04, freq: 2 });
  const R = RX;
  // Stones only where the shore is the outside of the whole lake.
  const shore = [];
  for (const [px, pz] of points) for (let k = 0; k < 14; k++) {
    const a = k / 14 * Math.PI * 2 + m.r(-.1, .1), x = px + Math.cos(a) * (RX + .12), z = pz + Math.sin(a) * (RZ + .12);
    if (near(x, z) > 1.02) shore.push([x, z, a]);
  }
  for (const [x, z] of shore) if (m.rand() < .7) pebble(m, V(x, .04, z), m.r(.09, .17), m.rand() < .3 ? '#a9a497' : '#c3b9a6');
  // Lily pads in open water, reeds on a couple of shores, a little boat on a big lake.
  for (let i = 0; i < Math.min(8, points.length + 2); i++) {
    const [px, pz] = points[Math.floor(m.r(0, points.length))], at = V(px + m.r(-.7, .7), .07, pz + m.r(-.5, .5));
    if (near(at.x, at.z) > .7) continue;
    m.add(new THREE.CylinderGeometry(.2, .2, .025, 20, 1, false, .35, Math.PI * 2 - .35), p => mix3(rgb('#4f9a48'), rgb('#86c766'), smooth(-.2, .2, p.x - at.x)), { matrix: compose(at, [0, m.r(0, 6), 0], m.r(.8, 1.2)), gloss: .4 });
  }
  for (let i = 0; i < Math.min(3, Math.ceil(shore.length / 12)); i++) {
    const [x, z] = shore[Math.floor(m.r(0, shore.length))] ?? [0, 0];
    grassTuft(m, V(x, .04, z), { count: 10, height: .7, spread: .2, color: '#5f9a45', tip: '#a8cc6a' });
    const h = m.r(.7, .95);
    m.add(new THREE.CylinderGeometry(.012, .018, h, 5).translate(0, h / 2, 0), '#6e9c49', { matrix: compose(V(x + .08, .04, z)) });
    m.add(new THREE.CapsuleGeometry(.04, .16, 4, 8), '#8a5a36', { matrix: compose(V(x + .08, .04 + h - .05, z)), vary: .1 });
  }
  if (points.length >= 6) {
    const [px, pz] = points[Math.floor(points.length / 2)], hull = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    m.add(hull, '#b9824f', { matrix: compose(V(px + .2, .2, pz), [Math.PI, m.r(0, 6), 0], [.6, .2, .25]), vary: .1, freq: 8 });
    m.add(box(.9, .04, .32, .02), '#d7a874', { matrix: compose(V(px + .2, .2, pz)), vary: .08 });
  }
  return { geometry: m.build(), shadow: null };
}

// Streams that meet: one wet sandy bed and one body of water for the network.
function streamnet(seed, { segs = [[-1.5, 0, 1.5, 0]], width = 1.25 } = {}) {
  const m = new Model(seed), hw = width / 2, net = netField(segs, .26, seed, .06), field = net.field;
  m.add(netSurface(segs, net, hw + .13, () => .015), '#dccdb0', { ao: .85, vary: .1, freq: 4 });
  m.add(netSurface(segs, netField(segs, .26, seed, .02), hw, d => .05 + .012 * (1 - Math.min(1, (d / hw) ** 2))),
    q => mix3(rgb('#3f97bf'), rgb('#bfeae6'), smooth(.15, 1, Math.min(1, field(q.x, q.z) / hw))), { gloss: 1, vary: .05 });
  // Bank pebbles and tufts, only where the bank is not another stream's water.
  for (const [ax, az, bx, bz] of segs) {
    m.rand = random(seed + Math.round(ax * 97 + az * 131 + bx * 173 + bz * 211));
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1);
    for (let i = 0, n = Math.round(L * 2.2); i < n; i++) {
      const t = m.r(.05, .95), side = (m.rand() < .5 ? -1 : 1) * (hw + m.r(.05, .16)), x = ax + (bx - ax) * t - uz * side, z = az + (bz - az) * t + ux * side;
      if (field(x, z) > hw + .03) pebble(m, V(x, .03, z), m.r(.06, .13), m.rand() < .4 ? '#a9a497' : '#c6bca9');
    }
    if (L > 2 && m.rand() < .7) {
      const t = m.r(.3, .7), s = m.rand() < .5 ? -1 : 1, x = ax + (bx - ax) * t - uz * s * (hw + .25), z = az + (bz - az) * t + ux * s * (hw + .25);
      if (field(x, z) > hw + .15) grassTuft(m, V(x, .02, z), { count: 6, height: .3 });
    }
  }
  return { geometry: m.build(), shadow: null };
}

// Ground tiles of a road or a stream on the isometric lattice, flush so they read as one.
function tiles(seed, { cells = [[0, 0]], size = 1.73, kind = 'road' } = {}) {
  const m = new Model(seed), S = size + .01, water = kind === 'water';
  for (const [x, z] of cells) {
    // Details are seeded by the cell, so every screen tile that holds it agrees.
    m.rand = random(seed + Math.round(x * 131 + z * 173));
    if (water) {
      m.add(box(S, .06, S, .01), p => mix3(rgb('#4fa3c7'), rgb('#9fdbe3'), smooth(-.4, .6, noise3(p.x * .9, 0, p.z * .9))), { matrix: compose(V(x, .03, z)), gloss: 1, vary: .04 });
      // A ripple or two lying on the water.
      for (let k = 0; k < 2; k++) if (m.rand() < .6) m.add(box(m.r(.35, .6), .015, .05, .01), '#d4f0f2', { matrix: compose(V(x + m.r(-.45, .45) * size, .07, z + m.r(-.45, .45) * size), [0, m.rand() < .5 ? 0 : Math.PI / 2, 0]), gloss: 1 });
    } else {
      m.add(box(S, .08, S, .01), p => mix3(rgb('#d9c29b'), rgb('#c7a87c'), smooth(.3, .7, noise3(p.x * 1.3, 0, p.z * 1.3))), { matrix: compose(V(x, .04, z)), ao: .95, vary: .08, freq: 4 });
      if (m.rand() < .35) pebble(m, V(x + m.r(-.4, .4) * size, .08, z + m.r(-.4, .4) * size), m.r(.04, .07), '#b5a68d');
    }
  }
  return { geometry: m.build(), shadow: null };
}
// The pavement of a city block: one slab per lot, flush so they read as one.
function block(seed, { lots = [[0, 0]], size = 3.47 } = {}) {
  const m = new Model(seed), S = size + .02;
  for (const [x, z] of lots) m.add(box(S, .14, S, .02), '#d9d2c4', { matrix: compose(V(x, .07, z)), ao: groundAO(.7, .12), vary: .05, freq: 3 });
  return { geometry: m.build(), shadow: null };
}

// ---------------------------------------------------------------- more words
// A blob squashed flat at the ground, so nothing hangs below the paper.
function grounded(g, matrix) {
  g = g.clone(); g.applyMatrix4(matrix);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, 0);
  g.computeVertexNormals();
  return g;
}
// Craggy peaks: noisy cones, a snow cap on the tallest, grass at the foot.
function peak(r, h, seed) {
  const g = welded(new THREE.ConeGeometry(r, h, 28, 10)); g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = y / h, k = 1 + (fbm(x * 1.3 + seed, y * 1.1, z * 1.3 - seed) - .5) * .9 * (1 - t * .5);
    p.setXYZ(i, x * k, y + (t > .02 ? (noise3(x * 2 + seed, z * 2, 1) - .5) * .25 * t : 0), z * k);
  }
  g.computeVertexNormals();
  return g;
}
function mountain(seed) {
  const m = new Model(seed), snow = m.rand() < .7;
  const tint = (H) => p => {
    const t = p.y / H + (noise3(p.x * 2.3, p.y * 2.3, p.z * 2.3) - .5) * .18;
    return t > .72 && snow ? rgb('#f7f7f3') : t > .35 ? mix3(rgb('#bdb2a0'), rgb('#978d7f'), smooth(.35, .72, t)) : mix3(rgb('#7fb05a'), rgb('#a9b088'), smooth(.05, .35, t));
  };
  for (const [x, z, r, H] of [[0, 0, 1.9, 3.1], [1.5, .6, 1.3, 2], [-1.35, .45, 1.1, 1.6]]) {
    m.add(peak(r, H, seed + x * 7), tint(H), { matrix: compose(V(x, 0, z), [0, m.r(0, 6), 0], [1, 1, .85]), ao: groundAO(.6, .5), vary: .06, freq: 3 });
  }
  for (let i = 0; i < 6; i++) { const a = m.r(.3, Math.PI - .3); grassTuft(m, V(Math.cos(a) * 2.4, 0, Math.sin(a) * 1.4 + .2), { count: 6, height: .3 }); }
  for (let i = 0; i < 4; i++) pebble(m, V(m.r(-2.4, 2.4), .03, m.r(1.1, 1.7)), m.r(.08, .16), '#b5ab9c');
  return { geometry: m.build(), shadow: [2.8, 2.1] };
}
function rock(seed) {
  const m = new Model(seed);
  for (const [x, z, r, sq] of [[0, 0, .55, .7], [.62, .25, .32, .6], [-.5, .3, .26, .55]]) {
    const g = grounded(blob(r, 3, .24, 1.7, seed + r * 9), compose(V(x, r * .15, z), [m.r(-.2, .2), m.r(0, 6), 0], [1.1, sq, .9]));
    m.add(g, p => mix3(rgb(r > .4 ? '#c2b8a8' : '#b0a796'), rgb('#86b65e'), smooth(.6, .78, noise3(p.x * 5, p.y * 5, p.z * 5)) * smooth(r * .2, r * .5, p.y)), { ao: groundAO(.55, .2), vary: .14, freq: 6 });
  }
  grassTuft(m, V(.3, 0, .55), { count: 7, height: .26 }); grassTuft(m, V(-.75, 0, -.1), { count: 5, height: .2 });
  for (let i = 0; i < 3; i++) pebble(m, V(m.r(-.9, .9), .02, m.r(.4, .8)), m.r(.05, .09));
  return { geometry: m.build(), shadow: [1.1, .7] };
}
function grass(seed) {
  const m = new Model(seed);
  for (let i = 0; i < 6; i++) grassTuft(m, V(m.r(-.7, .7), 0, m.r(-.4, .4)), { count: 10, height: m.r(.35, .55), spread: .18 });
  for (let i = 0; i < 2; i++) {
    const at = V(m.r(-.5, .5), m.r(.3, .45), m.r(-.3, .3));
    m.add(blob(.06, 1, .1, 2, i), m.rand() < .5 ? '#f3d35b' : '#ffffff', { matrix: compose(at) });
  }
  return { geometry: m.build(), shadow: [.9, .5] };
}
function field(seed) {
  const m = new Model(seed), W = 2.6, D = 1.8, crop = ['#7fb85a', '#9cc95a', '#6da34f'][seed % 3];
  m.add(box(W, .12, D, .05), '#b0835a', { matrix: compose(V(0, .06, 0)), ao: groundAO(.6, .1), vary: .1, freq: 5 });
  for (let r = 0; r < 4; r++) {
    const z = -D / 2 + .25 + r * (D - .5) / 3;
    m.add(box(W - .2, .06, .14, .03), '#94683f', { matrix: compose(V(0, .14, z)), vary: .1 });
    for (let c = 0; c < 7; c++) {
      const x = -W / 2 + .25 + c * (W - .5) / 6;
      m.add(blob(.13, 1, .2, 2, r * 7 + c), crop, { matrix: compose(V(x + m.r(-.04, .04), .24, z), [0, m.r(0, 6), 0], [1, .8, 1]), ao: groundAO(.7, .3), vary: .12 });
    }
  }
  // A little scarecrow at one corner.
  m.add(new THREE.CylinderGeometry(.03, .03, 1.1, 6).translate(0, .55, 0), '#8d5d3d', { matrix: compose(V(W / 2 - .2, 0, -D / 2 + .2)) });
  m.add(box(.6, .04, .04, .015), '#8d5d3d', { matrix: compose(V(W / 2 - .2, .8, -D / 2 + .2)) });
  m.add(box(.24, .3, .14, .05), '#d9664f', { matrix: compose(V(W / 2 - .2, .72, -D / 2 + .2)) });
  m.add(blob(.1, 1, .05, 2, 3), '#f0d9a8', { matrix: compose(V(W / 2 - .2, .98, -D / 2 + .2)) });
  m.add(new THREE.ConeGeometry(.17, .12, 10), '#e0b85a', { matrix: compose(V(W / 2 - .2, 1.07, -D / 2 + .2)) });
  return { geometry: m.build(), shadow: null };
}
const CLOTHES = ['#e5533d', '#3f7fbf', '#f2c14e', '#6bb36b', '#9a6bc4'];
function person(seed) {
  const m = new Model(seed), people = 1 + (seed % 2);
  for (let k = 0; k < people; k++) {
    const x = k * .45 - (people - 1) * .22, z = k * .15, shirt = CLOTHES[(seed + k * 3) % CLOTHES.length];
    for (const s of [-1, 1]) m.add(new THREE.CapsuleGeometry(.05, .3, 3, 6), '#4c5560', { matrix: compose(V(x + s * .06, .2, z)) });
    m.add(new THREE.CapsuleGeometry(.12, .25, 4, 8), shirt, { matrix: compose(V(x, .58, z)), vary: .05 });
    for (const s of [-1, 1]) m.add(new THREE.CapsuleGeometry(.035, .24, 3, 6), shirt, { matrix: compose(V(x + s * .16, .56, z), [0, 0, s * .2]) });
    m.add(new THREE.SphereGeometry(.12, 12, 8), '#f1c9a5', { matrix: compose(V(x, .9, z)), vary: .03 });
    m.add(new THREE.SphereGeometry(.125, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), ['#3b2b22', '#6b4a2f', '#e0b85a'][(seed + k) % 3], { matrix: compose(V(x, .92, z)) });
  }
  return { geometry: m.build(), shadow: [.4 + people * .15, .25] };
}
function bench(seed) {
  const m = new Model(seed), wood = '#b07a4a', iron = '#4c5560';
  for (let i = 0; i < 3; i++) m.add(box(1.4, .05, .12, .02), wood, { matrix: compose(V(0, .42, -.15 + i * .14)), vary: .1 });
  for (let i = 0; i < 2; i++) m.add(box(1.4, .1, .04, .02), wood, { matrix: compose(V(0, .62 + i * .16, -.26), [-.18, 0, 0]), vary: .1 });
  for (const s of [-1, 1]) {
    m.add(box(.05, .42, .05, .015), iron, { matrix: compose(V(s * .6, .21, .12)) });
    m.add(box(.05, .85, .05, .015), iron, { matrix: compose(V(s * .6, .42, -.26)) });
    m.add(box(.05, .05, .42, .015), iron, { matrix: compose(V(s * .6, .38, -.07)) });
  }
  grassTuft(m, V(.85, 0, .1), { count: 5, height: .2 });
  return { geometry: m.build(), shadow: [.9, .35] };
}
// Long axis along x, so the map turns it to follow the road.
function car(seed) {
  const m = new Model(seed), paint = ['#e5533d', '#3f7fbf', '#f2c14e', '#6bb36b', '#f6f2e8'][seed % 5], glass = '#bfe3f0';
  m.add(box(1.5, .36, .74, .13), paint, { matrix: compose(V(0, .34, 0)), vary: .05, gloss: .3 });
  m.add(box(.82, .34, .66, .12), paint, { matrix: compose(V(-.08, .66, 0)), vary: .05, gloss: .3 });
  for (const s of [-1, 1]) m.add(box(.68, .22, .02, .05), glass, { matrix: compose(V(-.08, .68, s * .335)), gloss: 1 });
  for (const s of [-1, 1]) m.add(box(.02, .22, .56, .05), glass, { matrix: compose(V(-.08 + s * .42, .68, 0)), gloss: 1 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = new THREE.CylinderGeometry(.17, .17, .14, 16); w.rotateX(Math.PI / 2);
    m.add(w, '#3a3f47', { matrix: compose(V(sx * .48, .17, sz * .34)) });
    m.add(blob(.05, 1, .02, 2, 1), sx > 0 ? '#ffe6a0' : '#e5533d', { matrix: compose(V(sx * .75, .38, sz * .24)), gloss: .6 });
  }
  return { geometry: m.build(), shadow: [.9, .5] };
}
function boat(seed, { alone = true } = {}) {
  const m = new Model(seed);
  if (alone) water(m, 1.1, .65, .04);
  const hull = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  m.add(hull, p => mix3(rgb('#8d5a37'), rgb('#c08657'), smooth(-.1, .3, p.y)), { matrix: compose(V(0, .34, 0), [0, 0, 0], [.95, .42, .36]), vary: .1, freq: 5 });
  m.add(new THREE.TorusGeometry(1, .04, 6, 28), '#7a4a2e', { matrix: compose(V(0, .34, 0), [Math.PI / 2, 0, 0], [.95, .36, 1]) });
  m.add(box(.12, .04, .62, .02), '#c08657', { matrix: compose(V(-.35, .28, 0)) });
  {
    m.add(new THREE.CylinderGeometry(.03, .035, 1.6, 6).translate(0, .8, 0), '#7a4a2e', { matrix: compose(V(.05, .1, 0)) });
    const sail = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(.75, 0), new THREE.Vector2(0, 1.2)]);
    m.add(new THREE.ExtrudeGeometry(sail, { depth: .04, bevelEnabled: false }), seed % 2 ? '#f6f2e8' : '#f2c14e', { matrix: compose(V(.09, .45, -.02), [0, Math.PI / 2 - .5, 0]), vary: .03 });
  }
  return { geometry: m.build(), shadow: null };
}
// Clouds and birds float above their word.
function cloud(seed) {
  const m = new Model(seed), y = 1.5;
  const puffs = [[-.9, 0, .38], [-.45, .1, .5], [.1, .12, .58], [.65, .05, .46], [1.05, -.02, .34], [-.2, .5, .42], [.35, .52, .4]];
  for (const [i, [x, dy, r]] of puffs.entries()) {
    m.add(blob(r, 2, .08, 2, seed + i), p => mix3(rgb('#d6dee8'), rgb('#ffffff'), smooth(y - .25, y + .35, p.y)), { matrix: compose(V(x, y + dy, m.r(-.12, .12)), [0, 0, 0], [1, .85, .8]), vary: .03 });
  }
  return { geometry: m.build(), shadow: null };
}
function bird(seed) {
  const m = new Model(seed);
  for (let k = 0; k < 3; k++) {
    const at = V(k * .5 - .5, 1.3 + (k === 1 ? .3 : 0) + m.r(-.05, .05), k === 1 ? -.2 : 0), flap = m.r(.3, .7);
    m.add(new THREE.CapsuleGeometry(.06, .16, 3, 6), '#5a6470', { matrix: compose(at, [0, 0, Math.PI / 2]) });
    for (const s of [-1, 1]) m.add(box(.12, .02, .34, .01), '#6d7884', { matrix: compose(at.clone().add(V(0, .05, s * .16)), [s * flap, 0, 0]) });
  }
  return { geometry: m.build(), shadow: null };
}

export const KINDS = {
  tree: { label: '나무', make: seed => tree(seed) },
  fruitTree: { label: '열매 나무', make: seed => tree(seed, { fruit: '#e5533d' }) },
  pine: { label: '숲의 소나무', make: pine },
  house: { label: '집', make: (seed, o) => house(seed, o) },
  flower: { label: '꽃', make: flower },
  pond: { label: '물(연못)', make: pond },
  stream: { label: '물길', make: (seed, o = {}) => stream(seed, o.length, o.width) },
  stones: { label: '길(징검돌)', make: stones },
  road: { label: '길', make: (seed, o = {}) => road(seed, o.length, o.width) },
  bridge: { label: '다리', make: bridge },
  village: { label: '집이 모이면(건물)', make: seed => building(seed, { floors: 4, wide: 2.8 }) },
  lake: { label: '호수(물이 모이면)', make: seed => lake(seed, { points: [[-1.3, -.5], [0, -.7], [1.3, -.4], [-.6, .7], [.8, .8], [2.2, .5]] }) },
  crossroads: { label: '길이 모이면(교차로)', make: seed => crossroadsSample(seed) },
  mountain: { label: '산', make: mountain },
  rock: { label: '바위·돌', make: rock },
  grass: { label: '풀', make: grass },
  field: { label: '밭', make: field },
  person: { label: '사람', make: person },
  bench: { label: '의자·벤치', make: bench },
  car: { label: '차', make: car },
  boat: { label: '배', make: (seed, o) => boat(seed, o) },
  cloud: { label: '구름', make: cloud },
  bird: { label: '새', make: bird },
};
// Lab samples for the group pieces, shown together the way the map places them.
function crossroadsSample(seed) {
  const net = roadnet(seed, { segs: [[-2.4, 0, 0, 0], [0, 0, 2.2, .3], [0, 0, -.2, -2.2], [0, 0, .5, 2.2]] });
  return merged([[net, M()], [signpost(seed), compose(V(-.9, 0, -.8))], [lamp(seed), compose(V(1.1, 0, -.8))]], [1.1, .5]);
}
function merged(parts, shadow) {
  const gs = parts.map(([p, matrix]) => { const g = p.geometry.clone(); g.applyMatrix4(matrix); g.deleteAttribute('aHeight'); return g; });
  const g = mergeGeometries(gs); g.computeBoundingBox();
  const { min, max } = g.boundingBox, pos = g.attributes.position, h = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) h[i] = (pos.getY(i) - min.y) / Math.max(1e-3, max.y - min.y);
  g.setAttribute('aHeight', new THREE.BufferAttribute(h, 1)); g.computeBoundingSphere();
  return { geometry: g, shadow };
}
// Houses that gathered: one bigger building, floors and width by how many.
// Several kinds of building and wall tones so no two villages look alike.
export const BUILDING_TYPES = ['apartment', 'shops', 'tower', 'hall'];
const TONES = [
  { wall: '#f3e6cf', band: '#e2cfae', accent: '#d8664d' },
  { wall: '#eadbd2', band: '#d6b9a8', accent: '#5f8fb3' },
  { wall: '#e3e9ea', band: '#c9d3d6', accent: '#e0a43a' },
  { wall: '#f1e7bf', band: '#ddcd95', accent: '#6f9c5a' },
];
const GLASS = '#9fcde0', FRAME = '#fff8ea';
function windowAt(m, x, y, z, face, w = .32, h = .36) {
  // face: 'z' windows on a ±z wall, 'x' on a ±x wall.
  const [fw, fd] = face === 'z' ? [w + .08, .05] : [.05, w + .08], [gw, gd] = face === 'z' ? [w, .06] : [.06, w];
  m.add(box(fw, h + .08, fd, .03), FRAME, { matrix: compose(V(x, y, z)) });
  m.add(box(gw, h, gd, .02), GLASS, { matrix: compose(V(x, y, z)), gloss: .9, vary: .02 });
}
function shrubs(m, x0, x1, z, seed) {
  m.add(box(x1 - x0, .2, .32, .05), '#cdbfa6', { matrix: compose(V((x0 + x1) / 2, .1, z)), ao: groundAO(.6, .15) });
  const n = Math.max(2, Math.round((x1 - x0) / .28));
  for (let i = 0; i < n; i++) m.add(blob(.15, 2, .1, 2, i + seed), p => mix3(rgb('#4f9443'), rgb('#9ccc63'), smooth(.15, .45, p.y)),
    { matrix: compose(V(x0 + .14 + i * (x1 - x0 - .28) / Math.max(1, n - 1), .32, z)), ao: groundAO(.6, .3) });
}
function roundTree(m, x, z, h, r, seed) {
  m.add(new THREE.CylinderGeometry(.05, .07, h, 8).translate(0, h / 2, 0), '#8d5d3d', { matrix: compose(V(x, 0, z)) });
  m.add(blob(r, 2, .1, 2, seed), p => mix3(rgb('#4f9443'), rgb('#b4d76a'), smooth(h - .2, h + r * 1.6, p.y)), { matrix: compose(V(x, h + r * .6, z)), ao: groundAO(.7, 1.2) });
}
// A gable roof along x over a W×D footprint at height y.
function gableRoof(m, W, D, y, rise, color, edge) {
  const shape = new THREE.Shape(); shape.moveTo(-D / 2 - .12, 0); shape.lineTo(D / 2 + .12, 0); shape.lineTo(0, rise); shape.lineTo(-D / 2 - .12, 0);
  const prism = new THREE.ExtrudeGeometry(shape, { depth: W + .2, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 });
  prism.translate(0, 0, -(W + .2) / 2); prism.rotateY(Math.PI / 2);
  m.add(prism, color, { matrix: compose(V(0, y, 0)), vary: .08, freq: 5 });
  const ridge = new THREE.CylinderGeometry(.06, .06, W + .3, 8); ridge.rotateZ(Math.PI / 2);
  m.add(ridge, edge, { matrix: compose(V(0, y + rise + .02, 0)) });
}
function building(seed, { floors = 4, wide = 2.8, type = 'apartment', tone = 0 } = {}) {
  const m = new Model(seed), T = TONES[tone % TONES.length];
  const make = { apartment, shops, tower, hall }[type] ?? apartment;
  return make(m, { floors, wide, T, seed });
}
function apartment(m, { floors, wide, T, seed }) {
  const W = wide, D = wide * .72, FH = .8, H = floors * FH, b = .18;
  m.add(box(W + .5, b, D + .5, .06), '#cfc5b2', { matrix: compose(V(0, b / 2, 0)), ao: groundAO(.6, .2), vary: .08 });
  m.add(box(W, H, D, .08), p => mix3(rgb(T.band), rgb(T.wall), smooth(0, H * .6, p.y)), { matrix: compose(V(0, b + H / 2, 0)), ao: groundAO(.65, .8), vary: .04 });
  for (let f = 1; f < floors; f++) m.add(box(W + .1, .07, D + .1, .03), T.band, { matrix: compose(V(0, b + f * FH, 0)) });
  const cols = Math.max(2, Math.round(W / .62)), sideCols = Math.max(1, Math.round(D / .62));
  for (let f = 0; f < floors; f++) {
    const y = b + f * FH + FH * .52;
    for (let i = 0; i < cols; i++) {
      const x = -W / 2 + (i + .5) * W / cols;
      if (f === 0 && i === Math.floor(cols / 2)) continue;
      for (const z of [D / 2 + .01, -D / 2 - .01]) windowAt(m, x, y, z, 'z');
      if (f > 0 && i % 2 === 0) m.add(box(.5, .07, .2, .02), FRAME, { matrix: compose(V(x, y - .26, D / 2 + .1)) });
    }
    for (let i = 0; i < sideCols; i++) { const z = -D / 2 + (i + .5) * D / sideCols; for (const x of [-W / 2 - .01, W / 2 + .01]) windowAt(m, x, y, z, 'x'); }
  }
  m.add(box(.6, .66, .06, .03), '#9c6a40', { matrix: compose(V(0, b + .33, D / 2 + .02)), vary: .1 });
  m.add(box(.9, .06, .36, .03), T.accent, { matrix: compose(V(0, b + .78, D / 2 + .16), [-.25, 0, 0]) });
  m.add(box(W + .06, .16, D + .06, .04), T.band, { matrix: compose(V(0, b + H + .08, 0)) });
  m.add(box(W * .3, .5, D * .34, .05), T.wall, { matrix: compose(V(W * .2, b + H + .4, -D * .15)), vary: .04 });
  for (const side of [-1, 1]) shrubs(m, side < 0 ? -W / 2 + .1 : .55, side < 0 ? -.55 : W / 2 - .1, D / 2 + .42, seed + side);
  roundTree(m, -W / 2 - .45, D / 2 + .1, .7, .38, seed);
  return { geometry: m.build(), shadow: [W * .75, D * .75] };
}
// A row of narrow shop houses, each with its own roof colour and awning.
function shops(m, { floors, wide, T, seed }) {
  const bays = Math.max(2, Math.round(wide / 1.1)), bw = 1.15, W = bays * bw, D = 1.7, FH = .8, b = .14;
  m.add(box(W + .5, b, D + .7, .05), '#cfc5b2', { matrix: compose(V(0, b / 2, .1)), ao: groundAO(.6, .2), vary: .08 });
  const roofs = ['#d8664d', '#5f8fb3', '#6f9c5a', '#c98d3c'], walls = [T.wall, '#efe0cc', '#e6ece6', '#f4e4d4'];
  for (let i = 0; i < bays; i++) {
    const cx = -W / 2 + (i + .5) * bw, f = Math.max(2, Math.min(3, floors - 1 - (i % 2))), H = f * FH, wall = walls[(i + seed) % walls.length];
    m.add(box(bw - .04, H, D, .06), wall, { matrix: compose(V(cx, b + H / 2, 0)), ao: groundAO(.65, .8), vary: .05 });
    // Gable facing the street: a roof prism along z.
    const shape = new THREE.Shape(); shape.moveTo(-bw / 2 - .05, 0); shape.lineTo(bw / 2 + .05, 0); shape.lineTo(0, .55); shape.lineTo(-bw / 2 - .05, 0);
    const prism = new THREE.ExtrudeGeometry(shape, { depth: D + .2, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 });
    prism.translate(0, 0, -(D + .2) / 2);
    m.add(prism, roofs[(i + seed) % roofs.length], { matrix: compose(V(cx, b + H, 0)), vary: .08, freq: 5 });
    // Shop window and awning on the ground floor, windows above.
    m.add(box(bw * .7, .5, .06, .03), GLASS, { matrix: compose(V(cx, b + .38, D / 2 + .02)), gloss: .9 });
    m.add(box(bw * .74, .08, .08, .02), FRAME, { matrix: compose(V(cx, b + .67, D / 2 + .03)) });
    const stripes = 4;
    for (let k = 0; k < stripes; k++) m.add(box(bw * .8 / stripes, .05, .42, .01), k % 2 ? FRAME : roofs[(i + seed + 1) % roofs.length],
      { matrix: compose(V(cx - bw * .4 + (k + .5) * bw * .8 / stripes, b + .82, D / 2 + .22), [-.35, 0, 0]) });
    for (let fl = 1; fl < f; fl++) windowAt(m, cx, b + fl * FH + FH * .5, D / 2 + .01, 'z', .36, .38);
    if (i === 0) for (let fl = 0; fl < f; fl++) windowAt(m, -W / 2 - .01, b + fl * FH + FH * .5, 0, 'x');
    // Café table out front of every other shop.
    if (i % 2 === 0) {
      m.add(new THREE.CylinderGeometry(.16, .16, .03, 14), FRAME, { matrix: compose(V(cx + .2, b + .36, D / 2 + .6)) });
      m.add(new THREE.CylinderGeometry(.02, .02, .36, 6).translate(0, .18, 0), '#8d7b68', { matrix: compose(V(cx + .2, b, D / 2 + .6)) });
      m.add(new THREE.ConeGeometry(.34, .16, 12), roofs[(i + 2) % roofs.length], { matrix: compose(V(cx + .2, b + .95, D / 2 + .6)) });
      m.add(new THREE.CylinderGeometry(.012, .012, .6, 5).translate(0, .3, 0), '#8d7b68', { matrix: compose(V(cx + .2, b + .36, D / 2 + .6)) });
    }
  }
  return { geometry: m.build(), shadow: [W * .6, D * .7] };
}
// An office tower: glass bands, a narrower top, a mast.
function tower(m, { floors, wide, T, seed }) {
  const F = floors + 2, W = Math.max(2, wide * .78), D = W * .85, FH = .7, b = .18, low = Math.ceil(F * .65), H1 = low * FH, H2 = (F - low) * FH;
  m.add(box(W + .7, b, D + .7, .06), '#cfc5b2', { matrix: compose(V(0, b / 2, 0)), ao: groundAO(.6, .2), vary: .08 });
  const block = (w, d, y0, n) => {
    m.add(box(w, n * FH, d, .06), T.band, { matrix: compose(V(0, y0 + n * FH / 2, 0)), ao: groundAO(.65, .8), vary: .03 });
    for (let f = 0; f < n; f++) {
      const y = y0 + f * FH + FH * .55;
      m.add(box(w + .03, FH * .5, d * .92, .02), GLASS, { matrix: compose(V(0, y, 0)), gloss: 1, vary: .02 });
      m.add(box(w * .92, FH * .5, d + .03, .02), GLASS, { matrix: compose(V(0, y, 0)), gloss: 1, vary: .02 });
    }
    // Mullions on the two faces the camera sees.
    const cols = Math.max(2, Math.round(w / .45));
    for (let i = 1; i < cols; i++) m.add(box(.05, n * FH, .05, .01), FRAME, { matrix: compose(V(-w / 2 + i * w / cols, y0 + n * FH / 2, d / 2 + .02)) });
    for (let i = 1; i < Math.max(2, Math.round(d / .45)); i++) m.add(box(.05, n * FH, .05, .01), FRAME, { matrix: compose(V(-w / 2 - .02, y0 + n * FH / 2, -d / 2 + i * d / Math.max(2, Math.round(d / .45)))) });
    m.add(box(w + .1, .12, d + .1, .03), T.wall, { matrix: compose(V(0, y0 + n * FH + .06, 0)) });
  };
  block(W, D, b, low);
  block(W * .7, D * .7, b + H1 + .12, F - low);
  const top = b + H1 + .12 + H2 + .12;
  m.add(new THREE.CylinderGeometry(.03, .04, 1.1, 6).translate(0, .55, 0), '#9aa3a8', { matrix: compose(V(W * .15, top, -D * .1)) });
  m.add(blob(.06, 1, 0), T.accent, { matrix: compose(V(W * .15, top + 1.12, -D * .1)), gloss: .8 });
  // Lobby: a deep entrance and a flag.
  m.add(box(.9, .6, .1, .03), '#7d8a90', { matrix: compose(V(0, b + .3, D / 2 + .05)) });
  m.add(new THREE.CylinderGeometry(.02, .02, 1.6, 6).translate(0, .8, 0), '#b8bfc3', { matrix: compose(V(W / 2 + .2, b, D / 2 + .2)) });
  m.add(box(.4, .26, .02, .01), T.accent, { matrix: compose(V(W / 2 + .41, b + 1.45, D / 2 + .2)) });
  shrubs(m, -W / 2, -.5, D / 2 + .25, seed);
  return { geometry: m.build(), shadow: [W * .8, D * .8] };
}
// A town hall: a wide low hall, columns and steps, and a clock tower.
function hall(m, { floors, wide, T, seed }) {
  const W = wide + .6, D = 2, FH = .85, f = Math.min(3, Math.max(2, floors - 2)), H = f * FH, b = .16;
  m.add(box(W + .6, b, D + .8, .05), '#d6cdbb', { matrix: compose(V(0, b / 2, .1)), ao: groundAO(.6, .2), vary: .06 });
  m.add(box(W, H, D, .06), p => mix3(rgb(T.band), rgb(T.wall), smooth(0, H * .6, p.y)), { matrix: compose(V(0, b + H / 2, 0)), ao: groundAO(.65, .8), vary: .04 });
  gableRoof(m, W, D, b + H, .7, T.accent, FRAME);
  const cols = Math.max(3, Math.round(W / .55));
  for (let fl = 0; fl < f; fl++) for (let i = 0; i < cols; i++) {
    const x = -W / 2 + (i + .5) * W / cols;
    if (fl === 0 && Math.abs(x) < .7) continue;
    windowAt(m, x, b + fl * FH + FH * .5, D / 2 + .01, 'z', .26, .44);
  }
  for (let fl = 0; fl < f; fl++) for (const z of [-.5, .5]) windowAt(m, -W / 2 - .01, b + fl * FH + FH * .5, z, 'x', .26, .44);
  // Portico: steps, four columns, a pediment.
  for (let k = 0; k < 3; k++) m.add(box(1.7 - k * .12, .07, .5 - k * .12, .02), '#e8e0d0', { matrix: compose(V(0, b + .035 + k * .07, D / 2 + .3 - k * .06)) });
  for (const x of [-.6, -.2, .2, .6]) m.add(new THREE.CylinderGeometry(.06, .07, FH * 1.1, 10).translate(0, FH * .55, 0), FRAME, { matrix: compose(V(x, b + .2, D / 2 + .22)) });
  m.add(box(1.6, .1, .5, .02), FRAME, { matrix: compose(V(0, b + .2 + FH * 1.1 + .05, D / 2 + .2)) });
  m.add(box(.5, .7, .06, .03), '#9c6a40', { matrix: compose(V(0, b + .35, D / 2 + .02)), vary: .1 });
  // Clock tower through the roof.
  const tx = W * .18, th = H + 1.5;
  m.add(box(.8, th, .8, .05), T.wall, { matrix: compose(V(tx, b + th / 2, -.1)), vary: .04 });
  m.add(new THREE.CylinderGeometry(.24, .24, .05, 24).rotateX(Math.PI / 2), FRAME, { matrix: compose(V(tx, b + th - .4, .31)) });
  m.add(box(.03, .17, .02, .01), '#5b5b5b', { matrix: compose(V(tx, b + th - .34, .35)) });
  m.add(box(.13, .03, .02, .01), '#5b5b5b', { matrix: compose(V(tx + .05, b + th - .4, .35)) });
  m.add(new THREE.ConeGeometry(.62, .8, 4).rotateY(Math.PI / 4), T.accent, { matrix: compose(V(tx, b + th + .4, -.1)), vary: .06 });
  roundTree(m, -W / 2 - .4, D / 2 + .3, .6, .34, seed);
  roundTree(m, W / 2 + .4, D / 2 + .3, .6, .3, seed + 3);
  return { geometry: m.build(), shadow: [W * .7, D * .8] };
}

// Pieces the map places one by one (not lab entries).
export const PIECES = { fence, well, lamp, signpost, lake, building, roadnet, streamnet, block, tiles };

// ---------------------------------------------------------------- shader
const vertexShader = /* glsl */`
attribute vec3 color; attribute float aAO; attribute float aGloss; attribute float aHeight;
varying vec3 vColor; varying float vAO; varying float vGloss; varying float vHeight; varying vec3 vN; varying vec3 vObj;
void main() {
  vColor = color; vAO = aAO; vGloss = aGloss; vHeight = aHeight; vObj = position;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;
const fragmentShader = /* glsl */`
uniform vec3 uLight, uView, uKey, uShadow, uSky, uGround, uRimColor;
uniform float uBands, uSoft, uWrap, uRim, uRimPower, uSpec, uSpecSize, uAO, uGrad, uSat, uNoise, uNoiseScale, uGrain, uHemi, uExposure, uContrast, uOpacity, uLift;
varying vec3 vColor; varying float vAO; varying float vGloss; varying float vHeight; varying vec3 vN; varying vec3 vObj;
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uLight), V = normalize(uView);
  float lit = clamp((dot(N, L) + uWrap) / (1. + uWrap), 0., 1.);
  float n = vn(vObj * uNoiseScale) * .65 + vn(vObj * uNoiseScale * 2.7) * .35;
  lit = clamp(lit + (n - .5) * uNoise, 0., 1.);
  float q = lit;
  if (uBands > .5) {
    float x = lit * uBands, f = floor(x), w = max(uSoft, .002) * .5;
    q = clamp((f + smoothstep(.5 - w, .5 + w, fract(x))) / uBands, 0., 1.);
  }
  q = mix(uLift, 1., q);
  vec3 base = vColor * mix(1. - uGrad * .32, 1. + uGrad * .12, vHeight);
  vec3 col = mix(base * uShadow, base * uKey, q);
  col *= mix(vec3(1.), mix(uGround, uSky, N.y * .5 + .5), uHemi);
  col *= mix(1., vAO, uAO);
  float fres = pow(1. - clamp(dot(N, V), 0., 1.), uRimPower);
  if (uBands > .5) fres = smoothstep(.35, .6, fres);
  col += uRimColor * fres * uRim * (.3 + .7 * q);
  float sp = pow(max(dot(N, normalize(L + V)), 0.), mix(6., 80., uSpecSize));
  if (uBands > .5) sp = smoothstep(.4, .6, sp);
  col += uKey * sp * uSpec * (.15 + vGloss);
  float lum = dot(col, vec3(.299, .587, .114));
  col = mix(vec3(lum), col, uSat);
  col = (col - .5) * uContrast + .5;
  col *= uExposure;
  col += (h3(vec3(gl_FragCoord.xy, 3.1)) - .5) * uGrain;
  gl_FragColor = vec4(clamp(col, 0., 1.), uOpacity);
}`;

export const PARAMS = [
  ['bands', '단계 수(0=연속)', 0, 5, 1], ['soft', '단계 경계 부드러움', 0, 1, .01], ['wrap', '감싸는 빛', 0, 1, .01],
  ['lift', '그늘 밝기', 0, .8, .01], ['grad', '아래→위 그라데이션', 0, 1.5, .01], ['hemi', '하늘·땅 반사', 0, 1, .01],
  ['ao', '안쪽 그늘(AO)', 0, 1, .01], ['rim', '가장자리 빛', 0, 1.2, .01], ['rimPower', '가장자리 폭', 1, 6, .1],
  ['spec', '반짝임', 0, 1.2, .01], ['specSize', '반짝임 크기(작게→)', 0, 1, .01], ['noise', '붓 얼룩', 0, .5, .01],
  ['noiseScale', '얼룩 크기', 1, 12, .1], ['grain', '종이 결', 0, .15, .005], ['sat', '채도', 0, 1.6, .01],
  ['contrast', '대비', .6, 1.4, .01], ['exposure', '밝기', .7, 1.4, .01],
];
export const COLORS = [['key', '빛 색'], ['shadow', '그늘 색'], ['sky', '하늘 반사'], ['ground', '땅 반사'], ['rimColor', '가장자리 빛 색']];

export const PRESETS = {
  chosen: { name: 'F 확정안', note: '소유자가 고른 값. 한 단계 경계를 또렷하게 두고, 감싸는 빛과 밝은 그늘(장밋빛), 깊은 AO, 높은 채도·낮은 대비. 가장자리 빛·반짝임·얼룩·종이 결 없음.',
    bands: 1, soft: 0, wrap: .5, lift: .51, grad: .33, hemi: 0, ao: .8, rim: 0, rimPower: 1, spec: 0, specSize: 0, noise: 0, noiseScale: 1, grain: 0, sat: 1.28, contrast: .79, exposure: 1.21,
    key: '#fff6ea', shadow: '#c79aa2', sky: '#fff2e6', ground: '#d4dcc0', rimColor: '#ffe3d6', lightYaw: -23 },
  pastel: { name: 'A 말랑 파스텔', note: '두 단계를 아주 부드럽게 잇고 그늘은 라벤더로. 가장 몽글몽글하다.',
    bands: 2, soft: .7, wrap: .35, lift: .2, grad: .55, hemi: .35, ao: .55, rim: .35, rimPower: 2.6, spec: .25, specSize: .35, noise: 0, noiseScale: 4, grain: .015, sat: .92, contrast: .95, exposure: 1.06,
    key: '#fff8ef', shadow: '#b9aedb', sky: '#fff6e8', ground: '#d8e6c8', rimColor: '#fff2d6' },
  gouache: { name: 'B 그림책 구아슈', note: '세 단계와 붓 얼룩으로 단계 경계를 흔든다. 그림책 삽화 같은 질감.',
    bands: 3, soft: .3, wrap: .2, lift: .15, grad: .4, hemi: .25, ao: .5, rim: .12, rimPower: 3, spec: .12, specSize: .5, noise: .22, noiseScale: 5, grain: .05, sat: 1.04, contrast: 1.02, exposure: 1.04,
    key: '#fff4e2', shadow: '#9c8db4', sky: '#fff4e2', ground: '#cfd9b4', rimColor: '#ffe9c2' },
  clay: { name: 'C 몽글 클레이', note: '단계 없이 연속으로, 감싸는 빛과 부드러운 반짝임. 손으로 빚은 점토 미니어처.',
    bands: 0, soft: .5, wrap: .5, lift: .1, grad: .3, hemi: .4, ao: .8, rim: .22, rimPower: 2.2, spec: .45, specSize: .35, noise: 0, noiseScale: 4, grain: .01, sat: 1.08, contrast: 1.04, exposure: 1.02,
    key: '#fff6ea', shadow: '#c79aa2', sky: '#fff2e6', ground: '#d4dcc0', rimColor: '#ffe3d6' },
  sunset: { name: 'D 노을 동화', note: '따뜻한 빛과 푸른 그늘, 주황 가장자리 빛. 색 대비가 가장 크다.',
    bands: 2, soft: .45, wrap: .25, lift: .15, grad: .5, hemi: .3, ao: .55, rim: .55, rimPower: 2.4, spec: .3, specSize: .45, noise: .05, noiseScale: 4, grain: .02, sat: 1.12, contrast: 1.04, exposure: 1.04,
    key: '#ffe7c4', shadow: '#7f8fd0', sky: '#ffe2bd', ground: '#c8d2e8', rimColor: '#ffb070' },
  paper: { name: 'E 종이 위 수채', note: '지금 스티커에 가장 가깝다. 채도를 낮추고 그늘을 밝게, 종이 결을 얹었다.',
    bands: 3, soft: .75, wrap: .4, lift: .35, grad: .3, hemi: .2, ao: .4, rim: .1, rimPower: 3, spec: .08, specSize: .4, noise: .14, noiseScale: 7, grain: .07, sat: .72, contrast: .92, exposure: 1.1,
    key: '#fffaf2', shadow: '#cbbfb0', sky: '#fffaf2', ground: '#e6e2d4', rimColor: '#ffffff' },
};

export function createToonMaterial() {
  const uniforms = { uLight: { value: V(-.55, .8, .5).normalize() }, uView: { value: V(0, 0, 1) }, uOpacity: { value: 1 } };
  for (const [key] of PARAMS) uniforms['u' + key[0].toUpperCase() + key.slice(1)] = { value: 0 };
  for (const [key] of COLORS) uniforms['u' + key[0].toUpperCase() + key.slice(1)] = { value: new THREE.Color() };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: false });
  material.apply = settings => {
    for (const [key] of PARAMS) uniforms['u' + key[0].toUpperCase() + key.slice(1)].value = settings[key];
    for (const [key] of COLORS) uniforms['u' + key[0].toUpperCase() + key.slice(1)].value.set(settings[key]);
  };
  return material;
}

// A soft contact shadow under a thing, tinted like the shader's shadow colour.
let shadowTexture = null;
export function contactShadow([rx, rz], tint = '#b9aedb') {
  if (!shadowTexture) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.55)'); grad.addColorStop(.55, 'rgba(0,0,0,.28)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    shadowTexture = new THREE.CanvasTexture(c);
  }
  const material = new THREE.MeshBasicMaterial({ map: shadowTexture, color: new THREE.Color(tint), transparent: true, depthWrite: false });
  material.color.multiplyScalar(.55);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2.4, rz * 2.4), material);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = .005; mesh.renderOrder = -1;
  return mesh;
}
export { THREE };
