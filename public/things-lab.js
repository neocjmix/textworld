// Style lab for keyword things: 3D line rendering or 2D illustration, line
// colour (the text colour by default), width and strength, and the
// renderer's own controls. The map preview runs the real pipeline (scene →
// placements → renderer → layer), so it is what the map draws. "Apply"
// saves the style on this device, and the map uses it on its next load.
import { writePlan, cellKey } from '../shared/world.js';
import { buildScene } from './things-scene.js';
import { createThingLayer, UNIT } from './things-layer.js';
import { createRenderer as create3d } from './things-render-3d.js';
import { createRenderer as create2d } from './things-render-2d.js';
import { MODES, STYLE_DEFAULTS, STYLE_PARAMS, loadStyle, saveStyle, clearStyle } from './things-style.js';

const $ = id => document.getElementById(id);
const dpr = Math.min(3, devicePixelRatio || 1);
const TEXT_INK = '#202020'; // the map's --ink
const params = new URLSearchParams(location.search);
let style = loadStyle();
if (params.get('mode') === '2d' || params.get('mode') === '3d') style.mode = params.get('mode');
let renderer = null;
// Models built off the main thread arrive later: draw the sheet and close-up again then.
let unsubscribe = null, sheetFrame = null;
const makeRenderer = () => {
  renderer = (style.mode === '2d' ? create2d : create3d)(style, TEXT_INK);
  unsubscribe?.();
  unsubscribe = renderer.subscribe?.(() => { requestClose(); if (!sheetFrame) sheetFrame = requestAnimationFrame(() => { sheetFrame = null; drawSheet(); }); }) ?? null;
  return renderer;
};

// ---------------------------------------------------------------- samples
const SAMPLES = {
  tree: { label: '나무' }, fruitTree: { label: '열매 나무' }, pine: { label: '숲의 소나무' }, house: { label: '집', opts: { roof: 0 } },
  building: { label: '건물: 아파트', opts: { floors: 4, wide: 2.8, type: 'apartment', tone: 0 } },
  shops: { id: 'building', label: '건물: 상점가', opts: { floors: 4, wide: 3.4, type: 'shops', tone: 1 } },
  tower: { id: 'building', label: '건물: 빌딩', opts: { floors: 5, wide: 3, type: 'tower', tone: 2 } },
  hall: { id: 'building', label: '건물: 시청', opts: { floors: 4, wide: 3, type: 'hall', tone: 3 } }, flower: { label: '꽃' }, pond: { label: '물(연못)' },
  lake: { label: '물이 모이면(호수)', opts: { points: [[-1.3, -.5], [0, -.7], [1.3, -.4], [-.6, .7], [.8, .8], [2.2, .5]] } },
  stream: { label: '물길', opts: { length: 3.4, width: 1.25 }, start: 1.7 }, road: { label: '길', opts: { length: 3.4, width: 1 }, start: 1.7 },
  crossroads: { id: 'roadnet', label: '길이 만나면(교차로)', opts: { segs: [[-2.4, 0, 0, 0], [0, 0, 2.2, .3], [0, 0, -.2, -2.2], [0, 0, .5, 2.2]], width: 1 } },
  confluence: { id: 'streamnet', label: '물길이 만나면', opts: { segs: [[-2.6, -.6, 0, 0], [0, 0, 2.4, -.4], [0, 0, .3, 2.4]], width: 1.25 } },
  stones: { label: '길(징검돌)' }, bridge: { label: '다리' }, lamp: { label: '가로등' }, signpost: { label: '표지판' },
  well: { label: '우물·분수' }, fence: { label: '울타리', opts: { length: 2.4 } }, mountain: { label: '산' }, rock: { label: '바위·돌' }, grass: { label: '풀' },
  field: { label: '밭' }, person: { label: '사람' }, bench: { label: '의자' }, car: { label: '차' }, boat: { label: '배' }, cloud: { label: '구름' }, bird: { label: '새' },
};
let kind = SAMPLES[params.get('kind')] ? params.get('kind') : 'house';
const sample = (id, yaw = 0) => ({ id: SAMPLES[id].id ?? id, variant: 0, size: 1, yaw, opts: SAMPLES[id].opts ?? null, start: SAMPLES[id].start });
function fit(sp, g, x, y, w, h) {
  const k = Math.min(w / sp.canvas.width, h / sp.canvas.height, 1);
  g.drawImage(sp.canvas, x + (w - sp.canvas.width * k) / 2, y + (h - sp.canvas.height * k) / 2, sp.canvas.width * k, sp.canvas.height * k);
}

