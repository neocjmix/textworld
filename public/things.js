// Hand-made keyword things: ink and watercolour on tracing-paper scraps,
// glued over the map; streams and roads are strips of washi tape.
// Two layers above the text field: a normal "veil" layer (the translucent
// paper) and a multiply "ink" layer, so the text always shows through.
// Each thing is drawn once into a cached sprite and then only blitted.
import { visibleInstances } from './paint-damage.js';
import { CELL, hash } from './things-scene.js';

const SEPIA = '#4a372a';
let SEED = 1, SC = 1;
const rnd = () => (SEED = (SEED * 16807) % 2147483647) / 2147483647, jit = a => (rnd() - .5) * a;
const seedFrom = n => { SEED = (Math.floor(hash(Math.round(n), 977) * 2e9) % 2147483646) + 1; };
const jj = (s, i) => (hash(s, i) - .5) * 2.4;
let FILTER = null;
const filterable = g => (FILTER ??= typeof g.filter === 'string' && (() => { g.filter = 'blur(1px)'; const ok = g.filter === 'blur(1px)'; g.filter = 'none'; return ok; })());
const blur = (g, px) => { if (filterable(g)) g.filter = px ? `blur(${px * SC}px)` : 'none'; };

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return [c, c.getContext('2d')]; }

// ---------------- material textures (lazy, small, shared)
let TEX = null;
function textures() {
  if (TEX) return TEX;
  const N = 256, R = 2;
  let sd = 98765; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const mk = () => { const [c, g] = makeCanvas(N * R, N * R); g.scale(R, R); return [c, g]; };
  const noise = (octs, col, lo, hi) => { const [c, g] = mk(); g.imageSmoothingEnabled = true;
    for (const [cells, a] of octs) { const [sc, sg] = makeCanvas(cells, cells), d = sg.createImageData(cells, cells);
      for (let i = 0; i < d.data.length; i += 4) { d.data[i] = col[0]; d.data[i + 1] = col[1]; d.data[i + 2] = col[2]; d.data[i + 3] = (lo + r() * (hi - lo)) * 255; }
      sg.putImageData(d, 0, 0); g.globalAlpha = a; g.drawImage(sc, 0, 0, N, N); }
    return c; };
  const milk = noise([[6, 1], [16, .8], [44, .5], [110, .4]], [255, 255, 252], 0, .6);
  const pig = noise([[8, 1], [20, .8], [52, .6], [128, .5]], [0, 0, 0], 0, .9);
  const [fc, fg] = mk();
  for (let k = 0; k < 900; k++) { const x = r() * N, y = r() * N, L = 2 + r() * 9, a = r() * Math.PI * 2, bend = (r() - .5) * 3;
    fg.strokeStyle = r() < .55 ? `rgba(120,95,60,${.05 + r() * .12})` : `rgba(255,255,255,${.25 + r() * .35})`; fg.lineWidth = .2 + r() * .35;
    fg.beginPath(); fg.moveTo(x, y); fg.quadraticCurveTo(x + Math.cos(a) * L / 2 + bend, y + Math.sin(a) * L / 2 - bend, x + Math.cos(a) * L, y + Math.sin(a) * L); fg.stroke(); }
  const [gc, gg] = makeCanvas(128, 128), gd = gg.createImageData(128, 128);
  for (let i = 0; i < gd.data.length; i += 4) { const v = 160 + r() * 95; gd.data[i] = v; gd.data[i + 1] = v * .98; gd.data[i + 2] = v * .94; gd.data[i + 3] = 255; }
  gg.putImageData(gd, 0, 0);
  return (TEX = { milk, pig, fiber: fc, grain: gc, N });
}
// A random window of a texture; the caller clips.
const texAt = (g, img, seed, a = 1) => { const T = textures(); g.save(); g.globalAlpha *= a; g.drawImage(img, -hash(seed, 1) * T.N * .5 - 40, -hash(seed, 2) * T.N * .5 - 40, T.N, T.N); g.restore(); };

// ---------------- hand drawing: trembling ink, watercolour that misses the line, hatching
function dense(pts, closed, step = 2.5) { const out = [], n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
  if (!closed) out.push(pts[n - 1]); return out; }
