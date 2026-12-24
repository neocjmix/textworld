import { createVisitors } from './visitors.js';
import { createBrowserMeasurements } from './measurements.js';
import { wrap, cellKey, graphemes, graphemeWidth, gpsToCell } from '/shared/world.js';
import { addressOf, readAddress, readPlace } from '/shared/geography.js';
import { readInkHint, shareAddress } from '/shared/ink-address.js';
import { sharedMargin, sharedExtent, sharedShift } from './shared-line.js';
import { CursorInput } from '/shared/cursor-input.js';
import { freshnessStyle, STAGE_OPACITY } from '/shared/freshness.js';
import { VIEW_LIMITS } from '/shared/participant-rules.js';
import { createPanMotion } from './inertia.js';
import { createNativeInput } from './native-input.js';
import { projectLocalCells } from './local-world.js';
import { createNativeSurface } from './native-surface.js';
import { createCameraMotion } from './camera-motion.js';
import { namePlacement } from './name-placement.js';
import { cursorFill, createPeerCursorLayer } from './cursor-colors.js';
import { jumpPose, JUMP_DURATION } from './jump-motion.js';
import { createActionButton } from './action-button.js';
import { createHeartBursts } from './heart-burst.js';
import { HEART_COOLDOWN_MS } from '../shared/heart.js';
import { createKeyboardViewport } from './keyboard-viewport.js';
import { WIRE_VERSION } from '/shared/wire.js';
import { createFetchHalo } from './fetch-halo.js';
import { createPaintDamage, visibleInstances } from './paint-damage.js';
import { ipadProtocol } from '/shared/mobile-access.js';
import { PROFILE_COLORS, profileColor } from '/shared/profile-colors.js';
import { RegionStore, decodeBinary } from '/shared/regions.js';
import { answerShift, readingRoom, TRACE_BLEED } from './trace-marks.js';
import { createWayfinding, meetingDecay } from './wayfinding.js';
import { createOverview, progressForZoom } from './overview.js';
import { haptic } from './haptic.js';
import { openPaper } from './opening.js';
import { buildScene } from './things-scene.js';
import { loadStyle as loadThingStyle } from './things-style.js';
import { createClientUpdate, UPDATE_CHECK_MS } from './client-update.js';
// Binary region frames; a server without them falls back to per-observer views.

const $ = id => document.getElementById(id);
const app = $('app');
const canvas = $('field');
const ctx = canvas.getContext('2d');
const peerCursors = createPeerCursorLayer($('peer-cursors'));
// The thing layer and its renderer load after the map is up. The style is the
// default, or a preview the things lab saved on this device; only the 3D
// renderer brings three.js.
let things = { pending: false, setItems() {}, clear() {}, draw() {} };
const thingStyle = loadThingStyle();
// Rendered sprites are kept between visits, per deploy and style (things-store.js).
const thingAssets = document.querySelector('meta[name="textworld-assets"]')?.content;
// The renderer (three.js, ~200 KB) is fetched only once a word in view makes a
// thing, so a first visit to plain text spends its bandwidth on the font.
let thingRenderer = null;
function loadThingRenderer() {
  if (thingRenderer) return;
  thingRenderer = 'loading';
  (thingStyle.mode === '2d' ? import('./things-render-2d.js') : import('./things-render-3d.js')).then(({ createRenderer }) => {
    thingRenderer = createRenderer(thingStyle, ink);
    things.setRenderer?.(thingRenderer); schedule();
  }).catch(error => { thingRenderer = null; console.warn('things unavailable', error); });
}
Promise.all([import('./things-layer.js'),
  import('./things-store.js').then(({ openSpriteStore }) => openSpriteStore(thingAssets && thingAssets + ':' + JSON.stringify(thingStyle))).catch(() => null)])
  .then(([{ createThingLayer }, store]) => {
  things = createThingLayer($('things'), { patch: $('things-near'), renderer: typeof thingRenderer === 'object' ? thingRenderer : null, onPending: () => schedule(), store });
  things.showGuide = latticeGuide;
  thingItems = null; thingsDirty = true; schedule();
}).catch(error => console.warn('things unavailable', error));
let thingsDirty = true, thingsBuilt = -Infinity, thingsTimer = null, thingCount = 0, thingItems = null;
const input = $('input');
const nativeSurface = createNativeSurface(input);
const baseCell = { width: 9, height: 26 };
let ownInk;
try { ownInk = profileColor(JSON.parse(localStorage.getItem('textworld-profile'))?.palette)?.ink; } catch {}
const opening=openPaper($('intro'),$('cursor'),ownInk);
const theme = getComputedStyle(app);
const ink = theme.getPropertyValue('--ink').trim(), paper = theme.getPropertyValue('--paper').trim();
const dots = theme.getPropertyValue('--dots').trim();
const fetchHalo = createFetchHalo();
// Keep fallback selection stable when a late Han part becomes available.
// The native input and the canvas must use the same secondary family.
const mapFont = '"Textworld Sarasa", monospace';
const glyphWidths = new Map();
const glyphBounds = new Map(), labelWidths = new Map(), paintDamage = createPaintDamage();
let fontRevision = 0, lastPaint = null, paintedFrames = 0, fullPaints = 0;
let fontReady = false;
let world = null, selfId = null, cells = new Map(), peers = new Map();
let localCells = new Map(), freshnessMarks = new Map(), freshnessBands = {}, colorBands = {};
let observedView = null, viewRevision = 0, sentView = '', viewTimer, recoveryTimer;
let awaitingViewSnapshot = false;
// Shared region frames, composed locally. Null while the server sends per-observer views.
let regions = null;
let cursor = { x: 0, y: 0 }, camera = { x: 0, y: 0 };
let replyOrigin, readingLink;
let cameraAnchor = null, cameraEpoch = null;
let dotOrigin = { x: 0, y: 0 };
let viewportOrigin = { x: 0, y: 0 };
const viewportPan = { x: 0, y: 0 };
const keyboardViewport = createKeyboardViewport();
let keyboardVisible = false, keyboardInputReady = false, viewportDpr = 0, viewportFrame = null, sampleUntil = 0;
let keyboardPlacement = 'reading';
let viewportAnchorY = 0, controlsHeight = 0, viewportMotion = false;
// Keep two rows below an ordinary line. Only an intentional tap on
// the hollow dot gives the following hands more room. Incoming cursors
// must never move someone else's reading or composition surface.
let sharingRoom = false;
function cursorAnchorY() {
  if(!keyboardVisible || !sharingRoom) return viewportAnchorY;
  return Math.min(viewportAnchorY, Math.max(size.height/2,size.height-5*dimensions().height));
}
function cursorVerticalFraction() { return cursorAnchorY() / size.height; }
const cursorInput = new CursorInput(cursor);
const writing = cursorInput.writing, nativeProjection = cursorInput.native;
let nativeContext = 0;
let zoom = 1, size = { width: 1, height: 1 }, connected = false, socket;
let firstSnapshot = true, frame, reconnectTimer, noticeTimer, reconnectAttempts = 0;
// A resume token returns this participant after a broken link; `restart`
// records what a gracefully stopping server handled before a deploy.
let resumeToken = null, restart = null;
// A build reload used to carry raw x/y from the previous world's grid.
// Separate that handoff from a link the reader explicitly opened.
function removeDestination(url, params) {
  for (const name of ['x', 'y', 'at', 'ink']) params.delete(name);
  url.hash = params.toString();
}
// An iOS Home Screen icon can keep its original fragment across process
// launches. navigator.standalone is true even with display-mode: browser.
// Consume only the launch URL. Later hash changes remain real navigation.
let updatePlace, iconAddress;
const buildReload = new URLSearchParams(location.search).has('b');
if (buildReload || (navigator.standalone === true && location.hash)) {
  const url = new URL(location.href);
  url.searchParams.delete('b');
  const params = new URLSearchParams(url.hash.slice(1));
  if (params.has('x') && params.has('y')) {
    if (buildReload) updatePlace = params.get('at');
    else iconAddress = new URLSearchParams(params);
    removeDestination(url, params);
  }
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}
let lastActivity = performance.now();
for (const type of ['pointerdown', 'keydown', 'beforeinput', 'wheel', 'touchstart']) {
  addEventListener(type, () => { lastActivity = performance.now(); }, { capture: true, passive: true });
}
const clientUpdate = createClientUpdate({
  build: document.querySelector('meta[name="textworld-assets"]')?.content || null, wire: WIRE_VERSION,
  storage: (() => { try { return sessionStorage; } catch { return null; } })(),
  // Never interrupt composition, unconfirmed input, a gesture or the profile form.
  isSafe: () => !composing && !pending.size && !actions.size && !drag && !pinch && !profilePending.size && !sharing
    && !profilePanel.contains(document.activeElement),
  isIdle: () => performance.now() - lastActivity > 60_000,
  hidden: () => document.hidden,
  reload: target => {
    const url = new URL(location.href);
    if (target || world) url.searchParams.set('b', target || '');
    // Leave a chart address as a fallback for browsers without storage.
    if (world && navigationRevision) {
      savePlace();
      url.hash = addressOf(cursor, world);
    }
    location.replace(url.href);
  },
  onState: renderNotice,
});
const checkForUpdate = () => fetch('/version', { cache: 'no-store' })
  .then(response => response.ok ? response.json() : null).then(info => info && clientUpdate.observe(info)).catch(() => {});
let id = 0, pending = new Map(), actions = new Map(), navigationRevision = 0, gpsRequest = 0;
let moveTimer, queuedMove;
let composing = false, preedit = '', nativeInput, applyingNativeEdit = false;
let preeditRange = null;
let panRemainder = { x: 0, y: 0 };
const pointers = new Map();
let profilePreference = null, profileSequence = 0;
const profilePending = new Map();
try {
  const saved = JSON.parse(localStorage.getItem('textworld-profile') || 'null');
  if (saved && typeof saved.name === 'string' && saved.name.trim() && saved.name.length <= 24 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(saved.name) &&
      (saved.palette == null || profileColor(saved.palette))) profilePreference = saved;
} catch { /* Storage may be unavailable. */ }
let drag = null, pinch = null;
// The torus overview is a look-around: it never moves the cursor.
// Where the map draws the cursor, relative to the viewport the overview covers.
function cursorScreen() {
  const r = $('cursor').getBoundingClientRect(), h = $('viewport').getBoundingClientRect();
  return r.width ? { x: r.left + r.width / 2 - h.left, y: r.top + r.height / 2 - h.top } : null;
}
// The wordmark eases into the torus view's corner and leaves at once on the way back.
const overviewMark = $('overview-mark'), overviewWordmark = overviewMark.querySelector('.wordmark');
function showOverviewMark(shown) {
  const own = peers.get(selfId)?.color;
  if (own) overviewWordmark.style.setProperty('--me', own);
  overviewMark.classList.toggle('shown', shown);
}
const wayfinding = createWayfinding($('wayfinding'), schedule);
let settlingLine, settleTimer;
function leaveLine() {
  if (settlingLine && connected && !composing && !pending.size && !actions.size && !drag && !pinch)
    wayfinding.rested(settlingLine,cursor,world,cells);
}
addEventListener('pagehide',leaveLine);
document.addEventListener('visibilitychange',()=>{if (document.hidden) leaveLine();});
const overview = createOverview({ host: $('viewport'), onTransition: side => { haptic(); showOverviewMark(side); },
  state: () => ({ world, cursor, selfColor: peers.get(selfId)?.color, cursorScreen: cursorScreen() }),
  onActive(active) {
    $('overview-toggle').setAttribute('aria-pressed', String(active));
    $('wayfinding').hidden = active;
    if (active) { stopPan(); cancelComposition(); }
    queueMicrotask(()=>visitors.report(true));
  } });