// ---------------------------------------------------------------- close-up
let spin = 0, dragging = null, closeFrame = null;
function drawClose() {
  closeFrame = null;
  const canvas = $('closeup'), width = canvas.clientWidth, height = canvas.clientHeight;
  canvas.width = width * dpr; canvas.height = height * dpr;
  const g = canvas.getContext('2d'); g.clearRect(0, 0, canvas.width, canvas.height);
  const sp = renderer.render(sample(kind, style.mode === '3d' ? spin : 0), UNIT * 6 * dpr, 6 * dpr);
  if (sp && !sp.wait) fit(sp, g, 0, 0, canvas.width, canvas.height);
}
const requestClose = () => { if (!closeFrame) closeFrame = requestAnimationFrame(drawClose); };
const closeCanvas = $('closeup');
closeCanvas.addEventListener('pointerdown', e => { if (style.mode !== '3d') return; dragging = { x: e.clientX, spin }; closeCanvas.setPointerCapture(e.pointerId); });
closeCanvas.addEventListener('pointermove', e => { if (!dragging) return; spin = dragging.spin + (e.clientX - dragging.x) * .012; requestClose(); });
for (const type of ['pointerup', 'pointercancel']) closeCanvas.addEventListener(type, () => { dragging = null; });

// ---------------------------------------------------------------- sheet
let sheetDone = false;
function drawSheet() {
  const canvas = $('sheet'), width = canvas.clientWidth, cols = width < 520 ? 3 : 4, ids = Object.keys(SAMPLES);
  const tile = width / cols, rows = Math.ceil(ids.length / cols), label = 22, scale = 3 * dpr / 1.6;
  canvas.width = width * dpr; canvas.height = rows * (tile + label) * dpr; canvas.style.height = rows * (tile + label) + 'px';
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, rows * (tile + label));
  let waiting = false;
  ids.forEach((id, i) => {
    const x = (i % cols) * tile, y = Math.floor(i / cols) * (tile + label);
    const sp = renderer.render(sample(id), UNIT * scale, scale);
    if (sp?.wait) waiting = true;
    else if (sp) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); fit(sp, g, (x + tile * .06) * dpr, (y + tile * .06) * dpr, tile * .88 * dpr, tile * .88 * dpr); g.restore(); }
    g.fillStyle = '#555'; g.font = '12px Arial, sans-serif'; g.textAlign = 'center';
    g.fillText(SAMPLES[id].label, x + tile / 2, y + tile + 12);
  });
  sheetDone = !waiting;
}