function ink(g, pts, closed = false, w = .75) { g.save(); g.lineCap = g.lineJoin = 'round';
  if (w >= .6) { const d = dense(pts, closed, 3), ox = jit(1.4), oy = jit(1.4); g.strokeStyle = '#7a7670'; g.globalAlpha = .22; g.lineWidth = .32; g.beginPath();
    d.forEach(([x, y], i) => { const X = x + ox + jit(.9), Y = y + oy + jit(.9); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); if (closed) g.closePath(); g.stroke(); }
  g.strokeStyle = SEPIA;
  for (let pass = 0; pass < 2; pass++) { const d = dense(pts, closed); if (closed) d.push(d[0], d[1] || d[0]); g.lineWidth = pass ? w * .55 : w; g.globalAlpha = pass ? .4 : .9;
    g.beginPath(); d.forEach(([x, y], i) => { const X = x + jit(.55), Y = y + jit(.55); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.stroke(); }
  g.restore(); }
function shape(pts) { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; }
function wash(g, pts, color, a = .62) { g.save(); g.translate(jit(2), jit(1.6)); const p = shape(dense(pts, true, 4).map(([x, y]) => [x + jit(1.6), y + jit(1.6)]));
  g.globalAlpha = a; g.fillStyle = color; g.fill(p); g.clip(p);
  { const s0 = Math.floor(rnd() * 1e6); g.globalCompositeOperation = 'destination-out'; texAt(g, textures().pig, s0, .55); g.globalCompositeOperation = 'source-over'; }
  g.globalAlpha = .45; g.strokeStyle = color; g.lineWidth = 2.6; blur(g, .5); g.stroke(p); blur(g, 0); g.globalAlpha = .5; g.lineWidth = .7; g.stroke(p);
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); g.globalAlpha = .18; g.fillStyle = '#3b2a1a';
  for (let k = 0; k < 30; k++) { g.beginPath(); g.arc(Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)), Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys)), .35, 0, 7); g.fill(); }
  g.restore(); }
function hatch(g, pts, clipFn, sp = 1.8) { g.save(); g.clip(shape(pts)); if (clipFn) clipFn(g);
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs) - 30, x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys) + 30;
  g.strokeStyle = SEPIA; g.lineWidth = .42; g.globalAlpha = .55; g.beginPath();
  for (let x = x0; x < x1; x += sp) { g.moveTo(x + jit(.5), y1); g.lineTo(x + (y1 - y0) + jit(.5), y0); } g.stroke(); g.restore(); }
const half = cx => g => { g.beginPath(); g.rect(cx, -400, 800, 800); g.clip(); };
function canopy(x, y, rx, ry, bumps = 11) { const pts = []; for (let i = 0; i < 72; i++) { const t = i / 72 * Math.PI * 2, k = .86 + .16 * Math.abs(Math.sin(t * bumps / 2)) + jit(.03); pts.push([x + Math.cos(t) * rx * k, y + Math.sin(t) * ry * k]); } return pts; }