let lastJump = -Infinity;
let dragCameraOffset = null;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = () => motionPreference.matches;
const cameraMotion = createCameraMotion({ reducedMotion, onUpdate(position) {
  camera = position;
  updateCursorSurface();
  // Camera, native surface and shared text must move in the same frame.
  if (frame) { cancelAnimationFrame(frame); frame = null; }
  draw(true);
} });
const motion = createPanMotion({ pan, reducedMotion, onRest: () => center(),
  releaseDecay:(vx,vy,normal)=>drag?.bearing && world && connected
    ? meetingDecay(drag.bearing,vx,vy,normal,{world,camera,cell:dimensions(),size,peers,selfId,agents:wayfinding.agents(regions)})
    : normal,
});
let cursorPositionReady = false;
const cursorMotion = createCameraMotion({ reducedMotion, onUpdate(position) {
  $('cursor').style.left = `${position.x}px`;
  $('cursor').style.top = `${position.y}px`;
} });

const dimensions = () => ({ width: baseCell.width * zoom, height: baseCell.height * zoom });
// The nearest torus instance of a world cell, in viewport pixels (cell centre).
function cellScreen(x, y) {
  if (!world) return null;
  const d = dimensions(), v = visible(), wrap = (value, span) => ((value % span) + span * 1.5) % span - span / 2;
  const dx = wrap(x + .5 - camera.x - v.cols / 2, world.width) + v.cols / 2;
  const dy = wrap(y + .5 - camera.y - v.rows / 2, world.height) + v.rows / 2;
  return { x: dx * d.width, y: dy * d.height };
}
const hearts = createHeartBursts($('heart-layer'), { project: cellScreen, cell: () => dimensions(), reducedMotion: () => reducedMotion(),
  // The same dot grid draw() paints, so the ripple runs through the visible dots.
  grid: () => { const d = dimensions(); return { spacing: 26 * zoom, size: Math.max(1, 1.3 * zoom), originX: (camera.x - dotOrigin.x) * d.width, originY: (camera.y - dotOrigin.y) * d.height }; } });
const visible = () => {
  const d = dimensions();
  return { cols: size.width / d.width, rows: size.height / d.height };
};
const usesFinePointer = () => matchMedia('(pointer: fine)').matches;
// A timed message can temporarily replace an ongoing status. A required
// update keeps its action visible even when the socket closes.
let temporaryNotice = '', ongoingNotice = '';
function renderNotice() {
  const state = clientUpdate.state;
  const update = state === 'required' || state === 'stuck';
  const message = update
    ? state === 'stuck' ? '앱을 닫고 다시 열어 주세요.' : '새 버전이 필요합니다.'
    : temporaryNotice || ongoingNotice;
  const button = $('update-button');
  button.hidden = !update;
  button.textContent = update ? state === 'stuck' ? '다시 시도' : '업데이트' : '';
  $('notice-text').textContent = message;
  $('notice').hidden = !message;
}
function clearNotice() {
  clearTimeout(noticeTimer);
  temporaryNotice = '';
  renderNotice();
}
function notice(message) {
  inputTrace?.note('notice', { text: message });
  clearTimeout(noticeTimer);
  temporaryNotice = message;
  renderNotice();
  noticeTimer = setTimeout(clearNotice, 5500);
}
let inputTrace = null;
function send(message) {
  if (!connected || socket.readyState !== WebSocket.OPEN) return false;
  inputTrace?.sent(message);
  socket.send(JSON.stringify(message));
  return true;
}
// Dropping on the map must not navigate the tab or install browser-provided markup.
for (const event of ['dragover','drop']) document.addEventListener(event, e => e.preventDefault());
const browserMeasurements = createBrowserMeasurements(send);
document.addEventListener('visibilitychange', browserMeasurements.visibilityChanged);
setInterval(()=>{if(connected)browserMeasurements.flush();},60000);
function schedule() {
  if (frame || cameraMotion.active) return;
  frame = requestAnimationFrame(() => { frame = null; draw(); });
}
// Local ink is full. Public ink fades with activity and near its deadline.
// Legacy and automatic ink keep their separate short clock.
function inkOpacity(cell) {
  if (typeof cell.version === 'string') return 1;
  if (Number.isInteger(cell.stage)) {
    const floor = regions?.versions.get(cell.version)?.clockStage ?? 0;
    return STAGE_OPACITY[Math.max(cell.stage, floor)] ?? STAGE_OPACITY.at(-1);
  }
  return freshnessStyle(freshnessBands[cell.version]).opacity;
}
// The colour a glyph is drawn in: your own unconfirmed ink, or its author's.
// Keyword things draw their lines in the colour of the word that made them.
function inkColor(cell) {
  return typeof cell.version === 'string' ? (peers.get(selfId)?.color || ink) : (colorBands[cell.version] || ink);
}
const visitors=createVisitors({
  send,
  repaint:schedule,
  offerHeart: target => actionButton.offerHeart(target),
  invalidate() {thingsDirty=true;schedule();},
  read() {
    const writing=composing || pending.size>0 || $('viewport').hasAttribute('data-writing');
    return {world,cell:dimensions(),camera,size,project:cellScreen,cells:localCells,inkColor,inkOpacity,zoom,mapFont,canvas,
      reduced:reducedMotion(),writing,idle:performance.now()-lastActivity,
      ready:connected && !awaitingViewSnapshot && !overview.active && $('intro').hidden && $('profile-panel').hidden && !sharing,
      writingHere:targets=>writing && targets.some(c=>c.y===cursor.y && Math.abs(shortest(c.x-cursor.x,world.width))<=14)};
  }
});
function refreshLocalCells() {
  localCells = world && pending.size ? projectLocalCells(cells, pending.values(), world) : cells;
  thingsDirty = true;
  schedule();
}
function frameSharedLine() {
  if (!readingLink?.revision || readingLink.extent || viewRevision<readingLink.revision) return;
  const extent=sharedExtent(cursor,world,cells,readingLink);
  if (!extent) {
    readingLink=undefined;
    reportView();
    return;
  }
  readingLink.extent=extent;
  if (!drag && !composing && !keyboardVisible && !motion.active) center({immediate:true});
}
function requestedView() {
  const v = visible();
  // Subscribe beyond the glass in CSS pixels, even when zoomed out. The
  // server centres the rectangle on the hand, normally at 43% of the height.
  const margin=readingLink ? sharedMargin(v.cols) : replyOrigin ? readingRoom(v.cols) : 0;
  const cell = dimensions();
  const padX = Math.max(4, Math.ceil(TRACE_BLEED / cell.width));
  const padY = Math.max(2, Math.ceil(TRACE_BLEED / cell.height));
  let cols = Math.min(VIEW_LIMITS.maxCols, Math.ceil(v.cols + 2*margin) + 2*padX);
  let rows = Math.min(VIEW_LIMITS.maxRows, Math.ceil(v.rows * (keyboardVisible ? 2 : 1.14)) + 2*padY);
  if (cols * rows > VIEW_LIMITS.maxArea) {
    const scale = Math.sqrt(VIEW_LIMITS.maxArea / (cols * rows));
    cols = Math.max(1, Math.floor(cols * scale));
    rows = Math.max(1, Math.floor(rows * scale));
  }
  return { cols, rows };
}
function reportView({ immediate = false, force = false } = {}) {
  clearTimeout(viewTimer);
  const report = () => {
    viewTimer = null;
    const view = requestedView(), encoded = JSON.stringify(view);
    if ((force || encoded !== sentView) && send({ type: 'view', ...view })) sentView = encoded;
  };
  if (immediate) report(); else viewTimer = setTimeout(report, 100);
}
function flushMove() {
  clearTimeout(moveTimer); moveTimer = null;
  const next = queuedMove; queuedMove = null;
  if (next) send(next);
}
// Let the words settle before the scenery catches the eye. No delay is
// added to the local text, the network operation or another person's cursor.
let inkPause;
function foregroundInk() {
  const viewport = $('viewport');
  if (!viewport.hasAttribute('data-writing')) viewport.setAttribute('data-writing', '');
  clearTimeout(inkPause);
  inkPause = setTimeout(() => { viewport.removeAttribute('data-writing'); schedule(); }, 1500);
}
function perform(action, { defer = false } = {}) {
  if (!connected || !world || socket.readyState !== WebSocket.OPEN) return false;
  if (!defer) flushMove();
  cursorInput.cursor = { ...cursor };
  // After a restart the server's native context is gone; only a plain append
  // can be replayed there, as typing at the confirmed cursor.
  const replay = action.kind !== 'native' ? null
    : action.context === cursorInput.context && action.edit && action.edit.start === action.edit.end
      && action.edit.start === cursorInput.native.text.length && action.edit.text ? { kind: 'type', text: action.edit.text } : false;
  let plan;
  try { plan = cursorInput.plan(action, world, localCells); } catch { return false; }
  if (visitors.revealBeforeEdit(plan.operation)) {
    // Native rollback emits its generic range notice synchronously.
    queueMicrotask(()=>notice('가려진 글이 있어 입력을 멈췄어요.'));
    return false;
  }
  let message;
  if (defer && queuedMove && action.kind === 'move' && queuedMove.action.kind === 'move'
    && action.newOrigin === queuedMove.action.newOrigin) {
    message = queuedMove;
    message.action = { ...action, dx: message.action.dx + action.dx, dy: message.action.dy + action.dy };
  } else {
    flushMove();
    message = { type: 'input', id: `${selfId}:${++id}`, sequence: id, epoch: world.epoch, action };
    actions.set(message.sequence, message);
    if (defer) queuedMove = message;
    else send(message);
  }
  const before = replyOrigin, previousLink=readingLink;
  readingLink=action.ink ? {hint:action.ink,sequence:message.sequence,...readInkHint(action.ink,world.epoch+1)} : undefined;
  if (action.kind==='move' || action.kind==='goto' || action.kind==='home') replyOrigin=undefined;
  else if (!replyOrigin && plan.operation?.type==='write') {
    replyOrigin=wayfinding.openingAt({world,cursor,cells:localCells});
    // Only the local edit can start holding this margin. Don't pan when a
    // new person enters or an existing one happens to leave a subscription.
    if (!replyOrigin && (sharingRoom || keyboardVisible))
      replyOrigin={x:writing.lineStartX,y:cursor.y,keyboard:true};
  }
  cursorInput.restore(plan.next.snapshot()); cursor = { ...cursorInput.cursor };
  if (replyOrigin && replyOrigin.y!==cursor.y) replyOrigin=undefined;
  if (before !== replyOrigin || previousLink!==readingLink) reportView({immediate:true});
  Object.defineProperty(message, 'prediction', { value: { ...cursor }, configurable: true });
  if (replay !== null) Object.defineProperty(message, 'replay', { value: replay, configurable: true });
  if (plan.operation) {
    foregroundInk();
    pending.set(message.id, { ...plan.operation, id: message.id });
    browserMeasurements.begin(message.id);
  }
  if (defer && !moveTimer) moveTimer = setTimeout(flushMove, 40);
  refreshLocalCells();
  return true;
}

