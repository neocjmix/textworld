// Design lab for 3D keyword things: pick a shading draft, tune it, and see the
// models up close, all together, and at the map's real text scale.
import { THREE, KINDS, PRESETS, PARAMS, COLORS, createToonMaterial, contactShadow } from './things-3d.js';

const $ = id => document.getElementById(id);
const dpr = Math.min(3, devicePixelRatio || 1);
const params = new URLSearchParams(location.search);
let presetId = PRESETS[params.get('preset')] ? params.get('preset') : 'chosen';
let settings = { ...PRESETS[presetId] };
let kind = KINDS[params.get('kind')] ? params.get('kind') : 'house';
let lightYaw = PRESETS[presetId].lightYaw ?? -35;

const material = createToonMaterial();
const cache = new Map();
function thing(id, seed = 7) {
  const key = id + ':' + seed;
  if (!cache.has(key)) cache.set(key, KINDS[id].make(seed));
  return cache.get(key);
}
// One scene per render: the thing and its contact shadow.
function sceneFor(id, seed, yaw = 0) {
  const { geometry, shadow } = thing(id, seed);
  const scene = new THREE.Scene(), group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));
  const contact = shadow ? contactShadow(shadow, settings.shadow) : null; if (contact) group.add(contact);
  group.rotation.y = yaw;
  scene.add(group);
  return { scene, radius: geometry.boundingSphere.radius, centre: geometry.boundingSphere.center, contact };
}
// A fixed three-quarter view from the front, slightly above: the sticker angle.
const ELEVATION = 32 * Math.PI / 180, AZIMUTH = -24 * Math.PI / 180;
function camera(radius, centre, aspect = 1) {
  const r = radius * 1.04, cam = new THREE.OrthographicCamera(-r * aspect, r * aspect, r, -r, .1, 100);
  const dir = new THREE.Vector3(Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(AZIMUTH) * Math.cos(ELEVATION));
  cam.position.copy(centre).addScaledVector(dir, 30); cam.lookAt(centre);
  cam.updateMatrixWorld();
  return { cam, dir };
}
function prepare(dir) {
  const yaw = lightYaw * Math.PI / 180;
  material.uniforms.uView.value.copy(dir);
  material.uniforms.uLight.value.set(Math.sin(yaw) * .75, .85, Math.cos(yaw) * .75).normalize();
  material.apply(settings);
}

// Offscreen renderer for tiles and map sprites.
const tiles = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
tiles.setClearColor(0x000000, 0);
function sprite(id, seed, pixelsPerUnit, yaw = 0) {
  const { scene, radius, centre } = sceneFor(id, seed, yaw);
  const { cam, dir } = camera(radius, centre);
  prepare(dir);
  const size = Math.max(8, Math.ceil(radius * 2.08 * pixelsPerUnit));
  tiles.setPixelRatio(1); tiles.setSize(size, size, false);
  tiles.render(scene, cam);
  const out = document.createElement('canvas'); out.width = out.height = size;
  out.getContext('2d').drawImage(tiles.domElement, 0, 0);
  // Where the thing's ground origin lands, so it can stand on its word.
  const origin = new THREE.Vector3(0, 0, 0).project(cam);
  return { canvas: out, ox: (origin.x + 1) / 2 * size, oy: (1 - origin.y) / 2 * size };
}

// ---------------------------------------------------------------- close-up
const closeCanvas = $('closeup');
const close = new THREE.WebGLRenderer({ canvas: closeCanvas, antialias: true, alpha: true });
close.setClearColor(0x000000, 0);
let spin = 0, dragging = null, idleSince = performance.now(), frame = null;
function drawClose() {
  frame = null;
  const width = closeCanvas.clientWidth, height = closeCanvas.clientHeight;
  close.setPixelRatio(dpr); close.setSize(width, height, false);
  const { scene, radius, centre } = sceneFor(kind, 7, spin);
  const { cam, dir } = camera(radius * 1.02, centre, width / height);
  prepare(dir);
  close.render(scene, cam);
  if (!dragging && performance.now() - idleSince > 1500 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    spin += .004; frame = requestAnimationFrame(drawClose);
  }
}
const requestClose = () => { if (!frame) frame = requestAnimationFrame(drawClose); };
closeCanvas.addEventListener('pointerdown', e => { dragging = { x: e.clientX, spin }; closeCanvas.setPointerCapture(e.pointerId); });
closeCanvas.addEventListener('pointermove', e => { if (!dragging) return; spin = dragging.spin + (e.clientX - dragging.x) * .012; requestClose(); });
const release = () => { dragging = null; idleSince = performance.now(); setTimeout(requestClose, 1600); };
closeCanvas.addEventListener('pointerup', release); closeCanvas.addEventListener('pointercancel', release);