function sketch(g, t) {
  const { x, y: z } = t, s = t.s || 1; seedFrom(t.seed); g.save();
  const sh = t.kind === 'house' ? [x + 9, z + 9, 19, 6.5] : t.kind === 'flower' ? [x + 4, z + 5, 9, 3] : [x + 7 * s, z + 1, 11 * s, 3.8 * s];
  wash(g, canopy(sh[0], sh[1], sh[2], sh[3], 0), '#8f88aa', .32);
  if (t.kind === 'tree') {
    if (t.pine) { const top = z - 40 * s, base = z - 5 * s, w = 11 * s, L = [], R = [];
      for (let i = 0; i <= 6; i++) { const yy = top + (base - top) * i / 6, xx = w * i / 6 + (i % 2 ? 0 : 2.4 * s) * (i > 0); L.push([x - xx, yy]); R.unshift([x + xx, yy]); }
      const pts = [...L, ...R]; wash(g, [[x - 1, z], [x + 1, z], [x + 1, base], [x - 1, base]], '#8a6a4c'); wash(g, pts, '#6f8f70', .66); hatch(g, pts, half(x + 1)); ink(g, pts, true);
      ink(g, [[x - 1, base + 1], [x - 1, z]]); ink(g, [[x + 1.2, base + 1], [x + 1, z]]); }
    else { const cy = z - 22 * s, pts = canopy(x, cy, 10 * s, 10.5 * s);
      wash(g, [[x - 1.6 * s, z], [x + 1.6 * s, z], [x + 1.2 * s, z - 13 * s], [x - 1.2 * s, z - 13 * s]], '#8a6a4c');
      wash(g, pts, '#93ab72', .66); hatch(g, pts, g2 => { g2.beginPath(); g2.arc(x + 6 * s, cy + 6 * s, 10 * s, 0, 7); g2.clip(); }); ink(g, pts, true);
      ink(g, [[x - 1.6 * s, z], [x - 1.1 * s, cy + 8 * s]]); ink(g, [[x + 1.6 * s, z], [x + 1.2 * s, cy + 8 * s]]);
      for (const [dx, dy] of [[-4, -3], [3, -6], [-1, 3]]) { const a = x + dx * s, b = cy + dy * s; ink(g, [[a - 2 * s, b], [a - .8 * s, b - 1.3 * s], [a + .8 * s, b - 1.3 * s], [a + 2 * s, b]], false, .5); } } }
  if (t.kind === 'house') { const ax = x, gy = z + 7, x0 = ax - 14, x1 = ax + 6, y0 = gy, wh = 15, d = [9, -6], rh = 11, mid = (x0 + x1) / 2;
    const side = [[x1, y0], [x1 + d[0], y0 + d[1]], [x1 + d[0], y0 + d[1] - wh], [x1, y0 - wh]], front = [[x0, y0], [x1, y0], [x1, y0 - wh], [x0, y0 - wh]];
    const roofSide = [[x1 + 2, y0 - wh], [x1 + d[0] + 2, y0 + d[1] - wh], [x1 + d[0] - 4, y0 + d[1] - wh - rh], [mid + 2, y0 - wh - rh - 4], [mid, y0 - wh - rh]], gable = [[x0 - 3, y0 - wh], [x1 + 3, y0 - wh], [mid, y0 - wh - rh]];
    const chim = [[x1 - 1, y0 - wh - 8], [x1 + 3, y0 - wh - 9], [x1 + 3, y0 - wh - 17], [x1 - 1, y0 - wh - 16]];
    wash(g, [...front, ...side.slice(1, 3)], '#e6cf9f', .7); hatch(g, side); wash(g, roofSide, '#b4664a', .7); wash(g, gable, '#c47a58', .66); hatch(g, roofSide, null, 2.4); wash(g, chim, '#a35a40', .7);
    for (const p of [chim, side, front, roofSide, gable]) ink(g, p, true);
    const door = [[ax - 7, y0], [ax - 2, y0], [ax - 2, y0 - 9], [ax - 7, y0 - 9]], win = [[x0 + 3, y0 - 11], [x0 + 7, y0 - 11], [x0 + 7, y0 - 7], [x0 + 3, y0 - 7]];
    wash(g, door, '#7a5a44', .7); wash(g, win, '#e2c27a', .7); ink(g, door, true, .6); ink(g, win, true, .6); ink(g, [[x0 + 5, y0 - 11], [x0 + 5, y0 - 7]], false, .4);
    for (let k = 0; k < 4; k++) { const yy = y0 - wh - rh - 2 + k * 2.6; ink(g, [[mid + 4 + k * 2.2, yy - 1], [x1 + d[0] - 2 - k * .5, yy + d[1] + 9]], false, .3); } }
  if (t.kind === 'flower') { for (const [dx, dz, h, c] of [[-5, 1, 9, '#d49a94'], [3, -2, 12, '#e2b878'], [7, 3, 7, '#a69abb']]) { const fx = x + dx, fy = z + dz + 4;
      ink(g, [[fx, fy], [fx + .8, fy - h * .5], [fx, fy - h]], false, .55); const head = canopy(fx, fy - h - 1, 2.6, 2.2, 5); wash(g, head, c, .8); ink(g, head, true, .5);
      g.fillStyle = '#c99a3a'; g.beginPath(); g.arc(fx, fy - h - 1, .8, 0, 7); g.fill(); ink(g, [[fx, fy - h * .45], [fx - 2.6, fy - h * .45 - 1.4]], false, .45); } }
  g.restore(); }
function pond(g, x, y, seed) { seedFrom(seed); const pts = canopy(x, y, 23, 10.5, 0);
  wash(g, pts, '#9fbcc4', .75); wash(g, canopy(x + 3, y + 2, 14, 5.5, 0), '#7d9fae', .55); ink(g, pts, true);
  for (const [dx, dy, l] of [[-9, -2, 7], [2, 3, 9], [6, -4, 5]]) ink(g, [[x + dx, y + dy], [x + dx + l * .5, y + dy - .6], [x + dx + l, y + dy]], false, .45);
  const pad = canopy(x - 12, y - 3, 3.4, 1.8, 0); wash(g, pad, '#93ab72', .8); ink(g, pad, true, .5); }