// ---------------------------------------------------------------- map preview (the real pipeline)
const world = { width: 200, height: 100 };
const WORDS = [
  ['나무가', 1, 2], ['나무', 8, 3], ['나무', 5, 4], ['나무', 11, 4], ['나무', 9, 5],
  ['우리', 16, 3], ['집에', 21, 3], ['꽃이', 28, 2], ['피었다', 33, 2], ['꽃', 36, 5],
  ['물', 2, 9], ['물', 6, 9], ['물', 3, 10], ['물', 7, 10], ['물', 10, 10], ['맑은', 1, 7],
  ['물', 15, 9], ['물', 19, 9], ['물', 26, 10], ['물', 30, 10], ['물', 34, 10],
  ['길', 22, 6], ['길', 22, 7], ['길', 22, 8], ['길', 22, 9], ['길', 22, 10], ['길', 22, 11], ['길', 22, 12], ['길', 22, 13],
  ['길', 14, 12], ['길', 18, 12], ['길', 26, 12], ['길', 30, 12],
  ['집', 3, 15], ['집', 8, 15], ['집', 5, 16], ['집', 11, 16], ['마을', 1, 18],
  ['돌다리', 30, 15], ['길', 37, 15], ['물', 33, 18],
  // A bigger village: many houses make a city block.
  ['큰', 1, 21], ['마을', 4, 21], ...[0, 1, 2].flatMap(r => [10, 16, 22, 28, 34].map(c => ['집', c + (r % 2) * 3, 21 + r])),
  // Every other word the map knows.
  ['산', 3, 28], ['구름', 14, 26], ['새', 24, 26], ['바위', 33, 27], ['풀', 40, 27], ['밭', 14, 30], ['사람', 24, 29], ['의자', 31, 30],
  ['배', 37, 11], ['차', 26, 8], ['우물', 3, 33], ['울타리', 11, 33], ['숲', 22, 33], ['빌딩', 32, 34], ['꽃밭', 3, 37], ['호수', 20, 38],
];
const cells = new Map();
for (const [text, x, y] of WORDS) for (const cell of writePlan(text, x, y, world).cells) cells.set(cellKey(cell.x, cell.y), cell);
const items = buildScene(cells, world);
let layer = null, mapSize = null;
function paintThings() {
  if (!layer || !mapSize) return;
  const { width, height, zoom } = mapSize;
  layer.draw({ world, camera: { x: 0, y: 0 }, zoom, width, height, pixelWidth: Math.round(width * dpr), pixelHeight: Math.round(height * dpr), dpr, cursor: null });
}
function drawMap() {
  const text = $('map-text'), canvas = $('map'), width = text.clientWidth, zoom = $('zoom2').checked ? 2 : 1, rows = 40;
  const height = rows * 26 * zoom;
  text.width = width * dpr; text.height = height * dpr; text.style.height = height + 'px';
  const g = text.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
  g.fillStyle = '#cdcdcd';
  for (let y = 13 * zoom; y < height; y += 26 * zoom) for (let x = 13 * zoom; x < width; x += 26 * zoom) g.fillRect(x - .65 * zoom, y - .65 * zoom, 1.3 * zoom, 1.3 * zoom);
  g.fillStyle = TEXT_INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${18 * zoom}px "Textworld Sarasa", monospace`;
  for (const cell of cells.values()) if (cell.text && cell.width !== 0) g.fillText(cell.text, (cell.x + (cell.width || 1) / 2) * 9 * zoom, (cell.y + .5) * 26 * zoom + zoom);
  mapSize = { width, height, zoom };
  layer ??= createThingLayer(canvas, { renderer, onPending: () => requestAnimationFrame(paintThings) });
  layer.setRenderer(renderer); layer.setItems(items);
  paintThings();
}

// ---------------------------------------------------------------- controls
function chips(host, entries, current, choose) {
  host.replaceChildren(...entries.map(([id, label]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', String(id === current));
    b.addEventListener('click', () => { for (const o of host.children) o.setAttribute('aria-pressed', String(o === b)); choose(id); });
    return b;
  }));
}
const NOTES = {
  '3d': '절차 3D 모델을 아이소메트릭 카메라로 렌더링하고, 실루엣·겹침·꺾임·부품 경계에서 선을 뽑습니다. 모델이 풍성해 선이 많고 손으로 그린 듯 불규칙합니다. three.js를 불러옵니다.',
  '2d': '같은 아이소메트릭 투영에 직접 그린 일러스트입니다. 단순한 면과 둥근 모서리, 동그란 나무와 덤불로 깔끔한 펜 그림처럼 보입니다. WebGL 없이 그려서 가볍습니다.',
};
function controls() {
  const host = $('controls'); host.replaceChildren();
  const follow = document.createElement('div'); follow.className = 'follow';
  follow.innerHTML = `<label class="color"><span>선 색</span><input type="color" value="${style.color || TEXT_INK}"></label><label><input type="checkbox" ${style.color ? '' : 'checked'}> 글씨 색 따르기</label>`;
  const [color, same] = follow.querySelectorAll('input');
  color.disabled = !style.color;
  color.addEventListener('input', () => { style.color = color.value; schedule(); });
  same.addEventListener('change', () => { style.color = same.checked ? '' : color.value; color.disabled = same.checked; schedule(); });
  host.append(follow);
  for (const [key, label, min, max, step, modes] of STYLE_PARAMS) {
    if (!modes.includes(style.mode)) continue;
    const row = document.createElement('label');
    row.innerHTML = `<span>${label}</span><output>${style[key]}</output><input type="range" min="${min}" max="${max}" step="${step}" value="${style[key]}">`;
    row.querySelector('input').addEventListener('input', e => { style[key] = +e.target.value; row.querySelector('output').textContent = style[key]; schedule(); });
    host.append(row);
  }
}
let pending = null;
const renderAll = () => { makeRenderer(); requestClose(); drawSheet(); drawMap(); showValues(); };
const schedule = () => { clearTimeout(pending); pending = setTimeout(renderAll, 140); };
function showValues() { $('values').textContent = JSON.stringify(style); }
function chooseMode(mode) {
  style.mode = mode; $('mode-note').textContent = NOTES[mode]; $('close-hint').textContent = mode === '3d' ? '끌어서 돌리기' : '';
  history.replaceState(null, '', `?mode=${mode}&kind=${kind}`);
  controls(); renderAll();
}
chips($('modes'), MODES, style.mode, chooseMode);
chips($('kinds'), Object.entries(SAMPLES).map(([id, s]) => [id, s.label]), kind, id => { kind = id; spin = 0; history.replaceState(null, '', `?mode=${style.mode}&kind=${kind}`); requestClose(); });
$('apply').addEventListener('click', () => { $('apply-note').textContent = saveStyle(style) ? '저장했어요. 이 기기에서 지도를 새로 열면 이 스타일로 보입니다.' : '이 브라우저에는 저장할 수 없어요.'; });
$('reset').addEventListener('click', () => { clearStyle(); style = { ...STYLE_DEFAULTS, mode: style.mode }; $('apply-note').textContent = '기본값으로 돌렸어요(이 기기의 미리 적용도 지웠습니다).'; controls(); renderAll(); });
$('copy').addEventListener('click', async () => {
  $('values').hidden = false;
  try { await navigator.clipboard.writeText($('values').textContent); $('copy').textContent = '복사했어요'; } catch { $('copy').textContent = '아래 값을 복사하세요'; }
  setTimeout(() => { $('copy').textContent = '값 복사'; }, 1600);
});
$('zoom2').addEventListener('change', drawMap);
$('mode-note').textContent = NOTES[style.mode]; $('close-hint').textContent = style.mode === '3d' ? '끌어서 돌리기' : '';
controls(); makeRenderer();
let resizeTimer = null;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderAll, 150); });
document.fonts?.load('18px "Textworld Sarasa"', '나무집꽃물길').finally(renderAll);
window.thingsLab = { ready: () => sheetDone && !!layer && !layer.pending, style: () => ({ ...style }), setMode: chooseMode };