// ---------------------------------------------------------------- sheet of all things
function drawSheet() {
  const canvas = $('sheet'), width = canvas.clientWidth, cols = width < 520 ? 2 : 3, ids = Object.keys(KINDS);
  const tile = width / cols, rows = Math.ceil(ids.length / cols), label = 22;
  canvas.width = width * dpr; canvas.height = rows * (tile + label) * dpr; canvas.style.height = rows * (tile + label) + 'px';
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, rows * (tile + label));
  ids.forEach((id, i) => {
    const x = (i % cols) * tile, y = Math.floor(i / cols) * (tile + label);
    const { radius } = sceneFor(id, 7);
    const s = sprite(id, 7, tile * dpr * .92 / (radius * 2.08));
    g.drawImage(s.canvas, x + tile * .04, y + tile * .04, tile * .92, tile * .92);
    g.fillStyle = '#555'; g.font = '13px Arial, sans-serif'; g.textAlign = 'center';
    g.fillText(KINDS[id].label, x + tile / 2, y + tile + 14);
  });
}

// ---------------------------------------------------------------- map at real scale
// One world unit of the models is about 11 map pixels at zoom 1, which keeps a
// tree as tall as today's sticker (about 1.5 lines of text).
const UNIT = 11, CELL = { w: 9, h: 26 };
// Small things are drawn a little larger than life so they read beside text.
const SIZE = { flower: 1.8, house: 1.15, stones: 1.4, pond: 1.1, fruitTree: 1, tree: 1, pine: .95 };
const MAP = [
  { text: '나무가', col: 3, row: 3, thing: 'tree', seed: 3 },
  { text: '나무', col: 11, row: 2, thing: 'pine', seed: 5 }, { text: '나무', col: 16, row: 3, thing: 'fruitTree', seed: 9 }, { text: '나무', col: 21, row: 2, thing: 'pine', seed: 2 },
  { text: '우리', col: 3, row: 7 }, { text: '집에', col: 9, row: 7, thing: 'house', seed: 4 }, { text: '꽃이', col: 18, row: 7, thing: 'flower', seed: 6 },
  { text: '물', col: 4, row: 11 }, { text: '물', col: 20, row: 11 }, { stream: [4, 20, 11] },
  { text: '길', col: 12, row: 10 }, { text: '길', col: 12, row: 14 }, { bridge: [12.5, 11] },
  { text: '맑은', col: 3, row: 15 }, { text: '물', col: 9, row: 15, thing: 'pond', seed: 8, flat: true },
  { text: '돌다리', col: 17, row: 15 }, { text: '길', col: 24, row: 15, thing: 'stones', seed: 3, flat: true },
  { text: '흙', col: 3, row: 18 }, { text: '길', col: 7, row: 18 }, { text: '길', col: 22, row: 18 }, { road: [7, 22, 18] },
];
function drawMap() {
  const canvas = $('map'), width = canvas.clientWidth, zoom = $('zoom2').checked ? 2 : 1, cw = CELL.w * zoom, ch = CELL.h * zoom;
  const rows = 20, height = Math.min(rows * ch, zoom === 1 ? 560 : 900);
  canvas.width = width * dpr; canvas.height = height * dpr; canvas.style.height = height + 'px';
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const left = Math.max(0, (width - 28 * cw) / 2) / zoom;
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
  g.fillStyle = '#cdcdcd';
  for (let y = 13 * zoom; y < height; y += 26 * zoom) for (let x = 13 * zoom; x < width; x += 26 * zoom) g.fillRect(x - .65 * zoom, y - .65 * zoom, 1.3 * zoom, 1.3 * zoom);
  const px = col => (left + col * CELL.w) * zoom, py = row => row * ch;
  const ppu = UNIT * zoom * dpr;
  const place = (s, x, y) => g.drawImage(s.canvas, x - s.ox / dpr, y - s.oy / dpr, s.canvas.width / dpr, s.canvas.height / dpr);
  // Flat things lie under the text: streams, roads, ponds, stones.
  const segment = (id, [a, b, row], seed) => {
    const x0 = px(a + 1), x1 = px(b + 1), y = py(row) + ch / 2, s = sprite(id, seed, ppu);
    const scale = (x1 - x0) / (3.4 * UNIT * zoom);
    g.save(); g.translate((x0 + x1) / 2, y); g.scale(scale, 1);
    g.drawImage(s.canvas, -s.ox / dpr, -s.oy / dpr, s.canvas.width / dpr, s.canvas.height / dpr); g.restore();
  };
  for (const item of MAP) {
    if (item.stream) segment('stream', item.stream, 4);
    if (item.road) segment('road', item.road, 5);
    if (item.flat) place(sprite(item.thing, item.seed, ppu * (SIZE[item.thing] || 1)), px(item.col + [...item.text].length), py(item.row) + ch / 2 + 2 * zoom);
  }
  g.fillStyle = '#202020'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${18 * zoom}px "Textworld Sarasa", monospace`;
  for (const item of MAP) if (item.text) [...item.text].forEach((ch2, i) => g.fillText(ch2, px(item.col + i * 2 + 1), py(item.row) + ch / 2 + zoom));
  // Standing things sit on top of their word, back to front.
  const standing = MAP.filter(item => item.thing && !item.flat).sort((a, b) => a.row - b.row);
  for (const item of MAP) if (item.bridge) place(sprite('bridge', 3, ppu, Math.PI / 2), px(item.bridge[0]), py(item.bridge[1]) + ch / 2);
  for (const item of standing) place(sprite(item.thing, item.seed, ppu * (SIZE[item.thing] || 1)), px(item.col + [...item.text].length), py(item.row) - 2 * zoom);
}

// ---------------------------------------------------------------- controls
function renderAll() { requestClose(); drawSheet(); drawMap(); showValues(); }
function chips(host, entries, current, choose) {
  host.replaceChildren(...entries.map(([id, label]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', String(id === current));
    b.addEventListener('click', () => { for (const o of host.children) o.setAttribute('aria-pressed', String(o === b)); choose(id); });
    return b;
  }));
}
function controls() {
  const host = $('controls');
  host.replaceChildren();
  const yaw = document.createElement('label');
  yaw.innerHTML = `<span>빛 방향</span><output>${lightYaw}°</output><input type="range" min="-90" max="90" step="1" value="${lightYaw}">`;
  yaw.querySelector('input').addEventListener('input', e => { lightYaw = +e.target.value; yaw.querySelector('output').textContent = lightYaw + '°'; schedule(); });
  host.append(yaw);
  for (const [key, label, min, max, step] of PARAMS) {
    const row = document.createElement('label');
    row.innerHTML = `<span>${label}</span><output>${settings[key]}</output><input type="range" min="${min}" max="${max}" step="${step}" value="${settings[key]}">`;
    row.querySelector('input').addEventListener('input', e => { settings[key] = +e.target.value; row.querySelector('output').textContent = settings[key]; schedule(); });
    host.append(row);
  }
  for (const [key, label] of COLORS) {
    const row = document.createElement('label'); row.className = 'color';
    row.innerHTML = `<span>${label}</span><input type="color" value="${settings[key]}">`;
    row.querySelector('input').addEventListener('input', e => { settings[key] = e.target.value; schedule(); });
    host.append(row);
  }
}
let pending = null;
const schedule = () => { clearTimeout(pending); requestClose(); pending = setTimeout(() => { drawSheet(); drawMap(); showValues(); }, 120); };
function showValues() {
  const { name, note, lightYaw: _, ...values } = settings;
  $('values').textContent = JSON.stringify({ preset: presetId, lightYaw, ...values });
}
function choosePreset(id) {
  presetId = id; settings = { ...PRESETS[id] }; lightYaw = PRESETS[id].lightYaw ?? -35; $('preset-note').textContent = PRESETS[id].note;
  history.replaceState(null, '', `?preset=${id}&kind=${kind}`);
  controls(); renderAll();
}
chips($('presets'), Object.entries(PRESETS).map(([id, p]) => [id, p.name]), presetId, choosePreset);
chips($('kinds'), Object.entries(KINDS).map(([id, k]) => [id, k.label]), kind, id => { kind = id; spin = 0; history.replaceState(null, '', `?preset=${presetId}&kind=${kind}`); requestClose(); });
$('reset').addEventListener('click', () => choosePreset(presetId));
$('copy').addEventListener('click', async () => {
  $('values').hidden = false;
  try { await navigator.clipboard.writeText($('values').textContent); $('copy').textContent = '복사했어요'; } catch { $('copy').textContent = '아래 값을 복사하세요'; }
  setTimeout(() => { $('copy').textContent = '값 복사'; }, 1600);
});
$('zoom2').addEventListener('change', drawMap);
$('preset-note').textContent = PRESETS[presetId].note;
controls();
let resizeTimer = null;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderAll, 150); });
document.fonts?.load('18px "Textworld Sarasa"', '나무집꽃물길').finally(renderAll);
window.thingsLab = { ready: () => cache.size >= Object.keys(KINDS).length, settings: () => settings };