function reconcileInput(inputState) {
  cursorInput.restore(inputState.state);
  for (const [sequence, action] of actions) if (sequence <= inputState.sequence) {
    actions.delete(sequence); pending.delete(action.id);
  }
  pending.clear();
  let predicted = cells;
  for (const message of actions.values()) {
    const plan = cursorInput.plan(message.action, world, predicted);
    cursorInput.restore(plan.next.snapshot());
    Object.defineProperty(message, 'prediction', { value: { ...cursorInput.cursor }, configurable: true });
    if (plan.operation) {
      const op = { ...plan.operation, id: message.id };
      pending.set(message.id, op); predicted = projectLocalCells(predicted, [op], world);
    }
  }
  cursor = { ...cursorInput.cursor };
}
const shortest = (distance, extent) => wrap(distance + extent / 2, extent) - extent / 2;
function center({ immediate = false, residual = false, direct = false, timeConstant = 80, viewportChange = false } = {}) {
  if (!world) return;
  const v = visible(), d = dimensions();
  viewportMotion = viewportChange || (viewportMotion && cameraMotion.active);
  if (!cameraAnchor || cameraEpoch !== world.epoch) {
    cameraAnchor = { ...cursor }; cameraEpoch = world.epoch; immediate = true; cursorPositionReady = false;
  } else {
    cameraAnchor.x += shortest(cursor.x - wrap(cameraAnchor.x, world.width), world.width);
    cameraAnchor.y += shortest(cursor.y - wrap(cameraAnchor.y, world.height), world.height);
  }
  const target = { x: cameraAnchor.x + .5 - v.cols / 2 + (residual ? panRemainder.x : 0),
    y: cameraAnchor.y + .5 - v.rows * cursorVerticalFraction() + (residual ? panRemainder.y : 0) };
  if (!direct || !dragCameraOffset) target.x -= readingLink && !keyboardVisible
    ? sharedShift(readingLink.extent,v.cols)
    : answerShift(replyOrigin,cursor,world.width,v.cols,keyboardVisible ? wayfinding.writingInset()/d.width : undefined);
  if (direct && dragCameraOffset) { target.x += dragCameraOffset.x; target.y += dragCameraOffset.y; }
  // Large teleports must not leave the actual writing position off-screen.
  const px = (cameraAnchor.x + .5 - camera.x) * d.width;
  const py = (cameraAnchor.y + .5 - camera.y) * d.height;
  if (!viewportMotion && (px < d.width || px > size.width - d.width || py < d.height || py > size.height - d.height)) immediate = true;
  cameraMotion.setTarget(target, { immediate, scale: { x: d.width, y: d.height }, timeConstant, continuous: viewportMotion });
  if (cameraMotion.active && frame) { cancelAnimationFrame(frame); frame = null; }
  updateCursorSurface();

}
function updateCursorSurface() {
  if (!cameraAnchor) return;
  const d = dimensions();
  const x = (cameraAnchor.x + .5 - camera.x) * d.width;
  const y = (cameraAnchor.y + .5 - camera.y) * d.height;
  if (keyboardInputReady && input.hasAttribute('data-touch-focus') && y >= d.height && y <= size.height - d.height) {
    delete input.dataset.touchFocus;
  }
  app.style.setProperty('--cursor-x', `${x}px`);
  app.style.setProperty('--cursor-y', `${y}px`);
  const position = cursorMotion.position;
  const far = Math.hypot(x - position.x, y - position.y) > Math.max(size.width, size.height) / 2;
  cursorMotion.setTarget({ x, y }, { immediate: !cursorPositionReady || far || composing || viewportMotion, timeConstant: 28 });
  cursorPositionReady = true;
  updateNativeSurface();
}
function updateNativeSurface() {
  if (!world || !preedit || !preeditRange) { nativeSurface.hide(); return; }
  const d = dimensions();
  let anchor;
  try { anchor = nativeProjection.rangePoint(preeditRange.start, preeditRange.end); }
  catch { nativeSurface.hide(); return; }
  nativeSurface.show({ start: preeditRange.start, end: preeditRange.start + preedit.length,
    x: (cameraAnchor.x + shortest(anchor.x - cursor.x, world.width) - camera.x) * d.width,
    y: (cameraAnchor.y + shortest(anchor.y - cursor.y, world.height) - camera.y) * d.height,
    cellHeight: d.height, fontSize: 18 * zoom });
}
function cancelMove() {
  clearTimeout(moveTimer);
  moveTimer = null;
  if (queuedMove && queuedMove.sequence === id) { actions.delete(id); id--; }
  queuedMove = null;
}
function stopPan() {
  const displaced = motion.active || panRemainder.x || panRemainder.y;
  motion.cancel(); panRemainder = { x: 0, y: 0 };
  if (displaced) center();
}
function grabCamera() {
  cameraMotion.cancel();
  const v = visible();
  dragCameraOffset = cameraAnchor ? {
    x: camera.x - (cameraAnchor.x + .5 - v.cols / 2 + panRemainder.x),
    y: camera.y - (cameraAnchor.y + .5 - v.rows * cursorVerticalFraction() + panRemainder.y),
  } : { x: 0, y: 0 };
}
function cancelComposition() {
  if (applyingNativeEdit) return;
  nativeInput?.cancel();
  preedit = ''; preeditRange = null;
  schedule();
}
function move(x, y, { nearby = false, reply, shareInk, manual = true, resetPan = true, newOrigin = true, preserveMotion = false, cameraImmediate = false, panView = false, relative = false, home = false } = {}) {
  if (!world) return;
  if (!preserveMotion) motion.cancel();
  const next = { x: wrap(x, world.width), y: wrap(y, world.height) };
  // A new navigation context resets both the native DOM and its spatial ledger,
  // even when a hash/GPS target wraps back onto the current address.
  cancelComposition();
  const action = home ? { kind: 'home', newOrigin: false } : relative
    ? { kind: 'move', dx: x - cursor.x, dy: y - cursor.y, newOrigin, ...(reply ? {reply} : {}) }
    : { kind: 'goto', ...next, ...(nearby ? {nearby:true} : {}), ...(shareInk ? {ink:shareInk} : {}) };
  // A tap below ink or a shared address is its own movement.
  if (!perform(action, { defer: !reply && !shareInk })) return;
  if (manual) positionChanged();
  if (resetPan) panRemainder = { x: 0, y: 0 };
  center({ immediate: cameraImmediate, residual: panView, direct: panView && cameraImmediate, timeConstant: panView ? 50 : 80 });
  return true;
}
function pan(dx, dy) {
  if (!world) return;
  if (composing || nativeInput?.text) cancelComposition();
  const d = dimensions();
  panRemainder.x += dx / d.width;
  panRemainder.y += dy / d.height;
  const direct = !!drag?.moved && pointers.size === 1;
  // While a finger holds the paper, the nearest cell is the one that will
  // take the next letter. Truncation made a 25px pull fall a whole row
  // short. Keep wheel deltas cumulative, including floating-point noise.
  const step = value => direct ? Math.round(value) : Math.trunc(value + Math.sign(value) * 1e-9);
  const x = step(panRemainder.x), y = step(panRemainder.y);
  if (!x && !y) { center({ immediate: direct, residual: true, direct, timeConstant: 50 }); return; }
  panRemainder.x -= x;
  panRemainder.y -= y;
  move(cursor.x + x, cursor.y + y, { resetPan: false, preserveMotion: true, cameraImmediate: direct, panView: true, relative: true });
}
const MIN_ZOOM = .6, zoomWheel = { at: -Infinity, atMin: false, raw: 1, timer: null };
// Past the minimum a resisted gesture stretches the view a little (rubber band,
// at most BOUNCE.reach) and springs back once the gesture ends.
const BOUNCE = { reach: .07, ms: 360 };
let bounce = null;
// Springing back still counts as resting at the minimum.
const atMinimum = () => bounce !== null || zoom <= MIN_ZOOM + 1e-9;
const rubber = value => MIN_ZOOM - BOUNCE.reach * (1 - Math.exp(-(MIN_ZOOM - value) / BOUNCE.reach));
function setZoom(value, { elastic = false } = {}) {
  motion.cancel(); cancelBounce();
  // A gesture that leaves the minimum zoom (beyond finger jitter) must come back
  // as a new gesture before it may open the overview.
  if (value > MIN_ZOOM * 1.15) { if (pinch) pinch.atMin = false; zoomWheel.atMin = false; }
  const driving = world && pinch && (pinch.atMin && value < MIN_ZOOM || overview.active);
  if (driving) overview.drive(progressForZoom(value));
  const resisted = !driving && value < MIN_ZOOM && (elastic || !!pinch) && !overview.active;
  applyZoom(resisted ? rubber(value) : Math.min(2, Math.max(MIN_ZOOM, value)));
}
function applyZoom(value) {
  zoom = value;
  const d = dimensions();
  app.style.setProperty('--cell-width', `${d.width}px`);
  app.style.setProperty('--cell-height', `${d.height}px`);
  app.style.setProperty('--map-font-size', `${18 * zoom}px`);
  panRemainder = { x: 0, y: 0 };
  if (keyboardVisible) queueViewport();
  center({ immediate: true });
  reportView();
}
function cancelBounce() { if (bounce) cancelAnimationFrame(bounce); bounce = null; }
function bounceBack() {
  cancelBounce();
  if (zoom >= MIN_ZOOM) return;
  if (reducedMotion()) { applyZoom(MIN_ZOOM); return; }
  const from = zoom, start = performance.now();
  const step = now => {
    const t = Math.max(0, Math.min(1, (now - start) / BOUNCE.ms)), c = 1.9;
    // Ease out with a small overshoot past the minimum: the bounce.
    const k = 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
    applyZoom(t < 1 ? from + (MIN_ZOOM - from) * k : MIN_ZOOM);
    bounce = t < 1 ? requestAnimationFrame(step) : null;
  };
  bounce = requestAnimationFrame(step);
}
function labelWidth(label) {
  let width = labelWidths.get(label);
  if (width === undefined) {
    width = ctx.measureText(label).width + 8;
    if (labelWidths.size >= 2048) labelWidths.delete(labelWidths.keys().next().value);
    labelWidths.set(label, width);
  }
  return width;
}
function paintName(peer, x, y) {
  ctx.font = '10px Arial';
  const label = peer.name || '방문자', width = labelWidth(label);
  ctx.fillStyle = peer.color || ink;
  ctx.fillRect(x, y - 15, width, 14);
  ctx.fillStyle = '#fff';
  ctx.fillText(label, x + 4, y - 4);
}
function paintText(text, x, y, d, columns, fonts) {
  // Sarasa Fixed has genuine 1:2 advances; do not squeeze proportional glyphs.
  // Old one-column records retain their footprint at a smaller point size.
  let width = columns;
  if (columns === 1) {
    width = glyphWidths.get(text);
    if (width === undefined) {
      width = graphemeWidth(text);
      if (glyphWidths.size >= 4096) glyphWidths.delete(glyphWidths.keys().next().value);
      glyphWidths.set(text, width);
    }
  }
  const font = width > columns ? fonts.compact : fonts.normal;
  if (fonts.current !== font) { ctx.font = font; fonts.current = font; }
  ctx.fillText(text, x + d.width * columns / 2, y + d.height / 2 + 1);
}
// Keyword things are rebuilt from the cells at most every 120 ms; drawing them
// is a blit of cached sprites, so camera frames stay cheap.
const thingGrid = typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__ ? new URLSearchParams(location.search).get('grid') || undefined : undefined;
function drawThings(d, dpr) {
  const now = performance.now();
  if (thingsDirty && now - thingsBuilt >= 120) {
    thingsDirty = false; thingsBuilt = now;
    const items = buildScene(visitors.scenery(localCells), world, inkOpacity, { grid: thingGrid, ink: inkColor, reading:true });
    // The same words give back the same scene: nothing to place again.
    if (items !== thingItems) { thingItems = items; thingCount = items.length; things.setItems(items); }
    if (thingCount) loadThingRenderer();
  } else if (thingsDirty && !thingsTimer) thingsTimer = setTimeout(() => { thingsTimer = null; schedule(); }, 130);
  const dx = shortest(cursor.x - camera.x, world.width), dy = shortest(cursor.y - camera.y, world.height);
  things.draw({ world, camera, zoom, width: size.width, height: canvas.height / dpr, pixelWidth: canvas.width, pixelHeight: canvas.height, dpr,
    cursor: { x: (dx + .5) * d.width, y: (dy + .5) * d.height } });
}
function draw(cameraFrame = false) {
  const drawStarted=performance.now();let drawnGlyphs=0;
  // The backing store is rounded to physical pixels. Paint its whole extent,
  // including the last fractional CSS pixel, so clipping cannot accumulate ink.
  const dpr = devicePixelRatio || 1, paintWidth = canvas.width / dpr;
  const paintHeight = Math.min(canvas.height, Math.ceil(size.height * dpr)) / dpr;
  if (!world) {
    ctx.clearRect(0, 0, paintWidth, paintHeight);
    ctx.fillStyle = paper; ctx.fillRect(0, 0, paintWidth, paintHeight); return;
  }
  const d = dimensions(), v = visible();
  peerCursors.draw(peers, selfId, world, camera, v, d);
  drawThings(d, dpr);
  const startX = Math.floor(camera.x), startY = Math.floor(camera.y);
  const fonts = { normal: `${18 * zoom}px ${mapFont}`, compact: `${9 * zoom}px ${mapFont}`, current: null };
  const glyphs = [], cursors = [];
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // Moving the camera changes every pixel. Avoid building damage records for
  // frames that necessarily use the direct full-paint path.
  if (!cameraFrame) {
    for (const cell of localCells.values()) {
      if (!cell.text || visitors.hidden(cell)) continue;
      const local = typeof cell.version === 'string', columns = cell.width || 1;
      const opacity = inkOpacity(cell);
      const color = local ? (peers.get(selfId)?.color || ink) : (colorBands[cell.version] || ink);
      const font = columns === 1 && graphemeWidth(cell.text) > 1 ? fonts.compact : fonts.normal;
      const metricKey = font + ':' + cell.text;
      let bounds = glyphBounds.get(metricKey);
      if (!bounds) {
        ctx.font = font;
        const m = ctx.measureText(cell.text);
        bounds = { x: -m.actualBoundingBoxLeft - 2, y: -m.actualBoundingBoxAscent - 2,
          width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight + 4,
          height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 4 };
        if (glyphBounds.size >= 4096) glyphBounds.delete(glyphBounds.keys().next().value);
        glyphBounds.set(metricKey, bounds);
      }
      for (const y of visibleInstances(cell.y, world.height, startY, camera.y + v.rows)) {
        for (const x of visibleInstances(cell.x, world.width, startX - 1, camera.x + v.cols)) {
          const px = (x - camera.x) * d.width, py = (y - camera.y) * d.height;
          glyphs.push({ key: `g:${x},${y}`, paint: `${columns}:${opacity}:${color}:${cell.text}`, cell, px, py, opacity, color,
            bounds: { ...bounds, x: px + d.width * columns / 2 + bounds.x, y: py + d.height / 2 + 1 + bounds.y } });
        }
      }
    }
    glyphs.sort((a, b) => a.py - b.py || a.px - b.px);
  }
  // Both damage tracking and moving-camera frames place the same name tags.
  ctx.font = '10px Arial';
  const names = { cells:localCells, world, cell:d, size, cursor, taken:[] };
  let together;
  for (const peer of peers.values()) {
    if (peer.id === selfId) continue;
    if (!together && peer.x===cursor.x && peer.y===cursor.y) {
      const agents=wayfinding.agents(regions);
      if (agents && !agents.has(peer.id)) together=peer;
    }
    const width = labelWidth(peer.name || '방문자');
    for (const y of visibleInstances(peer.y, world.height, startY, camera.y + v.rows)) {
      for (const x of visibleInstances(peer.x, world.width, startX, camera.x + v.cols)) {
        const position = namePlacement(peer, (x-camera.x)*d.width, (y-camera.y)*d.height, width, names);
        if (!position) continue;
        cursors.push({ key: `p:${peer.id}:${x},${y}`, paint: `${position.px},${position.py}:${peer.color}:${peer.name}`, peer, ...position });
      }
    }
  }
  // Two hands can occupy one cell. Only split the fill on blank paper,
  // so the original single multiply tint over ink and CJK tails survives.
  const here=together && localCells.get(cellKey(cursor.x,cursor.y));
  const duet=connected && together && !composing && !nativeInput?.text && here?.width!==0 && !here?.text?.trim();
  const bar=$('cursor');
  if (duet && bar.dataset.together!==together.color) {
    bar.dataset.together=together.color;
    bar.style.setProperty('--guest-fill',cursorFill(together.color));
    bar.style.setProperty('--guest-ink',together.color);
  } else if (!duet && bar.hasAttribute('data-together')) {
    delete bar.dataset.together;
    bar.style.removeProperty('--guest-fill'); bar.style.removeProperty('--guest-ink');
  }
  const labels=names.taken.map(b=>({left:b.x,top:b.y,right:b.x+b.width,bottom:b.y+b.height}));
  wayfinding.draw({ connected, world, peers, selfId, regions, camera, cell: d, size, cells: localCells, cursor, scenery: thingItems, zoom, labels,
    visitors:visitors.bearings(),
    readyForReply: !composing && !pending.size && !$('viewport').hasAttribute('data-writing') });
  const halos = fetchHalo.sample({ world, camera, cell: d, baseCell, size, origin: dotOrigin,
    view: observedView, now: drawStarted, reduced: reducedMotion() });
  if (halos.fading) schedule();
  const signature = [camera.x, camera.y, zoom, size.width, size.height, devicePixelRatio,
    world.width, world.height, world.epoch, dotOrigin.x, dotOrigin.y, fontRevision,
    observedView?.x, observedView?.y, observedView?.cols, observedView?.rows].join(':');
  if (cameraFrame) paintDamage.invalidate();
  const damage = cameraFrame ? { full: true, fraction: 1, includes: () => true,
    regions: [{ x: 0, y: 0, width: paintWidth, height: paintHeight }] }
    : paintDamage.plan([...glyphs, ...cursors, ...halos.items], signature, paintWidth, paintHeight, dpr);
  fullPaints += Number(damage.full);
  lastPaint = { frame: ++paintedFrames, fullFrames: fullPaints, full: damage.full, fraction: damage.fraction, regions: damage.regions.length, glyphs: 0 };
  if (!damage.regions.length) { browserMeasurements.draw(drawStarted, Math.ceil(v.cols)*Math.ceil(v.rows), 0, damage.fraction); return; }
  ctx.save();
  ctx.beginPath();
  for (const r of damage.regions) ctx.rect(r.x, r.y, r.width, r.height);
  ctx.clip();
  ctx.clearRect(0, 0, paintWidth, paintHeight);
  ctx.fillStyle = paper; ctx.fillRect(0, 0, paintWidth, paintHeight);
  // A square dot pattern in map pixels, anchored to the moving world rather
  // than the viewport. Text cells themselves remain 9 × 26 at 100% zoom.
  const dotSpacing = 26 * zoom, dotSize = Math.max(1, 1.3 * zoom);
  const originX = (camera.x - dotOrigin.x) * d.width, originY = (camera.y - dotOrigin.y) * d.height;
  fetchHalo.draw(ctx, halos.items, damage);
  ctx.fillStyle = dots;
  for (let y = Math.floor(originY / dotSpacing) * dotSpacing; y <= originY + size.height; y += dotSpacing) {
    for (let x = Math.floor(originX / dotSpacing) * dotSpacing; x <= originX + size.width; x += dotSpacing) {
      const px = x - originX - dotSize / 2, py = y - originY - dotSize / 2;
      if (damage.full || damage.includes({ x: px, y: py, width: dotSize, height: dotSize })) ctx.fillRect(px, py, dotSize, dotSize);
    }
  }
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (cameraFrame) for (let y = startY; y <= camera.y + v.rows; y++) {
    // Include a lead just off-screen when its second column is visible.
    for (let x = startX - 1; x <= camera.x + v.cols; x++) {
      const px = (x - camera.x) * d.width, py = (y - camera.y) * d.height;
      const wx = wrap(x, world.width), wy = wrap(y, world.height);
      const cell = localCells.get(cellKey(wx, wy));
      if (cell?.text && !visitors.hidden(cell)) {
        const local = typeof cell.version === 'string';
        ctx.globalAlpha = inkOpacity(cell);
        ctx.fillStyle = local ? (peers.get(selfId)?.color || ink) : (colorBands[cell.version] || ink);
        paintText(cell.text, px, py, d, cell.width || 1, fonts); drawnGlyphs++;
        ctx.globalAlpha = 1;
      }
    }
  }
  for (const item of glyphs) {
    if (!damage.includes(item.bounds)) continue;
    ctx.globalAlpha = item.opacity; ctx.fillStyle = item.color;
    paintText(item.cell.text, item.px, item.py, d, item.cell.width || 1, fonts); drawnGlyphs++;
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const item of cursors) {
    if (damage.includes(item.bounds)) paintName(item.peer, item.px, item.py);
  }
  ctx.restore();
  lastPaint.glyphs = drawnGlyphs;
  browserMeasurements.draw(drawStarted,Math.ceil(v.cols)*Math.ceil(v.rows),drawnGlyphs,damage.fraction);
  // Native composition and the actual cursor share the camera's transform.
}
// The same visual pan is reported relative to the document and the layout
// viewport. WebKit may update those getters on different frames.
function positionViewport() {
  const v = window.visualViewport;
  const sx = scrollX, sy = scrollY;
  if (v && Math.abs(v.pageLeft - sx - v.offsetLeft) <= 1) viewportPan.x = v.pageLeft - sx;
  if (v && Math.abs(v.pageTop - sy - v.offsetTop) <= 1) viewportPan.y = v.pageTop - sy;
  const x = sx + viewportPan.x, y = sy + viewportPan.y;
  if (x !== viewportOrigin.x) app.style.setProperty('--app-left', `${x}px`);
  if (y !== viewportOrigin.y) app.style.setProperty('--app-top', `${y}px`);
  viewportOrigin = { x, y };
}
function keepInputInView(height) {
  // The invisible focused DOM host can make Safari scroll, even when the
  // world correctly ignores a suspect reading. An active IME paints at the cell.
  const limit = `${Math.max(height / 2, height - dimensions().height / 2)}px`;
  if (input.style.getPropertyValue('--input-max-y') !== limit) input.style.setProperty('--input-max-y', limit);
}
function fitVisualViewport() {
  viewportFrame = null;
  positionViewport();
  const now = performance.now(), v = window.visualViewport, dpr = window.devicePixelRatio || 1;
  const visualWidth = v?.width ?? innerWidth, visualHeight = v?.height ?? innerHeight;
  const layoutWidth = app.clientWidth, layoutHeight = app.clientHeight, pageScale = Math.abs((v?.scale || 1) - 1) < .02;
  // While no content can be displayed keep the last camera and subscription.
  // ResizeObserver or the visual viewport will wake the map as space returns.
  if (Math.min(layoutWidth, layoutHeight, visualWidth, visualHeight) <= 0) {
    if (now < sampleUntil && !document.hidden) viewportFrame = requestAnimationFrame(fitVisualViewport);
    return;
  }
  // Fractional viewport noise at native scale must not clear a retina canvas.
  const width = pageScale && Math.abs(visualWidth - layoutWidth) <= 1 ? layoutWidth : visualWidth;
  const rect = navigator.virtualKeyboard?.boundingRect;
  const top = viewportOrigin.y - scrollY;
  const visualBottom = top + visualHeight;
  const docked = rect?.height > 0 && rect.width >= width - 1
    && rect.top <= visualBottom + 1 && rect.bottom >= visualBottom - 1;
  const availableHeight = docked ? Math.max(1, Math.min(visualHeight, rect.top - top)) : visualHeight;
  const geometry = keyboardViewport.sample({ width: layoutWidth, height: availableHeight, layoutHeight,
    pageScale, focused: document.activeElement === input,
    docked, margin: Math.max(56, dimensions().height * 1.5),
    room: Math.max(56, Math.round(dimensions().height * 2.75)), reduced: reducedMotion() }, now);
  const { height } = geometry;
  keepInputInView(Math.min(availableHeight, height));
  keyboardPlacement = geometry.placement;
  // Let CSS fill its own layout viewport. Only give the inner map an
  // explicit clip when the independently observed available area differs.
  const clipHeight = Math.abs(height - layoutHeight) < .01 ? '' : `${height}px`;
  if (app.style.getPropertyValue('--app-height') !== clipHeight) app.style.setProperty('--app-height', clipHeight);
  const resized = size.width !== width || size.height !== height;
  if (size.width !== width && !$('intro').hidden) $('intro').style.height = `${geometry.resting}px`;
  if (resized && (document.activeElement === input || keyboardVisible)) sampleUntil = now + keyboardViewport.watchMs;
  // Safari can expose intermediate values without dispatching an event, or
  // dispatch only when the slide finishes. Poll only around focus and changes.
  if ((now < sampleUntil || geometry.measuring) && !document.hidden) viewportFrame = requestAnimationFrame(fitVisualViewport);
  if (geometry.controlsHeight !== controlsHeight) {
    controlsHeight = geometry.controlsHeight;
    app.style.setProperty('--controls-height', `${controlsHeight}px`);
  }
  const modeChanged = keyboardVisible !== geometry.visible;
  if (modeChanged && !geometry.visible) {
    sharingRoom=false;
    if(replyOrigin?.keyboard)replyOrigin=undefined;
  } else if(modeChanged && !replyOrigin && writing.trail.length) {
    replyOrigin={x:writing.lineStartX,y:cursor.y,keyboard:true};
  }
  const readyToPlaceInput = !keyboardInputReady && geometry.inputReady;
  keyboardInputReady = geometry.inputReady;
  if (!resized && !modeChanged && geometry.anchor === viewportAnchorY && viewportDpr === dpr) {
    if (readyToPlaceInput) updateCursorSurface();
    return;
  }
  viewportAnchorY = geometry.anchor; keyboardVisible = geometry.visible;
  size = { width, height }; viewportDpr = dpr;
  if (resized) {
    app.style.setProperty('--app-width', `${width}px`);
    motion.cancel();
  }
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.max(1, Math.round(Math.max(height, geometry.resting) * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  paintDamage.invalidate();
  center({ viewportChange: true, timeConstant: 90 });
  if (!world || (resized && cameraMotion.active)) draw(true);
  if (resized || modeChanged) reportView();
}
function queueViewport() {
  positionViewport();
  keepInputInView(Math.min(size.height, window.visualViewport?.height || innerHeight));
  if (document.activeElement === input || keyboardVisible) sampleUntil = performance.now() + keyboardViewport.watchMs;
  sampleViewportOnce();
}
function sampleViewportOnce() {
  if (viewportFrame === null) viewportFrame = requestAnimationFrame(fitVisualViewport);
}
input.addEventListener('focus', queueViewport);
input.addEventListener('blur', () => {
  keyboardViewport.blur();
  if(!keyboardVisible)sharingRoom=false;
  delete input.dataset.touchFocus;
  queueViewport();
});
navigator.virtualKeyboard?.addEventListener('geometrychange', queueViewport);
window.addEventListener('resize', queueViewport);
window.addEventListener('scroll', queueViewport);
window.visualViewport?.addEventListener('resize', queueViewport);
window.visualViewport?.addEventListener('scroll', queueViewport);
new ResizeObserver(queueViewport).observe(app);
fitVisualViewport();

function focusInput(touch = false) {
  if (!connected) return;
  if (touch && !keyboardVisible) {
    // Set before focus: Safari chooses a scroll destination during focus().
    input.dataset.touchFocus = '';
  }
  input.focus({ preventScroll: true });
  if (touch) queueViewport();
}
function resetNativeProjection() {
  cursorInput.cursor = { ...cursor };
  cursorInput.resetNative(++nativeContext);
}
function write(text) {
  stopPan();
  if (!connected || !world || socket.readyState !== WebSocket.OPEN) { notice('연결 후 다시 입력해 주세요.'); return false; }
  text = text.replace(/\r\n?/g, '\n');
  if (!text) return true;
  if (text.length > 4096 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text) || graphemes(text.replace(/\t/g, '    ')).length > 64) {
    notice('한 번에 64자까지 확정할 수 있습니다. 긴 글은 나누어 입력해 주세요.'); return false;
  }
  if (perform({ kind: 'type', text })) {
    positionChanged();
    panRemainder = { x: 0, y: 0 }; center();
    return true;
  }
  return false;
}
function erase(backward) {
  stopPan();
  if (!connected || !world || socket.readyState !== WebSocket.OPEN) return;
  if (perform({ kind: backward ? 'backspace' : 'delete' })) { positionChanged(); center(); }
}
function unsupportedInput(type) {
  const message = type === 'selection'
    ? '세계의 범위 선택·복사·잘라내기는 아직 지원하지 않습니다.'
    : type === 'lineEnd'
      ? '이 공간에는 정해진 줄 끝이 없습니다. 방향키로 위치를 고르세요.'
      : /^history/.test(type)
        ? '공유 글의 실행 취소·다시 실행은 아직 지원하지 않습니다. 칸을 골라 수정해 주세요.'
        : type === 'navigation'
          ? '지도 이동은 방향키·Home 또는 스크롤을 사용해 주세요.'
        : /^format/.test(type)
          ? '이 지도는 글자만 입력할 수 있습니다. 서식은 지원하지 않습니다.'
          : '입력 범위를 확인할 수 없습니다. 지도에서 자리를 다시 고른 뒤 입력해 주세요.';
  notice(message);
}
// iPhone and iPad keyboards edit Hangul by replacing the previous character
// and remember it across script DOM resets (docs/DECISIONS.md).
const replacementKeyboard = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  || ((typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__) && new URLSearchParams(location.search).get('keyboard') === 'replacement');
function resetComposition() {
  nativeInput?.reset();
  composing = false; preedit = ''; preeditRange = null;
}
nativeInput = createNativeInput(input, {
  onEdit(edit) {
    stopPan();
    if (!connected || !world || socket.readyState !== WebSocket.OPEN) return false;
    let plan;
    try { plan = nativeProjection.plan(edit, cursor, world, { lineStartX: writing.lineStartX }); }
    catch { return false; }
    // Native UTF-16 ranges are projected once, then committed atomically.
    // No key-code assembly, native-string normalization, or tail guessing.
    if (plan.text.length > 4096 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(plan.text)
      || graphemes(plan.text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ')).length > 64 || plan.clear.length > 128) {
      notice('한 번에 64자까지 확정하거나 바꿀 수 있습니다. 긴 글은 나누어 입력해 주세요.');
      return false;
    }
    applyingNativeEdit = true;
    try {
      const { start, end, text, selectionStart, selectionEnd } = edit;
      if (!perform({ kind: 'native', context: nativeContext, edit: { start, end, text, selectionStart, selectionEnd } })) return false;
      positionChanged();
      panRemainder = { x: 0, y: 0 }; center();
      return true;
    } finally { applyingNativeEdit = false; }
  },
  onPreedit(text, range) { preedit = text; preeditRange = range; updateNativeSurface(); },
  onCompositionChange(value) {
    composing = value;
    if (value) foregroundInk();
    if (value) { delete input.dataset.touchFocus; stopPan(); updateCursorSurface(); }
    sampleViewportOnce();
  },
  onCommand(type) {
    if (type === 'insertLineBreak' || type === 'insertParagraph') write('\n');
    else erase(type === 'deleteContentBackward');
    resetNativeProjection();
  },
  onReset: resetNativeProjection,
  onUnsupported: unsupportedInput,
  replacementLead: replacementKeyboard,
});
input.addEventListener('keydown', event => {
  stopPan();
  if (nativeInput.composing || event.isComposing) return;
  if (!world) return;
  if (event.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Delete'].includes(event.key)) {
    event.preventDefault(); unsupportedInput('selection'); return;
  }
  if ((event.metaKey || event.ctrlKey) && ['a', 'c', 'x', 'insert'].includes(event.key.toLowerCase())) {
    event.preventDefault(); unsupportedInput('selection'); return;
  }
  if (['PageUp', 'PageDown'].includes(event.key) || ((event.metaKey || event.ctrlKey || event.altKey) && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))) {
    event.preventDefault(); unsupportedInput('navigation'); return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (delta) { event.preventDefault(); move(cursor.x + delta[0], cursor.y + delta[1], { newOrigin: false, relative: true }); }
  else if (event.key === 'Home') { event.preventDefault(); move(writing.lineStartX, cursor.y, { newOrigin: false, home: true }); }
  else if (event.key === 'End') { event.preventDefault(); unsupportedInput('lineEnd'); }
  else if (event.key === 'Escape') { event.preventDefault(); cancelComposition(); input.blur(); }
});
function jump() {
  const now = performance.now();
  if (!connected || now - lastJump < JUMP_DURATION || !send({ type: 'jump' })) return;
  lastJump = now;
  const cursorElement = $('cursor');
  const animateJump = time => {
    if (lastJump !== now) return;
    if (time - now >= JUMP_DURATION) {
      cursorElement.style.transform = '';
      cursorElement.removeAttribute('data-jumping');
      return;
    }
    const pose = jumpPose(time - now);
    const offset = (-pose.rise + (1 - pose.height) / 2) * dimensions().height;
    cursorElement.style.transform = `translate(-50%, -50%) translateY(${offset}px) scale(${pose.width}, ${pose.height})`;
    requestAnimationFrame(animateJump);
  };
  cursorElement.setAttribute('data-jumping','');
  animateJump(now);
}
// A visible visitor takes the entire heart, including a pinned or menu heart.
let lastHeart = -Infinity, heartRequest = 0;
function heart() {
  const now = performance.now();
  if (!connected || now - lastHeart < HEART_COOLDOWN_MS) return;
  const visitor = visitors.heartTarget();
  if (!send({ type: 'heart', id: `heart-${++heartRequest}`, epoch: world?.epoch, visitor })) return;
  lastHeart = now;
  if (!visitor) hearts.burst(cursor.x, cursor.y);
  return true;
}
const ACTIONS = { jump: { label: '점프', run: jump }, heart: { label: '하트', run: heart } };
let savedAction = null;
try { savedAction = localStorage.getItem('textworld-action'); } catch { /* Storage may be unavailable. */ }
const actionButton = createActionButton({
  button: $('action'), menu: $('action-menu'), actions: ACTIONS, initial: savedAction,
  onOpen: () => haptic(),
  onChoose(action) { try { localStorage.setItem('textworld-action', action); } catch { /* Storage may be unavailable. */ } },
  onRun: (action, target) => ACTIONS[action].run(target),
});
document.addEventListener('keydown', event => {
  if (event.key === ' ' && !event.repeat && (event.target === document.body || event.target === canvas) && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault(); actionButton.run(); return;
  }
  if ((event.target === document.body || event.target === canvas) && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key.length === 1 || event.key === 'Process')) focusInput();
});

function distance() {
  const [a, b] = [...pointers.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}
canvas.addEventListener('pointerdown', event => {
  if (!world) return;
  // Capture only a mark that was already visible on the settled paper.
  // A tap that stops a fling keeps its original meaning.
  const settled=!motion.active && !cameraMotion.active && !composing && !overview.active;
  const creature=settled && visitors.touch(event);
  const dot=settled && !creature && wayfinding.touch(event);
  motion.begin();
  // A new grip starts at the currently painted position. A fraction left
  // behind by the previous gesture must not feed into a fine adjustment.
  panRemainder = {x:0,y:0};
  grabCamera();
  // Keep touch's compatibility mousedown from blurring the native input after pointerup.
  event.preventDefault();
  // A primary pointer starts a new gesture: any finger still listed is a phantom
  // whose end never reached the map, and would turn every touch into a pinch.
  if (event.isPrimary && pointers.size) {
    pointers.clear(); drag = null; pinch = null; app.removeAttribute('data-panning');
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  try { canvas.setPointerCapture(event.pointerId); } catch {}
  if (pointers.size === 1) drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, creature, dot, bearing:wayfinding.single() };
  else {
    // Resistance: only a pinch that begins at the minimum zoom may continue into
    // the overview; one long pinch from the normal view stops at the minimum.
    motion.cancel(); pinch = { distance: distance(), zoom, atMin: atMinimum() }; if (drag) drag.moved = true;
  }
});
canvas.addEventListener('pointermove', event => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size > 1) {
    if (pinch?.distance) setZoom(pinch.zoom * distance() / pinch.distance);
    return;
  }
  if (!drag || drag.id !== event.pointerId) return;
  const totalX = event.clientX - drag.startX, totalY = event.clientY - drag.startY;
  if (!drag.moved && Math.hypot(totalX, totalY) > 6) {
    drag.moved = true; app.setAttribute('data-panning',''); motion.drag(-totalX, -totalY);
  } else if (drag.moved) motion.drag(drag.x - event.clientX, drag.y - event.clientY);
  drag.x = event.clientX; drag.y = event.clientY;
});
function endPointer(event, cancelled = false) {
  if (!pointers.has(event.pointerId)) return;
  if (cancelled || pinch) motion.cancel();
  else if (drag?.id === event.pointerId && drag.moved) motion.end();
  pointers.delete(event.pointerId);
  if (pinch && pointers.size < 2) {
    // This is the only end of the pinch. The remaining finger may lift
    // during the small overshoot; don't cancel the spring at e.g. 0.604.
    pinch = null;
    overview.release();
    if (!overview.active) bounceBack();
  }
  if (!cancelled && drag?.id === event.pointerId && !drag.moved && !pinch) {
    const seat=drag.dot && !composing && !pending.size && wayfinding.confirm(drag.dot,event,
      {world,cells:localCells,regions,peers,selfId,cursor,cell:dimensions(),size});
    if(seat && connected) {
      sharingRoom=true;
      move(cursor.x+shortest(seat.x-cursor.x,world.width),cursor.y+shortest(seat.y-cursor.y,world.height),{relative:true,reply:seat.reply});
      haptic();
    }
    // If the row was filled under a finger, don't open a fresh keyboard
    // over a different cursor. Plain paper still focuses in place.
    if(drag.creature) {
      if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<=6)
        visitors.tap(drag.creature);
    } else if(!drag.dot || seat)focusInput(event.pointerType === 'touch' || event.pointerType === 'pen');
  }
  if (pointers.size === 1) {
    const [key, p] = [...pointers.entries()][0];
    drag = { id: key, x: p.x, y: p.y, startX: p.x, startY: p.y, moved: true };
    motion.begin();
    grabCamera();
  } else if (!pointers.size) {
    drag = null; pinch = null; dragCameraOffset = null;
    app.removeAttribute('data-panning');
    if (!motion.active) center();
  }
}
canvas.addEventListener('pointerup', event => endPointer(event));
canvas.addEventListener('pointercancel', event => endPointer(event, true));
// Ends delivered elsewhere, or never delivered after capture is lost, still end.
canvas.addEventListener('lostpointercapture', event => endPointer(event, true));
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, event => {
  if (event.target !== canvas) endPointer(event, true);
}, true);
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  if (!world) return;
  if (event.ctrlKey || event.metaKey) {
    // A wheel or trackpad pinch burst is one gesture: it may reach the minimum
    // zoom, but only a new burst begun there opens the overview.
    // Events can queue behind a slow frame. Measure the user's gap
    // between wheel samples, including when an entire burst arrives late.
    const now = event.timeStamp;
    if (now < zoomWheel.at || now - zoomWheel.at > 350) { zoomWheel.atMin = atMinimum(); zoomWheel.raw = Math.max(MIN_ZOOM, zoom); }
    zoomWheel.at = now;
    if (event.deltaY > 0 && atMinimum() && zoomWheel.atMin) overview.open();
    else {
      zoomWheel.raw = Math.min(2, Math.max(MIN_ZOOM / 2, zoomWheel.raw * (event.deltaY > 0 ? .9 : 1.1)));
      setZoom(zoomWheel.raw, { elastic: true });
      clearTimeout(zoomWheel.timer);
      zoomWheel.timer = setTimeout(bounceBack, 160);
    }
    return;
  }
  const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
  motion.wheel((event.shiftKey ? event.deltaY : event.deltaX) * factor, (event.shiftKey ? 0 : event.deltaY) * factor);
}, { passive: false });
function restorePointerTyping(event) {
  // Mouse-operated controls return to map typing; keyboard Tab users keep button focus.
  if (event.detail > 0 && usesFinePointer()) focusInput();
}
// The server's provisional meeting point is never a bookmark. Only a chosen
// position (including GPS and a link) or a real edit can dirty this tab.
const PLACE_KEY = 'textworld-last-place', PLACE_VERSION = 'v3:';
const OLD_GRID = { width: 1024, height: 512 };
let placeTimer;
function savePlace() {
  if (!placeTimer) return;
  clearTimeout(placeTimer);
  placeTimer = null;
  try {
    const token = new URLSearchParams(addressOf(cursor, world)).get('at');
    localStorage.setItem(PLACE_KEY, PLACE_VERSION + token);
  } catch { /* Storage can be disabled or full. */ }
}
function positionChanged() {
  navigationRevision++;
  clearTimeout(placeTimer);
  placeTimer = setTimeout(savePlace, 160);
}
addEventListener('pagehide', savePlace);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePlace(); });