function stones(g, x, y, seed) { seedFrom(seed); for (let k = 0; k < 4; k++) { const st = canopy(x - 10 + k * 6.5, y + (k % 2 ? 2.2 : -1.5), 3.1, 1.9, 0); wash(g, st, '#c9b493', .8); ink(g, st, true, .55); } }
function bridge(g, x, y, ang, seed) { seedFrom(seed); g.save(); g.translate(x, y); g.rotate(ang); const L = 17, W = 7.5;
  wash(g, [[-L, -W], [L, -W], [L, W], [-L, W]], '#b08a64', .85);
  g.save(); g.strokeStyle = SEPIA; g.globalAlpha = .55; g.lineWidth = .45; for (let k = -L + 2.5; k < L; k += 2.6) { g.beginPath(); g.moveTo(k + jit(.4), -W + .5); g.lineTo(k + jit(.4), W - .5); g.stroke(); } g.restore();
  ink(g, [[-L - 1, -W], [L + 1, -W]]); ink(g, [[-L - 1, W], [L + 1, W]]); ink(g, [[-L - 1, -W - 2.5], [L + 1, -W - 2.5]], false, .55);
  for (const k of [-L, 0, L]) ink(g, [[k, -W], [k, -W - 3.2]], false, .6); g.restore(); }

// ---------------- washi tape for streams and roads
const PATTERNS = {};
function tapePat(kind) { if (PATTERNS[kind]) return PATTERNS[kind]; const [c, g] = makeCanvas(24, 24);
  g.fillStyle = kind === 'water' ? '#a9c3bd' : '#cfae83'; g.fillRect(0, 0, 24, 24);
  if (kind === 'water') { g.strokeStyle = 'rgba(70,105,100,.5)'; g.lineWidth = 1; for (const y of [3, 9, 15, 21]) { g.beginPath(); for (let x = 0; x <= 24; x++) { const yy = y + Math.sin(x / 24 * Math.PI * 2) * 1.1; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); } }
  else { g.fillStyle = 'rgba(110,80,50,.25)'; for (const [x, y] of [[4, 5], [15, 12], [9, 19], [20, 3]]) { g.beginPath(); g.arc(x, y, 1, 0, 7); g.fill(); } }
  return (PATTERNS[kind] = c); }
function torn(p, x, y0, y1, seed) { for (let i = 0; i <= 6; i++) p.lineTo(x + (hash(seed, i) - .5) * 2.4, y0 + (y1 - y0) * i / 6); }
function tape(g, x1, y1, w, kind, seed) {
  const pat = g.createPattern(tapePat(kind), 'repeat'); pat.setTransform(new DOMMatrix().scale(.5));
  const L = Math.hypot(x1, y1), a = Math.atan2(y1, x1) + (hash(seed, 9) - .5) * .06, ext = w * .55;
  g.save(); g.rotate(a);
  const p = new Path2D(); p.moveTo(-ext, -w / 2); p.lineTo(L + ext, -w / 2); torn(p, L + ext, -w / 2, w / 2, seed); p.lineTo(-ext, w / 2); torn(p, -ext, w / 2, -w / 2, seed + 7); p.closePath();
  g.save(); g.shadowColor = 'rgba(80,60,40,.16)'; g.shadowBlur = 2 * SC; g.shadowOffsetY = SC; g.globalAlpha = .78; g.fillStyle = pat; g.fill(p); g.restore();
  g.save(); g.strokeStyle = kind === 'water' ? 'rgba(150,180,172,.55)' : 'rgba(200,165,120,.55)'; g.lineWidth = .3;
  for (const [ex, dir, sd] of [[L + ext, 1, seed], [-ext, -1, seed + 7]]) for (let k = 0; k < 9; k++) { const yy = -w / 2 + w * hash(sd, 30 + k), l2 = .6 + hash(sd, 40 + k) * 2.2; g.beginPath(); g.moveTo(ex - dir * .5, yy); g.lineTo(ex + dir * l2, yy + (hash(sd, 50 + k) - .5) * 1.5); g.stroke(); }
  g.restore();
  g.save(); g.clip(p); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(-ext, -w / 2, L + 2 * ext, 1.2); g.fillRect(-ext, w / 2 - 1.2, L + 2 * ext, 1.2);
  if (kind === 'path') { g.strokeStyle = 'rgba(100,72,48,.55)'; g.lineWidth = .7; g.setLineDash([2.4, 2]); g.beginPath(); g.moveTo(-ext, 0); g.lineTo(L + ext, 0); g.stroke(); g.setLineDash([]); }
  const T = textures(); texAt(g, T.fiber, seed, 1); texAt(g, T.milk, seed + 3, .3);
  const cx = L * hash(seed, 21); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = .8; g.beginPath(); g.moveTo(cx - 3, -w / 2); g.lineTo(cx + 2, w / 2); g.stroke();
  g.strokeStyle = 'rgba(40,30,20,.07)'; g.beginPath(); g.moveTo(cx - 2.2, -w / 2); g.lineTo(cx + 2.8, w / 2); g.stroke();
  g.globalCompositeOperation = 'multiply'; g.globalAlpha = .14; const gp = g.createPattern(T.grain, 'repeat'); gp.setTransform(new DOMMatrix().scale(.5)); g.fillStyle = gp; g.fillRect(-ext - 5, -w, L + 2 * ext + 10, 2 * w);
  g.restore(); g.restore(); }

