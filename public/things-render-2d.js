// Things as 2D isometric illustration: clean line drawings in the text's ink
// over a white fill, rounded and simple, like an isometric town drawn with one
// pen. Drawn with Canvas 2D paths in the same isometric projection as the 3D
// renderer, so placements, sizes and feet are shared. No WebGL, no three.js.
import { project, lineRGB } from './things-style.js';
import { GROUND_IDS, groundSprite } from './things-ground.js';

const TAU = Math.PI * 2;
const random = seed => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

// A context that only measures where a drawing reaches, so a sprite is cut to fit.
class Bounds {
  constructor() { this.x0 = Infinity; this.y0 = Infinity; this.x1 = -Infinity; this.y1 = -Infinity; this.lineWidth = 1; }
  add(x, y, r = 0) { this.x0 = Math.min(this.x0, x - r); this.y0 = Math.min(this.y0, y - r); this.x1 = Math.max(this.x1, x + r); this.y1 = Math.max(this.y1, y + r); }
  moveTo(x, y) { this.add(x, y); } lineTo(x, y) { this.add(x, y); }
  arcTo(x1, y1, x2, y2) { this.add(x1, y1); this.add(x2, y2); }
  quadraticCurveTo(cx, cy, x, y) { this.add(cx, cy); this.add(x, y); }
  arc(x, y, r) { this.add(x, y, r); } ellipse(x, y, rx, ry) { this.add(x, y, Math.max(rx, ry)); }
  beginPath() {} closePath() {} fill() {} stroke() {} save() {} restore() {} setLineDash() {}
}