function restorePlace(point) {
  move(point.x, point.y, { cameraImmediate: true, manual: false });
  navigationRevision++;
}
function startPosition() {
  if (goToHash()) return opening.ready();
  let saved;
  try { saved = localStorage.getItem(PLACE_KEY); } catch { /* Private mode. */ }
  const current = saved?.startsWith(PLACE_VERSION);
  const versioned = current || saved?.startsWith('v2:');
  const token = versioned ? saved.slice(PLACE_VERSION.length) : saved;
  const decode = at => at && readPlace(new URLSearchParams({ at }), world);
  // A background tab doing a build reload must not replace a newer bookmark.
  const bookmark = decode(token);
  const last = bookmark || decode(updatePlace);
  if (!last) return locate(true);
  // Older versions persisted the icon as if it were a deliberate visit.
  // Recover once with GPS only when the bookmark matches the pinned place.
  // A different bookmark (including a recent GPS button press) wins as is.
  if (iconAddress && bookmark && !current) {
    const pinned = readAddress(iconAddress, world);
    if (pinned && pinned.x === last.x && pinned.y === last.y) {
      return locate(true, { token });
    }
  }
  // Unversioned bookmarks could be a pre-expansion GPS cell re-saved on
  // the new chart. Only the old grid's range is ambiguous.
  if (!(bookmark && versioned) && last.x < OLD_GRID.width && last.y < OLD_GRID.height &&
      world.width > OLD_GRID.width && world.height > OLD_GRID.height) {
    return locate(true, { point:last, token:bookmark ? token : updatePlace });
  }
  restorePlace(last);
  opening.ready();
}