// ---------------- tracing-paper scraps
function cut(x0, y0, x1, y1, seed) { const m = 3, c = i => 1.2 + hash(seed, i) * 4.5, X0 = x0 - m, X1 = x1 + m, Y0 = y0 - m, Y1 = y1 + m;
  return [[X0 + c(1), Y0 + jj(seed, 2)], [X1 - c(3), Y0 + jj(seed, 4)], [X1 + jj(seed, 5), Y0 + c(6)], [X1 + jj(seed, 7), Y1 - c(8)], [X1 - c(9), Y1 + jj(seed, 10)], [X0 + c(11), Y1 + jj(seed, 12)], [X0 + jj(seed, 13), Y1 - c(14)], [X0 + jj(seed, 15), Y0 + c(16)]]; }
function tracingPiece(v, pts, seed) {
  const p = shape(pts), T = textures(), lc = pts[Math.floor(hash(seed, 60) * pts.length)];
  v.save(); blur(v, 1.6); v.fillStyle = 'rgba(70,55,30,.07)'; v.beginPath(); v.arc(lc[0] + .8, lc[1] + 1.1, 3, 0, 7); v.fill(); blur(v, 0); v.restore();
  v.save(); v.shadowColor = 'rgba(60,50,30,.10)'; v.shadowBlur = 1.4 * SC; v.shadowOffsetY = .6 * SC; v.fillStyle = 'rgba(250,250,245,.30)'; v.fill(p); v.shadowColor = 'transparent'; v.clip(p);
  texAt(v, T.milk, seed, .3); texAt(v, T.fiber, seed + 9, .8);
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (filterable(v)) { blur(v, 1.3);
    for (let k = 0; k < 3; k++) { const yy = y0 + (y1 - y0) * (.2 + .3 * k + jj(seed, 70 + k) * .05), amp = 1.5 + hash(seed, 80 + k) * 2; v.lineWidth = 2.4;
      for (const [col, off] of [['rgba(255,255,255,.45)', 0], ['rgba(80,65,40,.06)', 1.8]]) { v.strokeStyle = col; v.beginPath();
        for (let x = x0 - 4; x <= x1 + 4; x += 3) { const Y = yy + off + Math.sin(x * .19 + k * 2 + seed) * amp; x === x0 - 4 ? v.moveTo(x, Y) : v.lineTo(x, Y); } v.stroke(); } }
    blur(v, 0); }
  const lg = v.createLinearGradient(lc[0], lc[1], (x0 + x1) / 2, (y0 + y1) / 2); lg.addColorStop(0, 'rgba(255,255,255,.35)'); lg.addColorStop(.35, 'rgba(255,255,255,0)'); v.fillStyle = lg; v.fillRect(x0 - 5, y0 - 5, x1 - x0 + 10, y1 - y0 + 10);
  // Glue soaks the paper clearer, with a faint glossy rim.
  for (let k = 0; k < 2; k++) { const gx = x0 + hash(seed, 20 + k) * (x1 - x0), gy = y0 + hash(seed, 30 + k) * (y1 - y0), r = 6 + hash(seed, 40 + k) * 8;
    const rg = v.createRadialGradient(gx, gy, 0, gx, gy, r); rg.addColorStop(0, 'rgba(0,0,0,.45)'); rg.addColorStop(.75, 'rgba(0,0,0,.3)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    v.globalCompositeOperation = 'destination-out'; v.fillStyle = rg; v.fillRect(gx - r, gy - r, 2 * r, 2 * r); v.globalCompositeOperation = 'source-over';
    v.strokeStyle = 'rgba(255,255,255,.4)'; v.lineWidth = .5; v.beginPath(); v.ellipse(gx, gy, r * .78, r * .66, hash(seed, 90 + k), 0, 7); v.stroke(); }
  v.strokeStyle = 'rgba(160,150,130,.18)'; v.lineWidth = .4; v.beginPath(); const wx = x0 + 4, wy = y0 + 5 + hash(seed, 50) * 6; v.moveTo(wx, wy); v.quadraticCurveTo(wx + 8, wy - 2, wx + 15, wy + 1.5); v.stroke(); v.restore();
  v.save(); v.strokeStyle = 'rgba(255,255,255,.95)'; v.lineWidth = .8; v.stroke(p); v.translate(.4, .5); v.strokeStyle = 'rgba(90,80,60,.16)'; v.lineWidth = .45; v.stroke(p); v.restore(); }
function hull(P) { P = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1)); }
const tbox = t => { const { x, y: z } = t, s = t.s || 1; return t.kind === 'tree' ? [x - 13 * s, z - (t.pine ? 43 : 35) * s, x + 13 * s + 5, z + 5] : t.kind === 'house' ? [x - 19, z - 24, x + 22, z + 13] : [x - 9, z - 12, x + 13, z + 8]; };
function groupCut(members, seed) { const pts = members.flatMap(t => { const [a, b, c, d] = tbox(t); return [[a - 3, b - 3], [c + 3, b - 3], [c + 3, d + 3], [a - 3, d + 3]]; }), H = hull(pts), out = [];
  H.forEach((a, i) => { const b = H[(i + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 9));
    for (let k = 0; k < n; k++) { const t = k / n; out.push([a[0] + (b[0] - a[0]) * t + jj(seed, i * 20 + k) * .7, a[1] + (b[1] - a[1]) * t + jj(seed, i * 20 + k + 9) * .7]); } });
  return out; }