/** One drawing: model-space helpers that project, rotate and scale onto a 2D context. */
class Pen {
  constructor(g, { ppu, size = 1, yaw = 0, ink, width, round, detail, ripple, seed }) {
    Object.assign(this, { g, ppu, size, ink, width, round, detail, ripple });
    this.c = Math.cos(yaw); this.s = Math.sin(yaw); this.rand = random(seed);
  }
  r(a = 0, b = 1) { return a + (b - a) * this.rand(); }
  P(x, y, z) {
    // three.js yaw: local +x turns to (cos, 0, -sin).
    const X = (x * this.c + z * this.s) * this.size, Z = (-x * this.s + z * this.c) * this.size;
    const [sx, sy] = project(X, y * this.size, Z);
    return [sx * this.ppu, sy * this.ppu];
  }
  get px() { return this.ppu * this.size; }
  style(fill = true, k = 1) { const g = this.g; g.lineWidth = this.width * k; g.strokeStyle = this.ink; g.fillStyle = '#fff'; g.lineJoin = 'round'; g.lineCap = 'round'; return fill; }
  // A closed outline through screen points with rounded corners.
  outline(pts, radius = this.round * .16 * this.px) {
    const g = this.g, n = pts.length;
    g.beginPath();
    if (radius <= .3 || n < 3) { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); return; }
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(pts[n - 1], pts[0]);
    g.moveTo(...start);
    for (let i = 0; i < n; i++) {
      // The arc's tangent points sit r / tan(θ/2) from the corner; keep them within half of each edge.
      const p = pts[i], q = pts[(i + 1) % n], o = pts[(i + n - 1) % n];
      const ux = o[0] - p[0], uy = o[1] - p[1], vx = q[0] - p[0], vy = q[1] - p[1], lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const cos = lu && lv ? (ux * vx + uy * vy) / (lu * lv) : -1, half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
      const r = Math.max(0, Math.min(radius, Math.min(lu, lv) / 2 * Math.tan(half)));
      g.arcTo(p[0], p[1], ...mid(p, q), r);
    }
    g.closePath();
  }
  shape(pts3, { fill = true, round, k = 1 } = {}) {
    this.style(fill, k); this.outline(pts3.map(p => this.P(...p)), round);
    if (fill) this.g.fill(); this.g.stroke();
  }
  line(pts3, k = 1, dash = null) {
    const g = this.g; this.style(false, k); g.beginPath();
    pts3.forEach((p, i) => { const [x, y] = this.P(...p); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    if (dash) g.setLineDash(dash.map(d => d * this.px)); g.stroke(); if (dash) g.setLineDash([]);
  }
  // A smooth open curve through model points.
  curve(pts3, k = 1) {
    const g = this.g, P = pts3.map(p => this.P(...p)); this.style(false, k); g.beginPath(); g.moveTo(...P[0]);
    for (let i = 1; i < P.length - 1; i++) g.quadraticCurveTo(...P[i], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    g.lineTo(...P[P.length - 1]); g.stroke();
  }
  // A screen-facing circle at a model point (spheres, leaves, heads).
  ball(x, y, z, r, fill = true, k = 1) {
    const g = this.g, [X, Y] = this.P(x, y, z); this.style(fill, k); g.beginPath(); g.arc(X, Y, r * this.px, 0, TAU); if (fill) g.fill(); g.stroke();
  }
  // Points of a ground ellipse (model units) around (cx, cz) at height y.
  ring(cx, y, cz, rx, rz, n = 28, wobble = 0) {
    return Array.from({ length: n }, (_, i) => { const a = i / n * TAU, k = 1 + (wobble ? Math.sin(a * 3 + cx * 7) * wobble : 0); return [cx + Math.cos(a) * rx * k, y, cz + Math.sin(a) * rz * k]; });
  }
  // Shapes drawn as one: thick strokes under, fills over, so only the outer outline shows.
  union(paths) {
    const g = this.g;
    this.style(true, 2); for (const p of paths) { this.outline(p.map(q => this.P(...q)), 0); g.stroke(); }
    for (const p of paths) { this.outline(p.map(q => this.P(...q)), 0); g.fill(); }
  }
  unionBalls(balls) {
    const g = this.g;
    this.style(true, 2); for (const [x, y, z, r] of balls) { const [X, Y] = this.P(x, y, z); g.beginPath(); g.arc(X, Y, r * this.px, 0, TAU); g.stroke(); }
    for (const [x, y, z, r] of balls) { const [X, Y] = this.P(x, y, z); g.beginPath(); g.arc(X, Y, r * this.px, 0, TAU); g.fill(); }
  }
  // An axis-aligned box: rounded silhouette, then the three inner edges.
  box(x0, y0, z0, x1, y1, z1, round) {
    this.shape([[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], { round });
    const near = [x0, y1, z1];
    this.line([[x0, y0, z1], near]); this.line([near, [x1, y1, z1]]); this.line([near, [x0, y1, z0]]);
  }
  // A vertical cylinder: hull of its top and bottom rings, then the top ring.
  cylinder(cx, cz, r, y0, y1) {
    const top = this.ring(cx, y1, cz, r, r, 24), bottom = this.ring(cx, y0, cz, r, r, 24);
    const pts = hull([...top, ...bottom].map(p => [...this.P(...p), p]));
    this.style(true); this.outline(pts.map(p => [p[0], p[1]]), 0); this.g.fill(); this.g.stroke();
    this.shape(top, { round: 0 });
  }
  // A window or panel on the front (+z) face or the left (-x) face.
  front(x, y, z, w, h, k = 1) { this.shape([[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]], { k, round: this.round * .05 * this.px }); }
  side(x, y, z, d, h, k = 1) { this.shape([[x, y - h / 2, z + d / 2], [x, y - h / 2, z - d / 2], [x, y + h / 2, z - d / 2], [x, y + h / 2, z + d / 2]], { k, round: this.round * .05 * this.px }); }
  ripples(inside, x0, z0, x1, z1, y = .02) {
    if (this.ripple <= 0) return;
    const step = .55 / Math.max(.25, this.ripple);
    for (let z = z0 + step / 2; z < z1; z += step) for (let x = x0 + this.r(0, step * 2); x < x1; x += step * 3.2) {
      if (this.rand() > this.ripple * .9 || !inside(x, z) || !inside(x + .35, z)) continue;
      this.line([[x, y, z], [x + .35, y, z]], .8);
    }
  }
}
function hull(P) {
  P = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------------------------------------------------------------- the things
function grass(p, x, z, n = 3) { if (p.detail < .4) return; for (let i = 0; i < n; i++) { const a = x + (i - 1) * .07; p.curve([[a, 0, z], [a + p.r(-.05, .05), .12, z], [a + (i - 1) * .06, .22, z]], .7); } }
function roundTree(p, { fruit = false } = {}) {
  p.shape([[-.12, 0, 0], [.12, 0, 0], [.1, 1.8, 0], [-.1, 1.8, 0]], { round: p.round * .1 * p.px });
  const balls = [[0, 2.55, 0, 1.0], [-.62, 2.2, .1, .62], [.6, 2.25, .05, .66], [.05, 3.15, -.05, .6]];
  p.unionBalls(balls.map(([x, y, z, r]) => [x, y, z, r * (.85 + p.round * .2)]));
  if (p.detail > .3) { p.curve([[-.55, 2.55, .2], [-.35, 2.95, .2], [.05, 3.1, .2]], .75); p.curve([[.35, 1.95, .2], [.6, 2.05, .2], [.78, 2.35, .2]], .75); }
  if (fruit) for (let i = 0; i < 6; i++) p.ball(p.r(-.7, .7), p.r(2.0, 3.0), .3, .09);
  grass(p, .35, .3); grass(p, -.4, .25);
}
function pine(p) {
  p.shape([[-.1, 0, 0], [.1, 0, 0], [.08, 1, 0], [-.08, 1, 0]], { round: p.round * .1 * p.px });
  for (let t = 0; t < 3; t++) {
    const base = .7 + t * .95, r = 1.05 - t * .25, h = 1.5 - t * .15;
    p.shape([[-r, base, 0], [r, base, 0], [0, base + h, 0]], { round: (.08 + p.round * .22) * p.px });
    if (p.detail > .5) p.curve([[-r * .45, base + .12, 0], [0, base + .05, 0], [r * .45, base + .12, 0]], .7);
  }
  grass(p, .32, .3);
}
function house(p, { roof = 0 } = {}) {
  const W = 2, D = 1.6, H = 1.45, rise = .95, o = .2, base = .2, yH = base + H, yR = yH + rise;
  p.box(-W / 2 - .08, 0, -D / 2 - .08, W / 2 + .08, base, D / 2 + .08);
  // Back slope first (mostly hidden), chimney, the body, the left gable, then the front slope.
  p.shape([[-W / 2 - o, yR + .06, 0], [W / 2 + o, yR + .06, 0], [W / 2 + o, yH - .1, -D / 2 - o], [-W / 2 - o, yH - .1, -D / 2 - o]]);
  p.box(.38, yH + .3, -.52, .7, yR + .45, -.2);
  p.box(-W / 2, base, -D / 2, W / 2, yH, D / 2);
  p.shape([[-W / 2, yH, -D / 2], [-W / 2, yH, D / 2], [-W / 2, yR, 0]], { round: p.round * .06 * p.px });
  p.shape([[-W / 2 - o, yR + .06, 0], [W / 2 + o, yR + .06, 0], [W / 2 + o, yH - .1, D / 2 + o], [-W / 2 - o, yH - .1, D / 2 + o]]);
  if (p.detail > .3) for (let i = 1; i < 4; i++) { const t = i / 4; p.line([[-W / 2 - o, yR + .06 + (yH - .16 - yR) * t, (D / 2 + o) * t], [W / 2 + o, yR + .06 + (yH - .16 - yR) * t, (D / 2 + o) * t]], .75); }
  // Door, window and round gable window.
  const z = D / 2 + .005;
  p.front(-.45, base + .45, z, .5, .9); if (p.detail > .2) p.ball(-.3, base + .45, z, .035, false, .8);
  p.front(.45, base + .85, z, .55, .55); if (p.detail > .4) { p.line([[.45, base + .58, z], [.45, base + 1.12, z]], .7); p.line([[.18, base + .85, z], [.72, base + .85, z]], .7); }
  p.side(-W / 2 - .005, yH + .32, 0, .3, .3);
  if (roof % 2 && p.detail > .5) p.side(-W / 2 - .005, base + .85, 0, .5, .5);
  grass(p, 1.05, .9); grass(p, -1.2, .7);
}
function flower(p) {
  if (p.detail > .3) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + .4; p.shape(p.ring(Math.cos(a) * .22, .02, Math.sin(a) * .22, .2, .08, 12), { round: 0 }); }
  const heads = [[-.3, .95, .05, .2], [.18, 1.22, -.12, .19], [.42, .78, .2, .18]];
  for (const [x, y, z] of heads) p.curve([[x * .3, 0, z * .3], [x * .7 + .05, y * .5, z], [x, y, z]], .9);
  for (const [x, y, z, r] of heads) {
    const petals = p.detail > .5 ? 6 : 5;
    p.unionBalls(Array.from({ length: petals }, (_, i) => { const a = i / petals * TAU; return [x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, z, r * .42]; }));
    p.ball(x, y, z, r * .28);
  }
}
function pond(p) {
  const rx = 1.45, rz = .95, inside = (x, z) => (x / rx) ** 2 + (z / rz) ** 2 < .6;
  p.shape(p.ring(0, 0, 0, rx, rz, 32, .05), { round: 0 });
  p.ripples(inside, -rx, -rz, rx, rz);
  p.shape(p.ring(-.6, .01, .15, .22, .14, 12), { round: 0 });
  if (p.detail > .4) for (let i = 0; i < 7; i++) { const a = p.r(0, TAU); p.shape(p.ring(Math.cos(a) * rx * 1.03, .02, Math.sin(a) * rz * 1.03, .1, .07, 10), { round: 0 }); }
  grass(p, 1.25, -.45, 4); grass(p, 1.35, -.3);
}
function stones(p) {
  for (let i = 0; i < 5; i++) { const x = -1.3 + i * .65, z = Math.sin(i * 1.3) * .28; p.shape(p.ring(x, .02, z, .34, .24, 14, .06), { round: 0 }); if (p.detail > .5) p.curve([[x - .12, .03, z - .05], [x, .03, z - .1], [x + .1, .03, z - .06]], .6); }
}
function ribbon(p, L, start, half, centre, y = 0) {
  const n = Math.max(8, Math.round(L * 6)), xs = Array.from({ length: n + 1 }, (_, i) => -start + i / n * L);
  const edge = side => xs.map(x => { const t = Math.abs((x + start - L / 2) / (L / 2)), w = half(x) * Math.sqrt(Math.max(0, 1 - Math.max(0, t - .82) ** 2 / .0324)); return [x, y, centre(x) + side * w]; });
  return [edge(-1), edge(1)];
}
function stream(p, { length: L = 3.4, width: Wd = .75 } = {}, start = L / 2) {
  const centre = x => Math.sin(x * 1.6) * .12, [a, b] = ribbon(p, L, start, x => Wd / 2 + Math.sin(x * 3.1) * .03, centre);
  p.shape([...a, ...b.reverse()], { round: 0 });
  p.ripples((x, z) => Math.abs(z - centre(x)) < Wd * .3 && x > -start + .3 && x < L - start - .3, -start, -Wd / 2, L - start, Wd / 2);
  if (p.detail > .5) for (let i = 0; i < Math.round(L); i++) { const x = -start + p.r(.3, L - .3), s = p.rand() < .5 ? -1 : 1; p.shape(p.ring(x, .02, centre(x) + s * (Wd / 2 + .1), .08, .06, 8), { round: 0 }); }
}
function road(p, { length: L = 3.4, width: Wd = .6 } = {}, start = L / 2) {
  const [a, b] = ribbon(p, L, start, () => Wd / 2, () => 0);
  p.shape([...a, ...b.reverse()], { round: 0 });
  if (L > 1.2) p.line([[-start + .35, .01, 0], [L - start - .35, .01, 0]], .8, [.22, .2]);
}
function bridge(p) {
  const span = 1.4, arch = .5, deck = .9, yAt = x => .12 + arch * (1 - (x / span) ** 2);
  const xs = Array.from({ length: 13 }, (_, i) => -span + i / 12 * span * 2);
  p.shape([...xs.map(x => [x, yAt(x), -deck / 2]), ...xs.slice().reverse().map(x => [x, yAt(x), deck / 2])], { round: 0 });
  if (p.detail > .4) for (let i = 1; i < 12; i++) { const x = xs[i]; p.line([[x, yAt(x), -deck / 2], [x, yAt(x), deck / 2]], .6); }
  for (const z of [-deck / 2, deck / 2]) {
    p.curve(xs.map(x => [x, yAt(x) + .42, z]));
    for (let i = 0; i <= 4; i++) { const x = -span + i * span / 2; p.line([[x, yAt(x), z], [x, yAt(x) + .42, z]], .9); }
  }
}
function lamp(p) {
  p.shape(p.ring(0, 0, 0, .16, .16, 12), { round: 0 });
  p.shape([[-.05, 0, 0], [.05, 0, 0], [.05, 1.75, 0], [-.05, 1.75, 0]], { round: p.round * .03 * p.px });
  p.curve([[0, 1.72, 0], [0, 2.0, 0], [.25, 2.02, 0], [.38, 1.88, 0]], 1.4);
  p.shape([[.24, 1.86, 0], [.52, 1.86, 0], [.44, 1.74, 0], [.32, 1.74, 0]], { round: p.round * .03 * p.px });
}
function signpost(p) {
  p.shape([[-.05, 0, 0], [.05, 0, 0], [.05, 1.55, 0], [-.05, 1.55, 0]], { round: p.round * .03 * p.px });
  p.shape([[.05, 1.42, .01], [.62, 1.42, .01], [.72, 1.3, .01], [.62, 1.18, .01], [.05, 1.18, .01]], { round: p.round * .04 * p.px });
  p.shape([[-.01, 1.06, -.05], [-.01, 1.06, -.6], [-.01, .94, -.7], [-.01, .82, -.6], [-.01, .82, -.05]], { round: p.round * .04 * p.px });
}
function well(p) {
  p.cylinder(0, 0, .55, 0, .5);
  if (p.ripple > 0) p.shape(p.ring(0, .5, 0, .38, .38, 18), { round: 0, fill: false, k: .7 });
  for (const s of [-1, 1]) p.line([[s * .5, .5, 0], [s * .5, 1.35, 0]], 1.3);
  p.shape([[-.75, 1.3, -.35], [.75, 1.3, -.35], [.75, 1.65, 0], [-.75, 1.65, 0]]);
  p.shape([[-.75, 1.65, 0], [.75, 1.65, 0], [.75, 1.3, .35], [-.75, 1.3, .35]]);
}
function fence(p, { length: L = 2 } = {}) {
  const posts = Math.max(2, Math.round(L / .35) + 1);
  for (const y of [.18, .38]) p.line([[0, y, 0], [L, y, 0]]);
  for (let i = 0; i < posts; i++) { const x = i / (posts - 1) * L; p.shape([[x - .04, 0, 0], [x + .04, 0, 0], [x + .04, .46, 0], [x, .52, 0], [x - .04, .46, 0]], { round: p.round * .03 * p.px }); }
}
function lake(p, { points = [[0, 0]] } = {}) {
  const RX = 2.1, RZ = 2.9, spots = points.slice();
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const [ax, az] = points[i], [bx, bz] = points[j];
    if (Math.hypot((bx - ax) / RX, (bz - az) / RZ) < 2.4) spots.push([(ax + bx) / 2, (az + bz) / 2]);
  }
  const near = (x, z) => Math.min(...spots.map(([a, b]) => Math.hypot((x - a) / RX, (z - b) / RZ)));
  p.union(spots.map(([x, z], i) => p.ring(x, 0, z, RX, RZ, 30, .04 + (i % 3) * .01)));
  const xs = spots.map(s => s[0]), zs = spots.map(s => s[1]);
  p.ripples((x, z) => near(x, z) < .75, Math.min(...xs) - RX, Math.min(...zs) - RZ, Math.max(...xs) + RX, Math.max(...zs) + RZ);
  for (let i = 0; i < Math.min(5, points.length); i++) { const [x, z] = points[i]; if (p.rand() < .5) p.shape(p.ring(x + p.r(-.6, .6), .01, z + p.r(-.6, .6), .22, .14, 12), { round: 0 }); }
  const shore = spots.reduce((a, b) => (b[0] - b[1] < a[0] - a[1] ? b : a));
  grass(p, shore[0] - RX * 1.05, shore[1], 4); grass(p, shore[0] - RX * .95, shore[1] + RZ * .35);
  if (points.length >= 6) { const [x, z] = points[Math.floor(points.length / 2)]; p.shape([[x - .5, .02, z], [x - .3, .02, z + .2], [x + .5, .02, z + .2], [x + .6, .02, z], [x + .5, .02, z - .2], [x - .3, .02, z - .2]], { round: p.round * .1 * p.px }); }
}
function building(p, { floors = 4, wide = 2.8 } = {}) {
  const W = wide, D = wide * .72, FH = .8, H = floors * FH, b = .18, top = b + H;
  p.box(-W / 2 - .25, 0, -D / 2 - .25, W / 2 + .25, b, D / 2 + .25);
  p.box(-W / 2, b, -D / 2, W / 2, top, D / 2);
  p.box(-W / 2 - .03, top, -D / 2 - .03, W / 2 + .03, top + .16, D / 2 + .03);
  p.box(W * .05, top + .16, -D * .32, W * .35, top + .66, D * .02);
  const cols = Math.max(2, Math.round(W / .62)), sideCols = Math.max(1, Math.round(D / .62)), zF = D / 2 + .005, xS = -W / 2 - .005;
  for (let f = 0; f < floors; f++) {
    const y = b + f * FH + FH * .52;
    if (f > 0) { p.line([[-W / 2, b + f * FH, D / 2], [W / 2, b + f * FH, D / 2]], .7); p.line([[-W / 2, b + f * FH, -D / 2], [-W / 2, b + f * FH, D / 2]], .7); }
    if (p.detail < .15) continue;
    for (let i = 0; i < cols; i++) {
      const x = -W / 2 + (i + .5) * W / cols;
      if (f === 0 && i === Math.floor(cols / 2)) continue;
      p.front(x, y, zF, .36, .42, .85);
      if (f > 0 && i % 2 === 0 && p.detail > .5) p.shape([[x - .26, y - .26, zF], [x + .26, y - .26, zF], [x + .26, y - .26, zF + .18], [x - .26, y - .26, zF + .18]], { k: .8, round: 0 });
    }
    for (let i = 0; i < sideCols; i++) p.side(xS, y, -D / 2 + (i + .5) * D / sideCols, .36, .42, .85);
  }
  p.front(0, b + .34, zF, .56, .66);
  p.shape([[-.45, b + .8, zF], [.45, b + .8, zF], [.45, b + .7, zF + .34], [-.45, b + .7, zF + .34]], { round: p.round * .05 * p.px });
  // Planters of round shrubs along the front, a round tree at the corner.
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -W / 2 + .05 : .5, x1 = s < 0 ? -.5 : W / 2 - .05, z0 = D / 2 + .3, z1 = D / 2 + .55;
    if (x1 - x0 < .3) continue;
    p.box(x0, 0, z0, x1, .2, z1);
    const n = Math.max(2, Math.round((x1 - x0) / .25));
    p.unionBalls(Array.from({ length: n }, (_, i) => [x0 + .12 + i * (x1 - x0 - .24) / Math.max(1, n - 1), .32, (z0 + z1) / 2, .14]));
  }
  p.shape([[-W / 2 - .52, 0, D / 2 + .1], [-W / 2 - .4, 0, D / 2 + .1], [-W / 2 - .42, .8, D / 2 + .1], [-W / 2 - .5, .8, D / 2 + .1]], { round: 0 });
  p.unionBalls([[-W / 2 - .46, 1.05, D / 2 + .1, .4], [-W / 2 - .7, .85, D / 2 + .15, .26], [-W / 2 - .2, .88, D / 2 + .15, .26]]);
}
// A road network: the union of its segments and round joints, so junctions have no inner lines.
function roadnet(p, { segs = [[-1.5, 0, 1.5, 0]], width = 1 } = {}) {
  const hw = width / 2, paths = [];
  for (const [ax, az, bx, bz] of segs) {
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * hw, nz = (bx - ax) / L * hw;
    paths.push([[ax + nx, 0, az + nz], [bx + nx, 0, bz + nz], [bx - nx, 0, bz - nz], [ax - nx, 0, az - nz]]);
    paths.push(p.ring(ax, 0, az, hw, hw, 16), p.ring(bx, 0, bz, hw, hw, 16));
  }
  p.union(paths);
}
function block(p, { lots = [[0, 0]], size = 3.47 } = {}) {
  const h = size / 2 + .01;
  p.union(lots.map(([x, z]) => [[x - h, 0, z - h], [x + h, 0, z - h], [x + h, 0, z + h], [x - h, 0, z + h]]));
}
// The later words, drawn simply in the same pen.
function mountain(p) {
  p.shape([[-2.4, 0, .4], [-.9, 1.9, 0], [-.3, 1.5, 0], [.4, 2.9, 0], [1.3, 1.8, 0], [1.8, 2.1, .3], [3, 0, .6]]);
  p.line([[.1, 2.45, 0], [.4, 2.2, 0], [.7, 2.45, 0]], .8);
}
function rock(p) { p.unionBalls([[0, .3, 0, .5], [.6, .2, .2, .32], [-.5, .18, .3, .26]]); }
function grassPatch(p) { for (let i = 0; i < 7; i++) { const x = -.6 + i * .2, z = (i % 2) * .2; p.line([[x, 0, z], [x + .05, .45 + (i % 3) * .08, z]], .8); } }
function field(p) {
  p.box(-1.3, 0, -.9, 1.3, .12, .9, p.round * .05 * p.px);
  for (let r = 0; r < 4; r++) { const z = -.65 + r * .43; for (let c = 0; c < 6; c++) p.ball(-1.05 + c * .42, .25, z, .12); }
}
function person(p) { p.line([[0, 0, 0], [0, .45, 0]], 1.6); p.shape([[-.14, .4, 0], [.14, .4, 0], [.12, .78, 0], [-.12, .78, 0]]); p.ball(0, .92, 0, .13); }
function bench(p) { p.box(-.7, .38, -.22, .7, .44, .12); p.box(-.7, .55, -.3, .7, .85, -.24); for (const s of [-1, 1]) p.line([[s * .6, 0, .1], [s * .6, .38, .1]]); }
function car(p) { p.box(-.75, .15, -.37, .75, .52, .37, p.round * .12 * p.px); p.box(-.48, .52, -.32, .34, .82, .32, p.round * .1 * p.px); for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.ball(sx * .48, .17, sz * .37, .16); }
function boat(p, { alone = true } = {}) {
  if (alone) p.shape(p.ring(0, 0, 0, 1.1, .65, 20), { round: 0 });
  p.shape([[-.95, .28, 0], [-.6, .05, 0], [.6, .05, 0], [.95, .28, 0]]);
  p.line([[.1, .28, 0], [.1, 1.5, 0]]); p.shape([[.14, .4, 0], [.8, .4, 0], [.14, 1.4, 0]]);
}
function cloud(p) { p.unionBalls([[-.7, 2.6, 0, .35], [-.25, 2.8, 0, .5], [.3, 2.75, 0, .45], [.75, 2.6, 0, .32]]); }
function bird(p) { for (const [x, y] of [[-.5, 2.1], [0, 2.4], [.5, 2.1]]) p.curve([[x - .25, y + .12, 0], [x - .1, y + .14, 0], [x, y, 0], [x + .1, y + .14, 0], [x + .25, y + .12, 0]]); }
function tiles(p, { cells = [[0, 0]], size = 1.73 } = {}) {
  const h = size / 2 + .005;
  p.union(cells.map(([x, z]) => [[x - h, 0, z - h], [x + h, 0, z - h], [x + h, 0, z + h], [x - h, 0, z + h]]));
}
const DRAW = { tree: p => roundTree(p), fruitTree: p => roundTree(p, { fruit: true }), pine, house, flower, pond, stones, stream, road, bridge, lamp, signpost, well, fence, lake, building, block, roadnet, streamnet: (p, o) => roadnet(p, o), village: p => building(p, { floors: 4, wide: 2.8 }), crossroads: p => roadnet(p, { segs: [[-2.4, 0, 0, 0], [0, 0, 2.2, .3], [0, 0, -.2, -2.2], [0, 0, .5, 2.2]] }), mountain, rock, grass: grassPatch, field, person, bench, car, boat, cloud, bird, tiles };

/** Draws one placement as a sprite: { canvas, ox, oy, ppu } with (ox, oy) on its ground origin. */
export function drawSprite(p, ppu, scale, style, ink, seedOf = () => 1) {
  const opts = { ppu, size: p.size, yaw: p.yaw, ink, width: style.lineWidth * scale, round: style.round, detail: style.detail, ripple: style.ripple, seed: seedOf(p) };
  const draw = g => { const pen = new Pen(g, opts); const fn = DRAW[p.id]; if (p.start != null) fn(pen, p.opts ?? {}, p.start); else fn(pen, p.opts ?? {}); };
  const bounds = new Bounds(); draw(bounds);
  const pad = Math.ceil(style.lineWidth * scale * 2 + 2);
  if (!Number.isFinite(bounds.x0)) return null;
  let x0 = Math.floor(bounds.x0) - pad, y0 = Math.floor(bounds.y0) - pad, x1 = Math.ceil(bounds.x1) + pad, y1 = Math.ceil(bounds.y1) + pad;
  if (p.crop) { x0 = Math.max(x0, Math.floor(p.crop[0] * ppu)); x1 = Math.min(x1, Math.ceil(p.crop[1] * ppu)); y0 = Math.max(y0, Math.floor(-p.crop[3] * ppu)); y1 = Math.min(y1, Math.ceil(-p.crop[2] * ppu)); }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, x1 - x0); canvas.height = Math.max(1, y1 - y0);
  const g = canvas.getContext('2d'); g.translate(-x0, -y0); draw(g);
  return { canvas, ox: -x0, oy: -y0, ppu };
}

/** A renderer for the thing layer with this style; lines take the word's colour (`p.ink`) or `ink`, the text colour. */
export function createRenderer(style, ink) {
  return {
    available: true,
    colour: p => lineRGB(style, p.ink || ink),
    render: (p, ppu, scale, rgb = lineRGB(style, p.ink || ink)) => {
      if (GROUND_IDS.has(p.id)) return groundSprite(p, ppu, scale, style, rgb);
      return drawSprite(p, ppu, scale, style, `rgb(${rgb.join(',')})`, q => 101 + q.variant * 977 + q.id.length * 31);
    },
  };
}
export const KINDS_2D = Object.keys(DRAW);