function locate(initial = false, legacy = null) {
  stopPan();
  if (!world) return;
  const request = ++gpsRequest, revision = navigationRevision;
  const current = () => request === gpsRequest && revision === navigationRevision && !composing;
  // A map expansion while the GPS request is pending can move the bookmark.
  const previous = () => readPlace(new URLSearchParams({ at:legacy.token }), world);
  const waiting = '현재 GPS 위치를 찾고 있습니다.';
  const timer = initial ? setTimeout(() => { if (current()) notice(waiting); }, 2500) : null;
  if (!initial) notice(waiting);
  function finish() {
    clearTimeout(timer);
    if (initial) opening.ready();
    if (request === gpsRequest && temporaryNotice === waiting) clearNotice();
    return current();
  }
  function unavailable() {
    if (!finish()) return;
    if (!initial) return notice('GPS 위치를 얻지 못했습니다. 지도에서 이동해 주세요.');
    if (legacy) {
      notice('GPS를 확인하지 못해 저장된 자리에서 시작합니다.');
      return restorePlace(previous());
    }
    notice('위치를 확인하지 못해 공동 출발점에서 시작합니다.');
    const head = cells.get(cellKey(cursor.x,cursor.y));
    if (head?.text || head?.width===0 || [...peers.values()].some(p=>p.id!==selfId && p.x===cursor.x && p.y===cursor.y)) {
      move(cursor.x,cursor.y,{manual:false,cameraImmediate:true,nearby:true});
    }
  }
  if (!navigator.geolocation) return unavailable();
  navigator.geolocation.getCurrentPosition(result => {
    if (!finish()) return;
    const { latitude, longitude } = result.coords;
    if (legacy?.point) {
      // Do not move a genuine remote visitor just because their address fits
      // the smaller grid. Require the old projection of this GPS fix to match.
      const old = gpsToCell(latitude, longitude, OLD_GRID);
      if (old.x !== legacy.point.x || old.y !== legacy.point.y) {
        const last = previous();
        return move(last.x, last.y, { cameraImmediate: true });
      }
    }
    const point = gpsToCell(latitude, longitude, world);
    move(point.x, point.y, { cameraImmediate: true, nearby: initial && !legacy });
  }, unavailable, { enableHighAccuracy: false, timeout: 8000, maximumAge: 0 });
}
function syncSelfAppearance() {
  const me = peers.get(selfId);
  if (!me) return;
  const color = profileColor(pendingPalette())?.ink || me.color;
  const fill = cursorFill(color);
  opening.color(color);
  $('cursor').style.setProperty('--cursor-fill', fill);
  $('profile-open').style.setProperty('--avatar-fill', fill);
  $('profile-open').style.setProperty('--avatar-ink', color);
  input.style.setProperty('--author-color', color || ink);
}
// The lattice guide is a viewing option of this device, off unless turned on.
const LATTICE_KEY = 'textworld-lattice-guide';
let latticeGuide = false;
try { latticeGuide = localStorage.getItem(LATTICE_KEY) === '1'; } catch { /* default off */ }
$('option-lattice').checked = latticeGuide;
$('option-lattice').onchange = event => {
  latticeGuide = event.target.checked; things.showGuide = latticeGuide;
  try { localStorage.setItem(LATTICE_KEY, latticeGuide ? '1' : '0'); } catch { /* this session only */ }
  schedule();
};
const profilePanel = $('profile-panel'), profileButton = $('profile-open');
function closeProfile(returnFocus = false) {
  profilePanel.hidden = true;
  profileButton.setAttribute('aria-expanded', 'false');
  if (returnFocus) profileButton.focus({ preventScroll: true });
}
profileButton.onclick = () => {
  stopPan();
  nameField.value = profilePreference?.name || peers.get(selfId)?.name || '';
  nameField.defaultValue = nameField.value;
  saveName.hidden = true;
  syncPalette();
  profilePanel.hidden = false;
  profileButton.setAttribute('aria-expanded', 'true');
  $('profile-title').focus({ preventScroll: true });
};
$('profile-close').onclick = () => closeProfile(true);
profilePanel.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing) closeProfile(true);
});
document.addEventListener('focusin', event => {
  if (!profilePanel.hidden && !profilePanel.contains(event.target)) closeProfile();
});
document.addEventListener('pointerdown', event => {
  if (!profilePanel.hidden && !profilePanel.contains(event.target) && !profileButton.contains(event.target)) closeProfile();
});
for (const [index, color] of PROFILE_COLORS.entries()) {
  const label = document.createElement('label');
  label.className = 'profile-swatch';
  label.style.setProperty('--swatch-ink', color.ink);
  label.style.setProperty('--swatch-cursor', color.cursor);
  const radio = document.createElement('input');
  radio.type = 'radio'; radio.name = 'profile-color'; radio.value = index; radio.setAttribute('aria-label', color.name);
  const swatch = document.createElement('span'); swatch.textContent = '가';
  label.append(radio, swatch); $('profile-colors').append(label);
}
const nameField = $('profile-name'), saveName = document.querySelector('.profile-save');
function pendingPalette() {
  let palette;
  for (const request of profilePending.values()) if (request.palette !== undefined) palette = request.palette;
  return palette;
}
function syncPalette() {
  const palette = pendingPalette() ?? profilePreference?.palette ?? PROFILE_COLORS.findIndex(c => c.ink === peers.get(selfId)?.color);
  for (const radio of $('profile-colors').querySelectorAll('input')) radio.checked = Number(radio.value) === palette;
}
function applyProfile(change) {
  const id = 'profile-' + (++profileSequence);
  if (!connected || !send({ type: 'profile', id, ...change })) {
    syncPalette();
    return notice('연결을 확인해 주세요.');
  }
  profilePending.set(id, change);
  if (temporaryNotice) clearNotice();
  if (change.name !== undefined) saveName.disabled = true;
  else syncSelfAppearance();
}
$('profile-colors').onchange = event => applyProfile({ palette: Number(event.target.value) });
nameField.oninput = () => { saveName.hidden = nameField.value.trim() === nameField.defaultValue; };
$('profile-form').onsubmit = event => {
  event.preventDefault();
  if (saveName.disabled || saveName.hidden) return;
  const name = nameField.value.trim();
  if (!name) return notice('이름을 입력해 주세요.');
  applyProfile({ name });
};
$('gps').onclick = event => { locate(); restorePointerTyping(event); };
$('overview-toggle').onclick = () => overview.toggle();
if (!overview.supported) $('overview-toggle').hidden = true;
let sharing = false;
$('share').onclick = async event => {
  if (!world || sharing) return;
  stopPan();
  // Capture the current cell and any ink hint before handing off to the OS.
  // Leave browser-only query options and the live address untouched.
  const url = new URL('/', location.origin);
  url.hash = shareAddress(cursor, world, !composing && !pending.size && cells);
  const data = { url: url.href };
  sharing = true;
  try {
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
        await navigator.share(data);
        return;
      }
    } catch (error) {
      // Dismissing the sheet is never a request to replace the clipboard.
      if (error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(data.url);
      notice('이 위치의 링크를 복사했습니다.');
    } catch {
      // A Home Screen web app has no address bar to copy from.
      window.prompt('이곳 링크를 복사해 주세요.', data.url);
    }
  } finally {
    sharing = false;
    restorePointerTyping(event);
  }
};
let connectionTimer;
function connection(value) {
  if (!value) { stopPan(); wayfinding.reset(); }
  connected = value;
  if (value) {
    clearTimeout(connectionTimer);
    if (ongoingNotice) { ongoingNotice = ''; renderNotice(); }
  } else if (reconnectAttempts === 0) {
    // One delay per outage, even if several retries fail in the first second.
    connectionTimer = setTimeout(() => {
      ongoingNotice = '재연결 중';
      clearNotice();
    }, 1000);
  }
  const editable = value ? 'true' : 'false';
  if (input.contentEditable !== editable) input.contentEditable = editable;
  input.setAttribute('aria-disabled', String(!value));
}
function goToHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  const point = world && readAddress(params, world);
  if (point) {
    const hint=params.get('ink');
    const shareInk=readInkHint(hint,world.epoch+1) && readPlace(params,world) ? hint : undefined;
    if (!move(point.x, point.y, { cameraImmediate: true, shareInk })) return false;
    // Consume the destination once so reload does not replay the link.
    const url = new URL(location.href);
    removeDestination(url, params);
    history.replaceState(history.state, '', url);
    return true;
  }
  return false;
}
function displayPeer(peer) { return { ...peer, color: profileColor(peer.color)?.ink || ink }; }
function displayColors(colors) { return Object.fromEntries(Object.entries(colors || {}).map(([version, id]) => [version, profileColor(id)?.ink || ink])); }
function syncRegionPeers() {
  peers = new Map([...regions.peers.values()].map(peer => [peer.id, displayPeer(peer)]));
  peerCursors.invalidate();
}
function syncRegionAges() {
  const { bands, palettes, stageChanged } = regions.bands();
  freshnessBands = bands;
  colorBands = displayColors(palettes);
  freshnessMarks = regions.marks;
  thingsDirty = true;
  return stageChanged;
}
function installRegions(message) {
  wayfinding.reset();
  regions = new RegionStore({ geometry: { cols: message.regions.cols, rows: message.regions.rows } });
  regions.reset(message.world, message.regions);
  regions.subscribe(message.regions.list);
  for (const frame of message.regions.frames) regions.apply(frame);
  cells = regions.cells;
  syncRegionPeers();
  syncRegionAges();
}
function receiveRegionFrames(frames) {
  for (const frame of frames) if (!receiveRegionFrame(frame)) return;
  viewRevision = Math.max(viewRevision, regions.tick);
  for (const [id, operation] of pending) {
    if (operation.ackViewRevision !== undefined && operation.ackViewRevision <= viewRevision) pending.delete(id);
  }
  refreshLocalCells();
  frameSharedLine();
}
function receiveRegionFrame(frame) {
  if (!regions || awaitingViewSnapshot) return false;
  const result = regions.apply(frame);
  if (result === 'gap') { awaitingViewSnapshot = true; send({ type: 'sync' }); return false; }
  if (result !== 'ok') return true;
  const { changed, gone, jumps } = regions.last;
  for (const [, , , , , version] of frame[7]) {
    const info = regions.versions.get(version);
    if (info) { freshnessBands[version] = regions.band(info.stamp); colorBands[version] = profileColor(info.palette)?.ink || ink; }
  }
  if (changed.length || gone.length) {
    for (const id of gone) peers.delete(id);
    for (const id of changed) peers.set(id, displayPeer(regions.peers.get(id)));
    if (changed.includes(selfId)) { syncSelfAppearance(); followObservedView(); }
    peerCursors.invalidate();
  }
  for (const id of jumps) if (id !== selfId) peerCursors.jump(id);
  for (const id of regions.last.hearts || []) {
    const peer = id === selfId ? null : peers.get(id);
    if (peer) hearts.burst(peer.x, peer.y);
  }
  return true;
}
// The server observes the view centred on this participant's cursor (shared
// viewRectangle rule); recentre locally instead of receiving every move.
function followObservedView() {
  const me = peers.get(selfId);
  if (!me || !observedView || !world) return;
  observedView = { ...observedView, x: wrap(me.x - Math.floor(observedView.cols / 2), world.width),
    y: wrap(me.y - Math.floor(observedView.rows / 2), world.height) };
}
function receiveRegionList([, , epoch, list, rect]) {
  if (!regions || awaitingViewSnapshot || epoch !== world?.epoch) return;
  regions.subscribe(list);
  observedView = { x: rect[0], y: rect[1], cols: rect[2], rows: rect[3] };
  syncRegionPeers();
  refreshLocalCells();
}
// Age bands are derived locally from the shared time marker; no age packets.
setInterval(() => {
  if (!regions) return;
  const before = JSON.stringify(freshnessBands) + freshnessMarks.size;
  const stageChanged = syncRegionAges();
  if (stageChanged || before !== JSON.stringify(freshnessBands) + freshnessMarks.size) { paintDamage.invalidate(); schedule(); }
}, 1000);
function connect() {
  sentView = '';
  const touchMac = /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  const resume = resumeToken ? `?resume=${encodeURIComponent(resumeToken)}` : '';
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${resume}`, touchMac ? [ipadProtocol] : []);
  socket.binaryType = 'arraybuffer';
  socket.onmessage = event => {
    let value;
    if (event.data instanceof ArrayBuffer) {
      const decoded = decodeBinary(new Uint8Array(event.data), world?.width);
      if (decoded.frames) return receiveRegionFrames(decoded.frames);
      value = decoded.snapshot;
    } else value = JSON.parse(event.data);
    if (Array.isArray(value) && value[0] === 'tw3') return receiveRegionList(value);
    if (Array.isArray(value) && value[0] === 'horizon') {
      if (value[1] === world?.epoch) wayfinding.receive(value);
      return;
    }
    const message = value;
    inputTrace?.received(message);
    if (message.type === 'practice-ended') {
      visitors.endPractice();
      return notice('연습이 끝났습니다. 조종실에서 다시 열어 주세요.');
    }
    if (message.type === 'visit' || message.type === 'visitor-bearings') return visitors.receive(message);
    if (message.type === 'snapshot') {
      reconnectAttempts = 0;
      const wasConnected = connected, previousCursor = { ...cursor }, oldEpoch = world?.epoch;
      const sameSession = selfId === message.selfId;
      const resumed = sameSession && !wasConnected;
      const resized = wasConnected && sameSession && oldEpoch !== message.world.epoch;
      if (message.resume) resumeToken = message.resume;
      if (message.client) clientUpdate.observe(message.client);
      // A new participant after a restart replays what the old server never
      // handled; after any other loss the unconfirmed input is dropped.
      let replay = [], lost = 0;
      if (!sameSession && !firstSnapshot && actions.size) {
        for (const action of actions.values()) {
          const form = restart && action.sequence > restart.inputSequence ? (action.action.kind === 'native' ? action.replay : action.action) : null;
          if (form) replay.push(form); else if (!restart || action.sequence > restart.inputSequence) lost++;
        }
      }
      const landing = !sameSession && restart ? restart.cursor : null;
      restart = null;
      // Drag/wheel deltas are pixels, independent of topology. Keep their
      // remaining motion and apply it relative to the corrected cursor.
      if (resized) cameraMotion.cancel();
      if (!sameSession || resized) { replyOrigin=undefined; readingLink=undefined; }
      if (!sameSession) { cancelMove(); actions.clear(); pending.clear(); id = 0; }
      if (!sameSession || resized) visitors.reset();
      world = message.world; selfId = message.selfId;
      overview.setWorld(world);
      observedView = message.view || null; viewRevision = message.viewRevision || 0;
      installRegions(message);
      awaitingViewSnapshot = false;
      const me = peers.get(selfId);
      peerCursors.invalidate();
      syncSelfAppearance();
      $('cursor').hidden = false;
      try { reconcileInput(message.input); }
      catch { actions.clear(); pending.clear(); cursorInput.restore(message.input.state); cursor = { ...cursorInput.cursor }; }
      if (sameSession && nativeInput.text === '' && nativeContext !== cursorInput.context) cursorInput.resetNative(nativeContext);
      // The resumed server reported the last input it processed; send the rest
      // again in order with their original ordinals (duplicates are ACKed).
      if (resumed) for (const action of actions.values()) if (action !== queuedMove) socket.send(JSON.stringify(action));
      // Topology never edits the browser-owned DOM. Rebase the spatial ledger
      // and replay unacknowledged intentions locally, without retransmitting.
      if (!sameSession || nativeInput.text !== nativeProjection.text) resetComposition();
      refreshLocalCells();
      connection(true);
      if (!wasConnected) browserMeasurements.connected();
      if (!sameSession) {
        const view = requestedView();
        send({ type: 'hello', horizon: true, wireVersion: WIRE_VERSION, view, ...(profilePreference ? { name: profilePreference.name, ...(profilePreference.palette == null ? {} : { palette: profilePreference.palette }) } : {}) });
        sentView = JSON.stringify(view);
      } else reportView({ immediate: true });
      if (firstSnapshot) {
        firstSnapshot = false;
        startPosition();
      } else if (!wasConnected && !resumed) {
        const at = landing || previousCursor;
        move(at.x, at.y, { manual: false });
        for (const action of replay) if (!perform(action)) lost++;
        if (lost) notice('연결이 끊길 때 보내던 글자 일부는 반영되지 않았습니다.');
      }
      if (resized && cameraAnchor) {
        const shift = { x: cursor.x - cameraAnchor.x, y: cursor.y - cameraAnchor.y };
        dotOrigin.x += shift.x; dotOrigin.y += shift.y;
        cameraAnchor = { ...cursor }; cameraEpoch = world.epoch;
        cameraMotion.jump({ x: camera.x + shift.x, y: camera.y + shift.y });
      }
      center({ residual: resized && (motion.active || !!drag?.moved), direct: resized && !!drag?.moved });
    } else if (message.type === 'closing') {
      // The server is restarting: everything up to inputSequence was handled.
      restart = { inputSequence: message.inputSequence, cursor: message.cursor };
      for (const [sequence, action] of actions) if (sequence <= message.inputSequence) actions.delete(sequence);
    } else if (message.type === 'profile-ack') {
      const request = profilePending.get(message.id);
      if (request) {
        profilePreference = { name: message.name, palette: message.palette };
        try { localStorage.setItem('textworld-profile', JSON.stringify(profilePreference)); } catch { /* Continue for this session. */ }
        profilePending.delete(message.id);
        if (request.name !== undefined) {
          saveName.disabled = false;
          closeProfile(profilePanel.contains(document.activeElement));
        }
      }
    } else if (message.type === 'ack') {
      browserMeasurements.ack(message.id);
      clearTimeout(settleTimer);
      settlingLine=undefined;
      if (message.seq) {
        const opening=!!(message.question || message.verse);
        wayfinding.remember(message.seq,opening);
        if (!opening) {
          settlingLine=message.seq;
          settleTimer=setTimeout(leaveLine,2350);
        }
      }
      const predicted = actions.get(message.inputSequence)?.prediction;
      if (message.epoch === world.epoch && predicted && message.cursor
        && (predicted.x !== message.cursor.x || predicted.y !== message.cursor.y)) {
        const action=actions.get(message.inputSequence)?.action;
        if (message.placement && (action?.nearby || action?.reply || action?.ink)) {
          // A keystroke can beat the landing receipt. Rebase its local
          // prediction on the accepted seat without sending the key twice.
          try {
            reconcileInput({state:message.placement,sequence:message.inputSequence});
            if (navigationRevision) positionChanged();
            if (replyOrigin && action.reply) replyOrigin=undefined;
            refreshLocalCells();
            center({timeConstant:60,immediate:!!action.ink});
          } catch { send({type:'sync'}); }
        } else send({ type: 'sync' });
      }
      if (readingLink && readingLink.sequence===message.inputSequence) {
        readingLink.revision=message.viewRevision;
        frameSharedLine();
      }
      if (message.inputSequence) actions.delete(message.inputSequence);
      const operation = pending.get(message.id);
      if (operation && message.epoch === world.epoch && message.viewRevision > viewRevision) {
        operation.ackViewRevision = message.viewRevision;
      } else if (pending.delete(message.id)) refreshLocalCells();
    }
    else if (message.type === 'error') {
      if (message.code === 'CLIENT_UPDATE_REQUIRED') clientUpdate.required();
      // A jump is decoration: a refusal (cooldown) needs no toast and no reset.
      if (message.requestType === 'jump') return;
      // A heart is a gesture too: a cooldown refusal stays silent.
      if (['heart','sight','witness'].includes(message.requestType)) return;
      if (message.requestType === 'profile') {
        const request = profilePending.get(message.id);
        profilePending.delete(message.id);
        if (request?.name !== undefined) saveName.disabled = false;
        syncPalette();
        syncSelfAppearance();
        notice(message.message);
        return;
      }
      pending.delete(message.id);
      for (const [sequence, action] of actions) if (sequence <= message.inputSequence) {
        actions.delete(sequence); pending.delete(action.id);
      }
      refreshLocalCells();
      const observationOnly = message.requestType === 'view' || message.requestType === 'sync';
      if (!observationOnly && message.code !== 'STALE_EPOCH') {
        stopPan(); cancelMove(); resetComposition();
        if (message.cursor) cursor = { ...message.cursor };
        writing.reset(cursor); resetNativeProjection(); center();
      }
      clearTimeout(recoveryTimer);
      if (message.code !== 'STALE_EPOCH') {
        // A throttled request must not create an immediate sync/error loop.
        recoveryTimer = setTimeout(() => {
          recoveryTimer = null;
          if (message.requestType === 'view' && !awaitingViewSnapshot) reportView({ immediate: true, force: true });
          else send({ type: 'sync' });
        }, message.status === 429 ? Math.max(100, message.retryAfterMs || 1000) : 0);
      }
      notice(message.status === 429
        ? `${message.message} 약 ${Math.max(1, Math.ceil((message.retryAfterMs || 1000) / 1000))}초 뒤 다시 시도하세요.`
        : `${observationOnly ? '지도 갱신' : '입력'} 미반영: ${message.message}`);
    }
  };
  socket.onclose = () => {
    if (profilePending.size) { profilePending.clear(); saveName.disabled = false; syncPalette(); syncSelfAppearance(); notice('프로필을 저장하지 못했습니다.'); }
    visitors.reset();
    browserMeasurements.reset();
    clearTimeout(viewTimer); clearTimeout(recoveryTimer);
    cancelMove(); connection(false); resetComposition(); schedule();
    // Unconfirmed input stays (and stays visible) until the next snapshot
    // says whether it can be resent, replayed or must be dropped.
    refreshLocalCells(); clearTimeout(reconnectTimer);
    // First retry at once; a restarting server is retried briskly.
    const attempt = reconnectAttempts++;
    const delay = attempt === 0 ? 150 : Math.min(restart ? 2000 : 12000, 1000 * 2 ** Math.min(attempt - 1, 4));
    reconnectTimer = setTimeout(connect, delay * (.75 + Math.random() * .5));
  };
  socket.onerror = () => socket.close();
}
window.addEventListener('hashchange', goToHash);
document.addEventListener('visibilitychange', () => { if (document.hidden) { motion.cancel(); center({ immediate: true }); } });
setZoom(1);
// CSS unicode-range selects additional font parts as native text or Canvas
// encounters them. Repaint an idle map when a delayed part becomes available.
document.fonts.addEventListener('loadingdone', () => { glyphBounds.clear(); labelWidths.clear(); fontRevision++; schedule(); });
// An ESM bundle can run before a delayed stylesheet has registered its faces
// (notably in WebKit). Waiting for FontFaceSet alone can resolve with no faces.
function fontStylesheetReady() {
  const link = $('map-font');
  if (link.sheet) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      link.removeEventListener('load', done); link.removeEventListener('error', failed);
      window.removeEventListener('load', done);
      if (link.sheet) resolve(); else reject(new Error('Map font stylesheet is unavailable'));
    };
    const failed = () => { done(); };
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', failed, { once: true });
    window.addEventListener('load', done, { once: true });
    if (document.readyState === 'complete') done();
  });
}
fontStylesheetReady().then(() => document.fonts.load(`18px ${mapFont}`, 'iWM')).then(faces => {
  if (!faces.length) throw new Error('Map font is unavailable');
  fontReady = true;
  connect();
}).catch(() => {
  ongoingNotice = '지도 글꼴을 불러오지 못했습니다. 페이지를 새로고침해 주세요.';
  renderNotice();
});
// Leaving the app is the best moment to take a waiting update; coming back
// (including an iOS home-screen app restored from memory) checks for one.
document.addEventListener('visibilitychange', () => { if (document.hidden) clientUpdate.attempt(); else checkForUpdate(); });
addEventListener('pageshow', event => { if (event.persisted) checkForUpdate(); });
addEventListener('online', checkForUpdate);
setInterval(() => { if (!document.hidden) clientUpdate.attempt(); }, 15_000);
setInterval(() => { if (!document.hidden) checkForUpdate(); }, UPDATE_CHECK_MS);
$('update-button').addEventListener('click', () => clientUpdate.attempt({ force: true }));
// Browser diagnostics. Repaint only invalidates pixels; it cannot change world state.
window.textworld = { repaint: () => { paintDamage.invalidate(); schedule(); }, inspect: () => ({ selfId, update: clientUpdate.state, regionClock: regions?.serverNow(), regionTick: regions?.tick, world, cursor: { ...cursor }, camera: { ...camera }, viewport: visible(), observedView, viewRevision, freshnessMarks: [...freshnessMarks], freshness: freshnessBands, peers: structuredClone([...peers.values()]), cells: [...cells.values()], localCells: [...localCells.values()], connected, pending: pending.size, zoom, composing, preedit, lineStartX: writing.lineStartX, motionActive: motion.active, cameraActive: cameraMotion.active, cursorActive: cursorMotion.active, viewportSettling: viewportFrame !== null, keyboardVisible, keyboardPlacement, paint: lastPaint, things: thingCount, thingSprites: (things.rendered ?? 0) + (things.restored ?? 0), thingsRestored: things.restored ?? 0, cursorVerticalFraction: cursorVerticalFraction(), fontReady, discovery: wayfinding.inspect(), overview: overview.inspect(), visitor: visitors.outline() }) };
if ((typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__) && new URLSearchParams(location.search).get('input-trace') === '1') {
  import('./input-trace.js').then(({ enableInputTrace }) => {
    inputTrace = enableInputTrace({ input, notice, state: () => ({ cursor, composing, pending: pending.size, nativeContext, lead: nativeInput.lead }) });
  }).catch(() => notice('입력 기록 도구를 열 수 없습니다.'));
}
if ((typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__) && new URLSearchParams(location.search).get('keyboard-trace') === '1') {
  import('./keyboard-trace.js').then(({ enableKeyboardTrace }) => {
    enableKeyboardTrace({ input, field: canvas, cursor: $('cursor'), layout: app,
      getAnchor: cursorAnchorY, getPlacement: () => keyboardPlacement, notice });
  }).catch(() => notice('키보드 기록 도구를 열 수 없습니다.'));
}