// ---------------- sprites
const local = t => ({ ...t, x: 0, y: 0 });
function bounds(item) {
  const grow = ([a, b, c, d], m) => [a - m, b - m, c + m, d + m];
  switch (item.kind) {
    case 'tree': case 'house': case 'flower': return grow(tbox(local(item)), 12);
    case 'forest': { const bs = item.members.map(tbox); return grow([Math.min(...bs.map(b => b[0])), Math.min(...bs.map(b => b[1])), Math.max(...bs.map(b => b[2])), Math.max(...bs.map(b => b[3]))], 12); }
    case 'pond': return [-34, -20, 34, 20];
    case 'stones': return [-22, -12, 22, 14];
    case 'bridge': return [-28, -28, 28, 28];
    case 'tape': { const m = (item.tape === 'water' ? 21 : 13) + 6; return [Math.min(0, item.dx) - m, Math.min(0, item.dy) - m, Math.max(0, item.dx) + m, Math.max(0, item.dy) + m]; }
  }
  return [-20, -20, 20, 20];
}
function paint(item, v, l) {
  const s = item.seed;
  switch (item.kind) {
    case 'tree': case 'house': case 'flower': { const t = local(item); tracingPiece(v, cut(...tbox(t), s), s); sketch(l, t); break; }
    case 'forest': tracingPiece(v, groupCut(item.members, s), s); for (const t of item.members) sketch(l, t); break;
    case 'pond': tracingPiece(v, cut(-26, -13, 26, 13, s), s); pond(l, 0, 0, s); break;
    case 'stones': tracingPiece(v, cut(-14, -5, 14, 6, s), s); stones(l, 0, 0, s); break;
    case 'bridge': v.save(); v.rotate(item.ang); tracingPiece(v, cut(-19, -12, 19, 9, s), s); v.restore(); bridge(l, 0, 0, item.ang, s); break;
    case 'tape': tape(l, item.dx, item.dy, item.tape === 'water' ? 21 : 13, item.tape, s); break;
  }
}
const SCALES = [1, 1.5, 2, 3, 4];
const spriteKey = ({ alpha, x, y, ...shape }) => JSON.stringify(shape);
function render(item, scale) {
  const [x0, y0, x1, y1] = bounds(item), w = (x1 - x0) * scale, h = (y1 - y0) * scale;
  const [vc, v] = makeCanvas(w, h), [lc, l] = makeCanvas(w, h);
  SC = scale;
  for (const g of [v, l]) { g.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale); }
  paint(item, v, l);
  return { veil: vc, ink: lc, x0, y0, w: x1 - x0, h: y1 - y0 };
}

export function createThingLayer(veilCanvas, inkCanvas, { onPending } = {}) {
  const veil = veilCanvas.getContext('2d'), inkCtx = inkCanvas.getContext('2d');
  const cache = new Map();
  let signature = '', items = [], version = 0, keys = new WeakMap();
  const sprite = (item, scale, budget) => {
    let key = keys.get(item); if (!key) { key = spriteKey(item); keys.set(item, key); }
    const id = key + '@' + scale; let hit = cache.get(id);
    if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
    if (performance.now() > budget) return null;
    hit = render(item, scale); cache.set(id, hit);
    if (cache.size > 360) cache.delete(cache.keys().next().value);
    return hit;
  };
  return {
    setItems(next) { items = next; version++; signature = ''; },
    clear() { if (signature === 'clear') return; signature = 'clear'; for (const [c, g] of [[veilCanvas, veil], [inkCanvas, inkCtx]]) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); } },
    /** camera in cells; cursor in viewport CSS px (or null); pixel size of the field canvas. */
    draw({ world, camera, zoom, width, height, pixelWidth, pixelHeight, dpr, cursor }) {
      const sig = [version, camera.x, camera.y, zoom, width, height, pixelWidth, pixelHeight, cursor?.x, cursor?.y].join(':');
      if (sig === signature && !this.pending) return;
      signature = sig; this.pending = false;
      for (const c of [veilCanvas, inkCanvas]) { if (c.width !== pixelWidth) c.width = pixelWidth; if (c.height !== pixelHeight) c.height = pixelHeight; }
      for (const g of [veil, inkCtx]) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, pixelWidth, pixelHeight); g.setTransform(dpr, 0, 0, dpr, 0, 0); }
      if (!items.length || !world) return;
      const need = zoom * Math.min(dpr, 3), scale = SCALES.find(s => s >= need - 1e-6) || SCALES[SCALES.length - 1];
      const W = world.width * CELL.width, H = world.height * CELL.height, cx = camera.x * CELL.width, cy = camera.y * CELL.height;
      const viewW = width / zoom, viewH = height / zoom, budget = performance.now() + 10;
      for (const item of items) {
        if (!(item.alpha > .02)) continue;
        for (const Y of visibleInstances(item.y, H, cy - 90, cy + viewH + 90)) for (const X of visibleInstances(item.x, W, cx - 140, cx + viewW + 140)) {
          const sp = sprite(item, scale, budget);
          if (!sp) { this.pending = true; continue; }
          const sx = (X - cx + sp.x0) * zoom, sy = (Y - cy + sp.y0) * zoom;
          if (sx > width || sy > height || sx + sp.w * zoom < 0 || sy + sp.h * zoom < 0) continue;
          veil.globalAlpha = inkCtx.globalAlpha = Math.min(1, item.alpha);
          veil.drawImage(sp.veil, sx, sy, sp.w * zoom, sp.h * zoom);
          inkCtx.drawImage(sp.ink, sx, sy, sp.w * zoom, sp.h * zoom);
        }
      }
      veil.globalAlpha = inkCtx.globalAlpha = 1;
      // Things step aside around your own cursor so you can always see what you write.
      if (cursor) for (const g of [veil, inkCtx]) {
        const rg = g.createRadialGradient(cursor.x, cursor.y, 12 * zoom, cursor.x, cursor.y, 58 * zoom);
        rg.addColorStop(0, 'rgba(0,0,0,.8)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = rg; g.fillRect(0, 0, width, height); g.globalCompositeOperation = 'source-over';
      }
      if (this.pending) onPending?.();
    },
  };
}
