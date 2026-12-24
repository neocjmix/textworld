import http from 'node:http';
import { randomUUID, randomInt, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { sampleResources } from '../experiments/playtest/cost.mjs';
import { Scavengers } from './scavengers.js';
import { World, WorldError } from './world.js';
import { gpsToCell } from '../shared/world.js';
import { VIEW_LIMITS } from '../shared/participant-rules.js';
import { Budget, LIMITS, NetworkBudgets, ParticipantPolicy, PolicyError } from './participant-policy.js';
import { Observer, contains, viewRectangle, validateView } from './visibility.js';
import { arrival, inkArrival, replyArrival } from './arrival.js';
import { notePick } from './line-usage.js';
import { SpatialSubscriptions } from './spatial-subscriptions.js';
import { RegionHub } from './regions.js';
import { WIRE_VERSION } from '../shared/wire.js';
import { REGION, encodeSnapshot, encodeBatch, prefixFrame } from '../shared/regions.js';
import { createTurnRunner } from './agent-turns.js';
import { createAgentHTTP } from './agent-http.js';
import { createLivePlaytest } from './live-playtest.js';
import { createGMBot, KOREA } from './gm-bot.js';
import { Measurements, route as measurementRoute, metricStatus } from './measurements.js';
import { dashboardSeries } from './dashboard-metrics.js';
import { UsageSession, USAGE_SAMPLE } from './usage-patterns.js';
import { createGMMCP } from './gm-mcp.js';
import { createMCPAgent } from './mcp-agent.js';
import { expire, EXPIRY_BATCH } from './expiration.js';
import { attachWeathering, weatheringConfig } from './weathering/runtime.js';
import { pruneRecords } from './retention.js';
import { DENSITY } from './density.js';
import { reshapeRegion } from './regional-resize.js';
import { RegionalDensity } from './regional-density.js';
import { TraceIndex, ending, browserInk } from './traces.js';
import { finishedInitials } from './acrostic.js';
import { horizonPackets } from './horizon.js';
import { createOverview, createPresence } from './overview.js';
import { adaptOnline, stopResize } from './resize-online.js';
import { localContinuity } from './local-continuity.js';
import { translateTrail } from '../shared/relocation.js';
import { CorrectionTrail } from './correction.js';
import { CursorInput, remapWriting } from '../shared/cursor-input.js';
import { profileColor, PROFILE_COLORS } from '../shared/profile-colors.js';
import { createStaticAssets } from './static-assets.js';
import { readAssetRelease, retainAssetRelease } from './asset-release.js';
import { supportsMobileMap, ipadProtocol } from '../shared/mobile-access.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const publicWorlds = new WeakMap();
const publicWorld = world => {
  let value = publicWorlds.get(world);
  if (!value || value.epoch !== world.epoch || value.width !== world.width || value.height !== world.height) {
    value = Object.freeze({ width: world.width, height: world.height, epoch: world.epoch, textLayout: 2,
      ...(world.geography?.length ? { geography:world.geography,projection:world.projection??2 } : {}) });
    publicWorlds.set(world, value);
  }
  return value;
};
const errorRecord = error => ({ code: error.code || 'BAD_MESSAGE',
  message: error instanceof WorldError || error instanceof PolicyError || error.status ? error.message : '요청을 처리하지 못했습니다.',
  status: error.status || (error instanceof WorldError || error instanceof SyntaxError ? 400 : 500),
  ...(error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}) });

/** Only enable the documented edge header when all public traffic uses Railway. */
export function networkKey(req, trustProxy = false) {
  const real = req.headers['x-real-ip'];
  let address = trustProxy === 'railway' && typeof real === 'string' && isIP(real) ? real : req.socket.remoteAddress || 'unknown';
  if (/^::ffff:/i.test(address) && isIP(address.slice(7)) === 4) address = address.slice(7);
  // IPv6 privacy-address rotation within a normal /64 must not reset a budget.
  if (isIP(address) === 6) {
    const expanded = new URL(`http://[${address.split('%')[0]}]/`).hostname.slice(1, -1);
    const [left, right = ''] = expanded.split('::');
    const a = left ? left.split(':') : [], b = right ? right.split(':') : [];
    address = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4).map(s => s.padStart(4, '0')).join(':') + '::/64';
  }
  return address;
}

export function createTextworld({ storagePath = process.env.TEXTWORLD_DB || resolve(root, 'data/world.sqlite'),
  staticRelease = null, compression = false, compressionThreshold = 1024,
  now = Date.now, policyNow = () => performance.now(), maxParticipants = 2000,
  actionRate = 240, actionBurst = 192, resumeGraceMs = 20_000,
  metricsPath, metricsToken = process.env.TEXTWORLD_METRICS_TOKEN || '', metricsEnabled = true,
  trustProxy = process.env.TEXTWORLD_TRUST_PROXY || (process.env.RAILWAY_ENVIRONMENT_ID ? 'railway' : false),
  identifyNetwork = req => networkKey(req, trustProxy),
  agentTestToken = process.env.TEXTWORLD_AGENT_TEST_TOKEN || '',
  playtestToken = process.env.TEXTWORLD_PLAYTEST_TOKEN || '', playtestDirectory = resolve(dirname(storagePath), 'playtests'),
  observationFixture = null,
  gmIssuer = 'https://' + (process.env.RAILWAY_PUBLIC_DOMAIN || 'textworld-production-987c.up.railway.app'),
  gmToken = process.env.TEXTWORLD_GM_TOKEN || '', gmRandom, visitorRandom, visitorsEnabled = process.env.TEXTWORLD_VISITORS !== 'off', weathering: weathering_config } = {}) {
  if (!Number.isSafeInteger(maxParticipants) || maxParticipants < 1) throw new RangeError('Invalid participant capacity');
  if (!Number.isSafeInteger(compressionThreshold) || compressionThreshold < 1024) throw new RangeError('Invalid compression threshold');
  if (!Number.isSafeInteger(actionRate) || actionRate < 1 || !Number.isSafeInteger(actionBurst) || actionBurst < 1) throw new RangeError('Invalid world action budget');
  const world = new World({ storagePath, now,
    // A brand-new world starts at the floor instead of growing into it.
    width: Math.max(128, DENSITY.minWidth), height: Math.max(64, DENSITY.minHeight) });
  const serveStatic = createStaticAssets(root, { release: staticRelease });
  world.storagePath = storagePath;
  const outbound = { publicHttpBytes: 0, publicWebSocketBytes: 0 };
  const playtestResources = () => sampleResources(outbound);
  const live = playtestToken ? createLivePlaytest({
    token: playtestToken, directory: playtestDirectory, upgrade: (...args) => server.emit('upgrade', ...args),
    sampleResources: playtestResources,
    sampleWorld: () => ({ ...publicWorld(world), occupiedCells: world.ink, connections: wss.clients.size }),
  }) : null;
  const measurements = new Measurements({path:metricsPath || (storagePath === ':memory:' ? ':memory:' : storagePath + '.metrics.sqlite'),enabled:metricsEnabled});
  // World laws 3.1: event weathering, observed from outside the engine.
  // The legacy invisible bite must not run alongside witnessed meals.
  const weather = weathering_config ?? weatheringConfig();
  const weathering = attachWeathering(world, { config: {...weather,profile:{...weather.profile,forageEvery:0}},
    publishCells: cells => hub.cells(cells), record: (name, value) => measurements.record(name, value) });
  const traces = new TraceIndex(world);
  const regional = DENSITY.minWidth >= 4096 && process.env.TEXTWORLD_REGIONAL !== 'off'
    ? new RegionalDensity(world, {}, traces) : null;
  const commit = world.commit.bind(world);
  // Every committed change reaches the region hub, whatever path produced it.
  world.commit = (...args) => {const started=performance.now();try {const result=commit(...args);hub.cells(result.cells);traces.changed(result.cells);regional?.ink.changed(result.cells);measurements.record('commit.count');measurements.record('commit.cells',result.cells.length);return result;}finally {measurements.record('commit.ms',performance.now()-started);}};
  const resizeWorld=world.resize.bind(world);
  world.resize=(width,height,participants=peers(),options)=>{
    const started=performance.now();
    try {
      const before = new Map([...actors].map(actor => [actor, { peer: { ...actor.peer }, requested: actor.observer.view,
        view: viewRectangle(world, actor.peer, actor.observer.view) }]));
      const result=resizeWorld(width,height,[...new Set([...participants,...peers()])],options);
      if(result.changed){
        options?.regionalIndexes?.publish();
        if(traces.epoch!==world.epoch) traces.reset();
        if(regional && regional.ink.epoch!==world.epoch) regional.ink.reset();
        gm?.remap(result);
        measurements.record('topology.changed');measurements.record('topology.lost_text_cells',result.lostTextCells);measurements.record('topology.broken_adjacencies',result.brokenAdjacencies);measurements.record('topology.destroyed_cells',result.destroyedCells);measurements.record('topology.surviving_cells',result.survivingCells);
        const relocations = new Map();
        for(const actor of actors){
          const relocation = localContinuity(before.get(actor), actor.peer, result, actor.policy, actor.writing);
          if (relocation) {
            // HTTP/MCP retain the old baseline until their next read returns a
            // reset; WebSockets receive a fresh region snapshot below.
            relocations.set(actor, relocation); measurements.record('topology.local_preserved');
          } else { measurements.record('topology.local_reset'); }
          const oldCursor = before.get(actor).peer;
          actor.policy.remap(result, oldCursor);
          remapWriting(actor.writing, oldCursor, actor.peer, result);
          actor.input.cursor = { x: actor.peer.x, y: actor.peer.y };
          actor.pickedStart = undefined;
          actor.input.native.remap(result, actor.peer, (x,y) => world.spanAt(x,y));
          actor.input.nativeBase = relocation ? translateTrail(actor.input.nativeBase, relocation) : [];
        }
        for (const actor of actors) spatial.update(actor);
        for (const [socket,actor] of clients) scopedUpdate(socket,actor,{snapshot:true,reason:'density-resize',resize:{ ...result, relocation:relocations.get(actor) }});
        notify();
      }
      return result;
    } finally {measurements.record('topology.ms',performance.now()-started);}
  };
  const clients = new Map(), actors = new Set(), listeners = new Map();
  const spatial = new SpatialSubscriptions(world);
  const networks = new NetworkBudgets({ now: policyNow });
  // Bound synchronous fanout before accepting a mutation; readers and already
  // committed views continue. Movement is a public change with an audience too.
  const worldActions = new Budget({rate:actionRate, capacity:actionBurst, now:policyNow});
  // Browsers receive shared region frames, so the per-action cost no longer
  // grows with the crowd: only per-observer audiences (HTTP/MCP agents) are
  // counted, and an action without such an audience costs 1/70 of a unit.
  const minimumWeight = 1 / 70;
  const admitAction = (units = 1, point, previous, affected, background = false) => {
    const audience = point ? spatial.candidateCount(point, previous, affected) : 0;
    const weight = Math.max(minimumWeight, audience / 70);
    try {
      if (background) worldActions.check(units * weight + actionBurst / 4);
      worldActions.spend(units * weight);
    }
    catch (error) {
      if (error.status !== 429) throw error;
      measurements.record('overload.actions');
      measurements.record('overload.refused_candidates', audience);
      throw new PolicyError('WORLD_BUSY', '입력이 몰리고 있습니다. 잠시 뒤 다시 시도하세요.',
        {status:429, retryAfterMs:Math.max(250, error.retryAfterMs)});
    }
    measurements.record('overload.admitted_candidates', audience);
  };
  let closing = false, population=0,lastPopulationAt=performance.now();
  // A browser whose link broke (no close frame) gets its participant back for
  // a short grace period: same cursor, input stream and duplicate receipts.
  const resumable = new Map();
  const clientBuild = { build: staticRelease?.id ?? null, wire: WIRE_VERSION };
  const updatePopulation=()=>{const time=performance.now();measurements.record('activity.peer_ms',(time-lastPopulationAt)*population);population=actors.size;lastPopulationAt=time;};
  const limits = { ...LIMITS, view: VIEW_LIMITS, turn: { maxActions: 16, maxGraphemes: 256, maxUtf16: 4096,
    maxDurationMs: 30000, typingPerSecond: 10, movementPerSecond: 160 }, sessionIdleMs: 120000, maxWaitMs: 25000 };
  const peers = () => [...actors].filter(actor => !actor.closed).map(actor => actor.peer);
  const visitors = () => [...actors].filter(a => !a.closed && !a.detached && a.source==='public_ws').map(a=>a.peer);
  const overview = createOverview({ world, peers:visitors, now });
  // People on the public map only: bots (GM, agents, playtests) are not company.
  const presenceSummary = createPresence({ world, peers:visitors, now });
  const wireCounters = new WeakMap();
  function sampleWire(socket) {
    const counter = wireCounters.get(socket);
    if (!counter) return;
    const written = counter.stream.bytesWritten;
    const bytes = Math.max(0, written - counter.written);
    counter.written = written;
    if (!bytes) return;
    measurements.record('ws.wire_tx_bytes', bytes);
    if (socket.textworldPublicListener) outbound.publicWebSocketBytes += bytes;
    else measurements.record('ws.playtest_wire_tx_bytes', bytes);
  }
  // Every outbound WebSocket message: JSON text (acks, errors, lists) or one
  // binary region message (a snapshot or one tick's frames).
  function writeEncoded(socket, data, binary = typeof data !== 'string') {
    if (socket.readyState !== WebSocket.OPEN) return false;
    const bytes = binary ? data.length : Buffer.byteLength(data);
    if (socket.bufferedAmount && socket.bufferedAmount + bytes > 2 * 1024 * 1024) {
      measurements.record('ws.slow_disconnects');
      socket.close(1013, 'Slow client; reconnect for current view');
      const deadline = setTimeout(() => socket.terminate(), 1500);
      deadline.unref();
      socket.once('close', () => clearTimeout(deadline));
      return false;
    }
    if (!socket.textworldPublicListener) measurements.record('ws.playtest_tx_bytes', bytes);
    measurements.record('ws.tx_bytes', bytes);
    socket.send(data, { binary }, () => sampleWire(socket));
    return true;
  }
  const writeFrames = (socket, data) => writeEncoded(socket, data, true);
  const hub = new RegionHub({ world, write: writeFrames,
    members: () => [...actors].filter(actor => !actor.closed).map(actor => actor.peer),
    rectangleOf: actor => viewRectangle(world, actor.peer, actor.observer.view),
    record: (name, value) => measurements.record(name, value) });
  const regionSubscribe = (socket, actor) => {
    const result = hub.subscribe(socket, actor, { charge: cost => actor.policy.acceptObservation(cost) });
    if (!result.changed) return;
    writeEncoded(socket, JSON.stringify(['tw3', 'u', world.epoch, result.list,
      [result.rect.x, result.rect.y, result.rect.cols, result.rect.rows]]));
    if (result.added.length) writeFrames(socket, encodeBatch(result.added.map(index => prefixFrame(hub.snapshot(index)))));
  };
  const regionSnapshot = (socket, actor, extra = {}) => {
    hub.ensureEpoch();
    hub.unsubscribe(socket);
    const result = hub.subscribe(socket, actor, { charge: cost => actor.policy.acceptObservation(cost) });
    actor.input.cursor = { x: actor.peer.x, y: actor.peer.y };
    const inputState = actor.input.snapshot();
    measurements.record('input.snapshot_bytes', Buffer.byteLength(JSON.stringify(inputState)));
    const { relocation, ...resize } = extra.resize || {};
    const head = { type: 'snapshot', world: publicWorld(world), selfId: actor.peer.id,
      view: result.rect, viewRevision: hub.tickNo, limits, input: { sequence: actor.inputSequence, state: inputState },
      ...(actor.resume ? { resume: actor.resume } : {}), client: clientBuild,
      ...(extra.reason ? { reason: extra.reason } : {}), ...(extra.resize ? { resize: { ...resize, relocation } } : {}),
      regions: { cols: REGION.cols, rows: REGION.rows, list: result.list, now: world.now(),
        ...(weathering.active ? { backstopMs: weathering.config.backstopMs } : {}) } };
    writeFrames(socket, encodeSnapshot(head, result.list.map(index => hub.snapshot(index))));
    actor.lastSnapshotEpoch = world.epoch;
    actor.lastHorizon = null;
  };
  const send = (socket, message) => {
    if (message.type === 'error') measurements.record(message.status === 429 ? 'ws.error_429' : 'ws.error_other');
    return writeEncoded(socket, JSON.stringify(message));
  };
  const notify = () => { for (const listener of listeners.values()) listener(); };
  // A browser's view is its set of region chunks: a snapshot on (re)entry,
  // otherwise only the subscription follows its cursor and view size.
  const scopedUpdate = (socket, actor, { snapshot = false, ...extra } = {}) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      if (snapshot || actor.retry) { clearTimeout(actor.retry); actor.retry = null; regionSnapshot(socket, actor, extra); }
      else regionSubscribe(socket, actor);
    } catch (error) {
      if (!actor.retry) {
        send(socket, { type: 'error', ...errorRecord(error), requestType: 'view', cursor: { x: actor.peer.x, y: actor.peer.y } });
        if (error.status === 429) actor.retry = setTimeout(() => {
          actor.retry = null;
          if (!actor.closed) scopedUpdate(socket, actor, { snapshot: true, reason: 'observation-retry' });
        }, Math.max(1, error.retryAfterMs));
      }
    }
  };
  const dispatch = (actor, cells, acknowledge, onlyIfMoved = false) => {
    const previous = actor && spatial.update(actor);
    if (closing) return;
    if (onlyIfMoved && !cells.length && previous?.x === actor.peer.x && previous.y === actor.peer.y) {
      acknowledge?.();
      return;
    }
    const started = performance.now();
    let recipients = 0;
    if (actor) hub.peer(actor.peer, actor.closed);
    if (actor?.socket && !actor.closed) scopedUpdate(actor.socket, actor);
    // The author's revision covers its own confirmed input. A slow spectator
    // or a legacy client requiring a full read must not delay this ACK.
    acknowledge?.();
    const interested = new Set();
    if (previous) spatial.collect(previous, interested);
    if (actor && !actor.closed) spatial.collect(actor.peer, interested);
    for (const cell of cells) spatial.collect(cell, interested);
    if (actor?.socket) interested.delete(actor);
    // Browsers receive region frames on the next tick; agents are woken.
    for (const observer of interested) {
      const listener = listeners.get(observer);
      if (listener) { listener(); recipients++; }
    }
    measurements.record('presence.ms', performance.now() - started);
    measurements.record('presence.recipients', recipients);
  };
  const setProfile = (actor, value, { charge = true } = {}) => {
    const { name, palette } = value;
    if (typeof name !== 'string' || !name.trim() || name.length > 24 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name)) {
      throw new PolicyError('BAD_NAME', '이름은 1~24자로 입력해 주세요.');
    }
    if (palette !== undefined && !profileColor(palette)) throw new PolicyError('BAD_COLOR', '팔레트에서 색상을 선택해 주세요.');
    if (charge) actor.policy.charge('other', [actor.policy.move, actor.network?.move], 1, () => admitAction(1, actor.peer, actor.peer));
    if (palette !== undefined && actor.palette !== palette) {
      actor.peer.color = world.setAuthorPalette(actor.peer.id, palette);
      actor.palette = palette;
    }
    actor.peer.name = name.trim();
  };
  const presence = actor => dispatch(actor, []);
  const updateProfile = (actor, value) => {
    if (actor.nextProfileAt > policyNow()) throw new PolicyError('RATE_LIMITED', '프로필 변경이 너무 빠릅니다.', { status:429, retryAfterMs:Math.max(1,Math.ceil(actor.nextProfileAt-policyNow())) });
    setProfile(actor, value);
    actor.nextProfileAt = policyNow() + 1000;
    presence(actor);
  };
  const movement = actor => dispatch(actor, [], undefined, true);
  const publish = (result, actor) => { if (!result.duplicate) dispatch(actor, result.cells); };
  const jump = actor => {
    actor.policy.acceptJump();
    hub.jump(actor.peer);
    measurements.record('activity.jump');
  };
  const scavengers = visitorsEnabled ? new Scavengers(world, { send, publish, random:visitorRandom,
    record:(name,value)=>measurements.record(name,value) }) : null;
  const runner = createTurnRunner({ world, publish, presence:movement, now: policyNow, jump });
  const runTurn=runner.run.bind(runner);runner.run=async(...args)=>{const started=performance.now();try{const result=await runTurn(...args);measurements.record('turn.'+result.status);measurements.record('turn.steps',result.completedSteps);return result;}catch(error){measurements.record('turn.error');throw error;}finally{measurements.record('turn.ms',performance.now()-started);}};
  const beginUsage = (actor, source) => {
    if (measurements.enabled) actor.policy.usage = new UsageSession(measurements, source);
  };
  const createActor = (req, { name, view, position, palette: requestedPalette } = {}, source = 'agent_api', regions = false) => {
    const acceptedView = validateView(view);
    if (requestedPalette !== undefined && !profileColor(requestedPalette)) throw new PolicyError('BAD_COLOR', '팔레트에서 색상을 선택해 주세요.');
    // A client sees a completed close handshake before the server's TCP
    // 'close' event can run. At capacity, reclaim only seats from sockets
    // that actually sent a close frame. A broken link keeps its resume grace.
    if (actors.size >= maxParticipants) for (const [socket,leaving] of clients) {
      if (socket.readyState !== WebSocket.CLOSING || socket._closeFrameReceived !== true ||
          leaving.closed || leaving.socket !== socket || leaving.draining) continue;
      removeActor(leaving);
      break;
    }
    if (actors.size >= maxParticipants) {
      measurements.record('admission.full');
      measurements.record('usage.' + source + '.join_full');
      throw new PolicyError('WORLD_FULL', '현재 세계가 만원입니다. 잠시 뒤 다시 접속해 주세요.', { status: 503, retryAfterMs: 5000 });
    }
    let network;
    try { network = networks.acquire(live?.network(req) ?? identifyNetwork(req)); }
    catch (error) {
      if (error.status === 429) measurements.record('usage.' + source + '.join_limited');
      throw error;
    }
    const palette = requestedPalette ?? randomInt(PROFILE_COLORS.length);
    const color = palette;
    const peer = { id: randomUUID(), name: typeof name === 'string' ? name.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 24) : '',
      // The shared fallback is the centre of the original chart. The middle
      // of a non-uniformly expanded rectangle can be several screens away.
      color, ...(source==='public_ws' ? gpsToCell(0,0,world) :
        {x:Math.floor(world.width/2),y:Math.floor(world.height/2)}) };
    world.reserveAuthor(peer.id, color);
    peer.name ||= `여행자 ${actors.size + 1}`;
    const actor = { peer, network, palette, source, closed: false, hello: false, alive: true, lastSnapshotEpoch: null, regions };
    actor.policy = new ParticipantPolicy({ world, peer, now: policyNow, network, admitAction: source==='gm' ? (units,point,prev,affected)=>admitAction(units,point,prev,affected,true) : admitAction,
      isVisible: (x, y) => {
        const rectangle = viewRectangle(world, peer, actor.observer.view);
        return contains(rectangle, x, y, world)
          || world.spanAt(x, y).some(cell => contains(rectangle, cell.x, cell.y, world));
      } });
    if (source === 'public_ws') actor.policy.corrections = new CorrectionTrail(world);
    actor.observer = new Observer({ world, peer, view: acceptedView, charge: cost => actor.policy.acceptObservation(cost) });
    const readObservation=actor.observer.read.bind(actor.observer);
    actor.observer.read=(...args)=>{const started=performance.now();try{const result=readObservation(...args);measurements.record('observer.ink_density',actor.observer.density);measurements.record('observer.cells',result.cells.length);measurements.record('observer.marks',result.marks.length);measurements.record('observer.changed',Number(result.reset||result.cells.length>0||result.forget.length>0));return result;}finally{measurements.record('observer.ms',performance.now()-started);measurements.record('observer.cols',Math.min(world.width,actor.observer.view.cols));measurements.record('observer.rows',Math.min(world.height,actor.observer.view.rows));measurements.record('observer.area',Math.min(world.width,actor.observer.view.cols)*Math.min(world.height,actor.observer.view.rows));}};
    try {
      if (position !== undefined) {
        if (!position || typeof position !== 'object' || Array.isArray(position)) throw new PolicyError('BAD_POSITION', '셀 좌표가 필요합니다.');
        actor.policy.acceptMove({ ...position, epoch: world.epoch });
      }
      actor.input = new CursorInput(peer);
      actor.writing = actor.input.writing;
      actor.inputSequence = 0;
      actors.add(actor);
      spatial.update(actor);
      updatePopulation();
      measurements.record('activity.session_created');
      return actor;
    } catch (error) { world.releaseAuthor(peer.id); networks.release(network); throw error; }
  };
  const removeActor = actor => {
    if (actor.closed) return;
    actor.policy.usage?.sample(actor.observer.last, true, actor.horizon);
    scavengers?.drop(actor);
    actor.closed = true; clearTimeout(actor.retry); clearTimeout(actor.detachTimer); runner.cancel(actor);
    if (actor.resume) resumable.delete(actor.resume);
    actors.delete(actor);
    actor.policy.corrections?.reset();
    world.releaseAuthor(actor.peer.id);
    updatePopulation();
    measurements.record('activity.session_closed');
    networks.release(actor.network);
    presence(actor);
  };
  const agentHTTP = createAgentHTTP({ world, testToken: agentTestToken, createActor: (req, options) => {
    const actor = createActor(req, options); queueMicrotask(() => { if (!actor.closed) presence(actor); }); return actor;
  }, sessionReady: actor => beginUsage(actor, 'agent_api'), removeActor,
  peers: actor => spatial.peersFor(actor), runner, limits, updateProfile, subscribe: (listener, actor) => {
    listeners.set(actor, listener);
    return () => listeners.delete(actor);
  } });
  const gm = gmToken ? createGMBot({ token: gmToken, random: gmRandom, world, runner, publish, territory: KOREA,
    peers: actor => spatial.peersFor(actor), removeActor, presence, summons:scavengers?.summons,
    issuePractice:scavengers && (()=>scavengers.issuePractice()),
    visitors: () => [...clients.values()].filter(a=>a.horizon && !a.detached && !a.closed && !a.draining),
    onInvitation: () => measurements.record('activity.invitation'),
    createActor: (name, position) => { const actor = createActor({ headers: {}, socket: { remoteAddress: '127.0.0.1' } },
      { name, position, view: { cols: 48, rows: 20 } }, 'gm'); weathering.automaticAuthors.add(actor.peer.id); presence(actor); return actor; } }) : null;
  const gmMCP = gm && createGMMCP({gm,token:gmToken,db:world.db,issuer:gmIssuer,
    charge:req=>networks.get(identifyNetwork(req)).request.spend()});
  const mcp = createMCPAgent({ agentHTTP,
    acceptRequest: req => networks.get(identifyNetwork(req)).request.spend() });
  const json = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  const deployedOrigin = process.env.RAILWAY_PUBLIC_DOMAIN ? new URL(gmIssuer).origin : null;
  const sameBrowserOrigin = req => req.headers.origin === undefined ||
    req.headers.origin === (deployedOrigin || ((req.socket.encrypted ? 'https://' : 'http://') + req.headers.host));
  const socketOrigin = deployedOrigin ? ' ' + deployedOrigin.replace(/^http/,'ws') : '';
  const pagePolicy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'" +
    socketOrigin + "; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'";
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy',pagePolicy);
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    const started=performance.now(),route=measurementRoute(req.url.split('?')[0]);let bytes=0;
    const length=(chunk,encoding)=>typeof chunk==='string'?Buffer.byteLength(chunk,typeof encoding==='string'?encoding:'utf8'):Buffer.isBuffer(chunk)||ArrayBuffer.isView(chunk)?chunk.byteLength:0;
    const write=res.write,end=res.end;
    const count = (chunk, encoding) => {
      const size = length(chunk, encoding);
      bytes += size;
      outbound.publicHttpBytes += size;
    };
    res.write=function(chunk,...args){count(chunk,args[0]);return write.call(this,chunk,...args);};
    res.end=function(chunk,...args){count(chunk,args[0]);return end.call(this,chunk,...args);};
    let accounted=false;const account=()=>{if(accounted)return;accounted=true;measurements.record(`http.${route}.ms`,performance.now()-started);measurements.record(`http.${route}.tx_bytes`,bytes);measurements.record(`http.${route}.status_${metricStatus(res.statusCode)}`);if(!res.writableFinished)measurements.record(`http.${route}.aborted`);const rx=Number(req.headers['content-length']);if(Number.isSafeInteger(rx)&&rx>=0)measurements.record(`http.${route}.declared_rx_bytes`,rx);};
    res.once('finish',account);res.once('close',account);
    try {
      const url = new URL(req.url, 'http://textworld.local');
      if ((url.pathname.startsWith('/gm/') || url.pathname.startsWith('/.well-known/')) &&
        gmMCP && await gmMCP.handle(req,res,url,json)) return;
      if (url.pathname === '/api/gm') {
        if (!sameBrowserOrigin(req)) return json(res,403,{error:'Origin rejected'});
        if (!gm) return json(res, 404, { error: 'Not found' });
        return await gm.handle(req, res, json);
      }
      if (url.pathname === '/api/playtest') {
        if (!live) return json(res, 404, { error: 'Not found' });
        return await live.handle(req, res, url, json);
      }
      if (url.pathname === '/playtest' && ['GET', 'HEAD'].includes(req.method)) {
        const point = live?.position() ?? { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) };
        res.writeHead(302, { Location: '/#x=' + point.x + '&y=' + point.y, 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (url.pathname === '/api/metrics') {
        const actual=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+metricsToken);
        if(!metricsToken||actual.length!==expected.length||!timingSafeEqual(actual,expected))return json(res,404,{error:'Not found'});
        if(req.method!=='GET')return json(res,405,{error:'GET required'});
        if (url.searchParams.get('format') === 'dashboard') {
          const since = url.searchParams.get('since'), before = url.searchParams.get('before');
          if (![since, before].every(v => v && /^\d{1,15}$/.test(v)) || Number(since) > Number(before)) {
            return json(res, 400, { error: 'Expected an ordered range of epoch milliseconds' });
          }
          if (!measurements.enabled) return json(res, 503, { error: 'Measurement storage unavailable' });
          const series = await dashboardSeries(measurements.db, Number(since), Number(before),
            { cancelled: () => res.destroyed });
          if (!res.destroyed) json(res, 200, series);
          return;
        }
        const period=Number(url.searchParams.get('period')||3600),since=Number(url.searchParams.get('since')||0),limit=Number(url.searchParams.get('limit')||2000),before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
        if(![60,3600,86400].includes(period)||!Number.isFinite(since)||!Number.isFinite(before)||!Number.isSafeInteger(limit)||limit<1)return json(res,400,{error:'Bad query'});
        let after;
        if (url.searchParams.has('after')) {
          try { after = JSON.parse(url.searchParams.get('after')); } catch { return json(res,400,{error:'Bad cursor'}); }
          if (!Array.isArray(after) || after.length !== 3 || !Number.isSafeInteger(after[0]) ||
            !after.slice(1).every(value => typeof value === 'string' && value.length <= 256)) return json(res,400,{error:'Bad cursor'});
        }
        const rows = measurements.read({period,since,before,limit,after});
        const last = rows.at(-1);
        const next = rows.length === Math.min(limit,5000) ? [last.bucket,last.revision,last.metric] : null;
        return json(res,200,{schema:1,builds:measurements.builds(),runtime:measurements.runtime,revision:measurements.revision,enabled:measurements.enabled,failures:measurements.failures,rows,next});
      }
      if (await mcp.handle(req, res, url)) return;
      if (await agentHTTP.handle(req, res, url)) return;

      if (url.pathname === '/api/overview') {
        if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET required' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : overview.body());
      }
      if (url.pathname === '/api/presence') {
        if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET required' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : presenceSummary.body());
      }
      if (url.pathname === '/version') return json(res, 200, clientBuild);
      if (url.pathname === '/health') return json(res, 200, { ok: true, world: publicWorld(world), peers: actors.size, capacity: maxParticipants,
        playtest: live?.state ?? 'disabled', revision: process.env.RAILWAY_GIT_COMMIT_SHA || null });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Unsupported method' });
      await serveStatic(req, res, url.pathname);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return json(res, 404, { error: 'Not found' });
      const record = errorRecord(error);
      if (record.retryAfterMs) res.setHeader('Retry-After', Math.max(1, Math.ceil(record.retryAfterMs / 1000)));
      json(res, record.status, { error: record });
    }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536,
    perMessageDeflate: compression ? { serverNoContextTakeover: true, clientNoContextTakeover: true,
      serverMaxWindowBits: 11, concurrencyLimit: 4, threshold: compressionThreshold,
      zlibDeflateOptions: { level: 1, memLevel: 4 } } : false });
  const field=observationFixture;
  server.on('upgrade', (req, socket, head) => {
    let actor;
    try {
      const pathname=new URL(req.url, 'http://textworld.local').pathname;
      if (!sameBrowserOrigin(req)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
      const publicListener = req.socket.localPort === server.address()?.port;
      if (pathname==='/field-watch' && publicListener && field)return field.upgrade(req,socket,head);
      if (pathname!=='/ws') return socket.destroy();
      if (publicListener && req.headers.origin && !supportsMobileMap(req.headers['user-agent'] || '',
        req.headers['sec-ch-ua-mobile'] === '?1', req.headers['sec-websocket-protocol'] === ipadProtocol)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      const token = new URL(req.url, 'http://textworld.local').searchParams.get('resume');
      const previous = token && resumable.get(token);
      const resumed = previous && !previous.closed ? previous : null;
      actor = resumed || createActor(req, undefined, publicListener ? 'public_ws' : 'playtest', true);
      if (!resumed) { actor.resume = randomUUID(); resumable.set(actor.resume, actor); }
      let transferred = false;
      socket.once('close', () => { if (!transferred && !resumed) removeActor(actor); });
      wss.handleUpgrade(req, socket, head, ws => {
        transferred = true;
        if (resumed) {
          if (actor.closed) return ws.terminate();
          clearTimeout(actor.detachTimer); actor.detached = false; actor.alive = true;
          const old = actor.socket;
          if (old) { scavengers?.drop(actor); old.textworldReplaced = true; clients.delete(old); hub.unsubscribe(old); old.terminate(); }
          ws.textworldResumed = true;
          measurements.record('activity.session_resumed');
        }
        // The private runner connects through a different listener, even on localhost.
        ws.textworldPublicListener = publicListener;
        wss.emit('connection', ws, actor);
      });
    } catch (error) {
      if (actor) removeActor(actor);
      const status = error.status || 400;
      socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\n${error.retryAfterMs ? `Retry-After: ${Math.max(1, Math.ceil(error.retryAfterMs / 1000))}\r\n` : ''}Content-Length: 0\r\n\r\n`);
    }
  });
  wss.on('connection', (socket, actor) => {
    wireCounters.set(socket, { stream: socket._socket, written: socket._socket.bytesWritten });
    socket.once('close', () => sampleWire(socket));
    const { peer, policy } = actor;
    if (!socket.textworldResumed) beginUsage(actor, socket.textworldPublicListener ? 'public_ws' : 'playtest');
    actor.socket = socket;
    clients.set(socket, actor);
    // The first snapshot already contains this participant's own cursor.
    spatial.update(actor); hub.peer(actor.peer);
    scopedUpdate(socket, actor, { snapshot: true });
    presence(actor);
    socket.on('pong', () => { actor.alive = true; });
    socket.on('message', raw => {
      let message, newInput = false;
      // After `closing` the browser replays anything later on the next server.
      if (actor.closed || actor.draining || socket.textworldReplaced) return;
      measurements.record('ws.rx_bytes',raw.length);
      try {
        try { message = JSON.parse(raw.toString()); }
        catch (error) { policy.acceptRequest(); throw error; }
        // Request throttling also consumes a valid stream ordinal, so a 429
        // cannot create a permanent hole in subsequent input sequences.
        newInput = message?.type === 'input' && Number.isSafeInteger(message.sequence) && message.sequence === actor.inputSequence + 1;
        // A tap can qualify only its next input, including failed attempts.
        const pickedStart = actor.pickedStart;
        if (newInput) {
          actor.inputSequence = message.sequence;
          actor.pickedStart = undefined;
        }
        policy.acceptRequest({ message });
        if (!message || typeof message !== 'object' || Array.isArray(message)) throw new WorldError('BAD_MESSAGE', '잘못된 요청입니다.');
        const mode = message.type === 'input' ? 'cursor'
          : ['move','write','erase'].includes(message.type) || message.type === 'hello' && (message.x !== undefined || message.y !== undefined) ? 'coordinates' : null;
        if (mode) {
          if (actor.inputMode && actor.inputMode !== mode) throw new PolicyError('INPUT_MODE_CONFLICT', '한 연결에서 입력 프로토콜을 혼합할 수 없습니다.', { status: 409 });
          actor.inputMode = mode;
        }
        if (message.type === 'hello') {
          if (actor.hello) return;
          actor.hello = true;
          actor.horizon = message.horizon === true && actor.source === 'public_ws';
          if (message.wireVersion !== undefined && message.wireVersion !== WIRE_VERSION) throw new PolicyError('CLIENT_UPDATE_REQUIRED', '새로고침해 주세요.', {status:409});
          const view = message.view && validateView(message.view);
          if (message.x !== undefined || message.y !== undefined) policy.acceptMove({ x: message.x, y: message.y, epoch: world.epoch });
          if (view) actor.observer.setView(view);
          if (typeof message.name === 'string' && message.name.trim()) {
            const name = message.name.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 24) || peer.name;
            if (message.palette !== undefined) setProfile(actor, { name, palette: message.palette }, { charge: false });
            else peer.name = name;
          }
          presence(actor);
        } else if (message.type === 'profile') {
          if (typeof message.id !== 'string' || message.id.length > 64 || !message.id || Object.keys(message).some(key => !['type', 'id', 'name', 'palette'].includes(key))) throw new PolicyError('BAD_PROFILE', '프로필 입력을 확인해 주세요.');
          // Swatches share the movement budget, not the one-second rename cooldown.
          if (message.name === undefined && message.palette !== undefined) {
            setProfile(actor, { name: peer.name, palette: message.palette });
            presence(actor);
          } else updateProfile(actor, message);
          send(socket, { type: 'profile-ack', id: message.id, name: peer.name, palette: actor.palette ?? null });
        } else if (message.type === 'sight' || message.type === 'witness') {
          scavengers?.receive(actor,message);
        } else if (message.type === 'telemetry') {
          try {measurements.mergeClient(message,actor);} catch {measurements.record('telemetry.rejected');}
        } else if (message.type === 'input') {
          if (!Number.isSafeInteger(message.sequence) || message.sequence < 1 || message.sequence > actor.inputSequence) {
            throw new PolicyError('BAD_SEQUENCE', '입력 순서를 확인할 수 없습니다.', { status: 409 });
          }
          if (!newInput) {
            send(socket, { type: 'ack', id: message.id, inputSequence: message.sequence, duplicate: true }); return;
          }
          // Every attempt consumes its place in the ordered stream, including
          // a 429. A retry cannot later execute an already refused intention.
          actor.input.cursor = { x: peer.x, y: peer.y };
          let plan;
          const plannedAt = performance.now();
          try { plan = actor.input.plan(message.action, world, world.cells); }
          catch { throw new PolicyError('BAD_INPUT', '네이티브 입력 범위를 확인할 수 없습니다.'); }
          measurements.record('input.plan_ms', performance.now() - plannedAt);
          const landing = actor.source === 'public_ws' && actor.hello && message.sequence === 1 && message.action.kind === 'goto';
          let placement, picked;
          const reply=actor.horizon && message.epoch===world.epoch && message.action.kind==='move' &&
            message.action.newOrigin===true && message.action.reply;
          const ink=actor.source==='public_ws' && actor.horizon && message.epoch===world.epoch &&
            message.action.kind==='goto' && !message.action.nearby && typeof message.action.ink==='string';
          if (landing && message.action.nearby===true || reply || ink) {
            const at=plan.next.cursor;
            const clear=ink ? inkArrival(world,at,message.action.ink,traces) : reply
              ? replyArrival(world,at,reply,spatial.nearArrival(at,actor,11),hub.subs.get(socket)?.chunks,version=>{ picked=version; })
              : arrival(world,at,spatial.nearArrival(at,actor));
            if (clear!==at) {
              plan=actor.input.plan({kind:'goto',...clear},world,world.cells);
              placement=plan.next.snapshot();
            }
          }
          const channel = actor.source === 'public_ws' ? 'input' : 'play';
          const result = policy.acceptCursorPlan(plan, `${peer.id}:${channel}:${message.sequence}`, { landing });
          if (actor.horizon && policy.usage && message.epoch===world.epoch) {
            if (pickedStart!==undefined) notePick(world,pickedStart,actor.input.cursor,peer.id,result.cells,policy.usage.picks);
            actor.pickedStart=picked;
          }
          actor.input.restore(plan.next.snapshot());
          if (actor.horizon) {
            actor.settledAt = world.now();
            if (result.cells?.length) {
              actor.lastInkAt = actor.settledAt;
              actor.lastInkSequence = result.seq;
            }
          }
          measurements.record('input.cursor_actions');
          measurements.record('input.context_entries', actor.input.native.entries.length);
          if (message.epoch !== world.epoch) measurements.record('input.after_resize');
          const question = actor.horizon && result.cells?.some(c=>ending(c,world));
          const verse=actor.horizon && result.cells?.length && !question && finishedInitials(world,peer,result.seq,browserInk);
          dispatch(actor, result.cells || [], () => send(socket, { type: 'ack', ...(question ? {question:true} : verse ? {verse:true} : {}), id: message.id, inputSequence: message.sequence, seq: result.seq,
            viewRevision: hub.nextTick(), epoch: world.epoch, ...(placement ? {placement} : {}), cursor: { x: peer.x, y: peer.y } }), true);
        } else if (message.type === 'jump') { jump(actor); }
        else if (message.type === 'heart') {
          // A hit consumes the heart even if an older client omitted the target.
          policy.acceptCare();
          const hit=message.epoch===world.epoch && scavengers?.heart(actor,message.visitor);
          if (hit || actor.rehearsal || message.visitor!==undefined) {
            send(socket, { type:'heart',id:message.id,hearted:0,glyphs:0 });
            return;
          }
          const outcome = weathering.spread({ actor: peer.id, x: peer.x, y: peer.y, epoch: world.epoch });
          hub.heart(peer);
          measurements.record('activity.heart');
          send(socket, { type: 'heart', id: message.id, ...outcome });
        }
        else if (message.type === 'move') { policy.acceptMove(message); movement(actor); }
        else if (message.type === 'view') {
          actor.observer.setView({ cols: message.cols, rows: message.rows });
          spatial.update(actor);
          scopedUpdate(socket, actor);
        } else if (message.type === 'write' || message.type === 'erase') {
          const result = policy.acceptCoordinateEdit(message);
          const acknowledge = () => send(socket, { type: 'ack', id: message.id, seq: result.seq,
            epoch: result.epoch, cursor: result.cursor, duplicate: !!result.duplicate });
          if (result.duplicate) acknowledge();
          else dispatch(actor, result.cells, acknowledge);
        } else if (message.type === 'sync') {
          measurements.record('delivery.sync_requests');
          scopedUpdate(socket, actor, { snapshot: true });
        }
        else throw new WorldError('UNKNOWN_MESSAGE', '알 수 없는 요청입니다.');
      } catch (error) {
        send(socket, { type: 'error', ...errorRecord(error), id: message?.id, requestType: message?.type, cursor: { x: peer.x, y: peer.y },
          ...(message?.type === 'input' ? { inputSequence: actor.inputSequence } : {}) });
        if (error.code === 'STALE_EPOCH' && actor.lastSnapshotEpoch !== world.epoch) scopedUpdate(socket, actor, { snapshot: true, reason: 'stale-epoch' });
      }
    });
    socket.once('close', () => { if (!socket.textworldReplaced) hub.unsubscribe(socket); });
    socket.on('close', code => {
      clients.delete(socket);
      if (socket.textworldReplaced || actor.closed) return;
      scavengers?.drop(actor);
      // 1006: the link broke without a close frame. Keep the seat briefly.
      if (code !== 1006 || closing || !actor.resume || !resumeGraceMs) return removeActor(actor);
      actor.detached = true; actor.socket = null;
      measurements.record('activity.session_detached');
      actor.detachTimer = setTimeout(() => removeActor(actor), resumeGraceMs);
      actor.detachTimer.unref?.();
    });
    socket.on('error', () => {});
  });
  const sampleMeasurements=()=>{
    updatePopulation();
    measurements.record(USAGE_SAMPLE);
    for (const actor of actors) actor.policy.usage?.sample(actor.observer.last);
    for (const socket of clients.keys()) sampleWire(socket);
    // Record known-zero intervals as well, so an older deployment is distinguishable.
    measurements.record('ws.playtest_tx_bytes', 0);
    measurements.sample(world,{peers:actors.size,network_entries:networks.entries.size,waiters:listeners.size,ws_peers:clients.size,http_peers:actors.size-clients.size});
  };
  const measurementTimer=metricsEnabled?setInterval(()=>{sampleMeasurements();measurements.flush();},60000):null;
  measurementTimer?.unref();
  const encounters = scavengers && setInterval(() => {
    if (closing || !scavengers.eyes.size && !scavengers.trips.size && !scavengers.passes.size) return;
    try { scavengers.tick(); }
    catch (error) {
      for (const trip of scavengers.trips) scavengers.finish(trip,now());
      measurements.record('visitor.failed');
      console.error('Visitor interrupted:',error.message);
    }
  },80);
  encounters?.unref();
  const horizon = setInterval(() => horizonPackets(world, clients, actors, hub, writeEncoded, traces), 900);
  horizon.unref?.();
  const heartbeat = setInterval(() => {
    networks.prune();
    for (const [socket, actor] of clients) {
      if (!actor.alive) { socket.terminate(); continue; }
      actor.alive = false; socket.ping();
    }
  }, 15000);
  // Only visible age-band transitions produce packets; no per-frame age updates.
  let cleanupContinuation;
  const cleanup = (sweep) => {
    const started = performance.now();
    let more = false;
    try {
      const deleted = sweep.done ? 0 : expire(world, publish, EXPIRY_BATCH,
        lag => measurements.record('expiration.lag_ms', lag), sweep);
      sweep.done = sweep.from==null && deleted<EXPIRY_BATCH;
      if (!sweep.pruned) sweep.pruned = !pruneRecords(world);
      more = !sweep.pruned || !sweep.done;
      measurements.record('expiration.deleted_cells', deleted);
      measurements.record('expiration.batch_full', Number(more));
    } catch (error) { console.error('World cleanup failed:', error.message); }
    finally { measurements.record('expiration.ms', performance.now() - started); }
    if (more && !closing) cleanupContinuation = setImmediate(() => {
      cleanupContinuation = undefined;
      cleanup(sweep);
    });
  };
  const aging = setInterval(() => {
    if (!cleanupContinuation) cleanup({});
    for (const [actor, listener] of listeners) if (world.now() >= actor.observer.nextFreshnessAt) listener();
  }, 5000);
  const adaptation = setInterval(async () => {
    if (world.resizeJob) return;
    const started = performance.now();
    try {
      if (regional && world.now() >= regional.nextAt) {
        const due = regional.observe();
        if (due && world.width >= 4096 && world.height >= 2048) {
          measurements.record('regional.demand', Math.abs(due.delta));
          if (process.env.TEXTWORLD_REGIONAL !== 'observe') {
            const resized = await reshapeRegion(world, peers, regional, due);
            if (resized.changed) {
              measurements.record(resized.step > 0 ? 'regional.growth' : 'regional.shrink');
              measurements.record('topology.area_delta', Math.abs(resized.width * resized.height - resized.from.width * resized.from.height));
              measurements.record(resized.step > 0 ? 'topology.growth' : 'topology.shrink');
              return;
            }
            regional.defer(due);
            measurements.record('regional.deferred');
          }
        }
      }
      const chartManaged=!!regional && process.env.TEXTWORLD_REGIONAL!=='observe' &&
        world.width>=4096 && world.height>=2048;
      const result = await adaptOnline(world, peers, { measureOnly:chartManaged, record:(name,value) => measurements.record(name,value) });
      measurements.record('density.actual', result.density);
      measurements.record('density.projected', result.projectedDensity);
      measurements.record('density.target_area', result.targetArea);
      measurements.record('density.net_growth_cells_per_second', Math.max(0,result.netCellsPerSecond));
      measurements.record('density.net_decay_cells_per_second', Math.max(0,-result.netCellsPerSecond));
      measurements.record('density.above_band', Number(result.density > DENSITY.upper));
      measurements.record('density.at_limit', Number(result.reason === 'limit'));
      if (result.changed) {
        const delta=world.width * world.height - result.from.width * result.from.height;
        measurements.record('topology.area_delta', Math.abs(delta));
        measurements.record(delta>0?'topology.growth':'topology.shrink');
      }
      if (result.preservation === 'forced') measurements.record('topology.forced');
      // world.resize atomically remaps actors and publishes the new topology.
    } catch (error) { console.error('Density adaptation failed:', error.message); }
    finally { measurements.record('topology.adapt_ms', performance.now() - started); }
  }, DENSITY.intervalMs);
  return {
    server, world, wss, measurements, playtestResources, hub, regional,
    listen: (port = 3000, host = '0.0.0.0') => new Promise(resolve => server.listen(port, host, () => resolve(server.address()))),
    close: async () => {
      // Tell each browser which of its inputs this process handled, then close
      // as a service restart; it replays the rest on the next process.
      const restarts = [];
      for (const [socket, actor] of clients) {
        actor.draining = true;
        send(socket, { type: 'closing', inputSequence: actor.inputSequence, cursor: { x: actor.peer.x, y: actor.peer.y } });
        restarts.push(new Promise(resolve => { socket.once('close', resolve); setTimeout(resolve, 1000).unref?.(); }));
        socket.close(1012, 'Service restart');
      }
      closing = true;
      field?.close();
      await Promise.all(restarts);
      hub.close(); clearInterval(encounters); clearInterval(horizon); clearInterval(measurementTimer); clearInterval(heartbeat); clearInterval(adaptation); clearInterval(aging); clearImmediate(cleanupContinuation);
      await live?.close();
      await gmMCP?.close();
      await gm?.close();
      await stopResize(world);
      agentHTTP.close(); await runner.shutdown(); await mcp.close();
      for (const actor of actors) removeActor(actor);
      for (const socket of clients.keys()) socket.terminate();
      await new Promise(resolve => wss.close(resolve));
      if (server.listening) { server.closeIdleConnections(); await new Promise(resolve => server.close(resolve)); }
      sampleMeasurements();measurements.close();
      world.close();
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const storagePath = process.env.TEXTWORLD_DB || resolve(root, 'data/world.sqlite');
  const release = await readAssetRelease(root);
  if (release.labs) throw new Error('Lab builds are for isolated local fixtures only');
  const staticRelease = await retainAssetRelease(release, resolve(dirname(storagePath), 'static-assets'));
  const app = createTextworld({ storagePath, staticRelease });
  const address = await app.listen(Number(process.env.PORT || 3000));
  console.log(`Textworld listening on http://localhost:${address.port}`);
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await app.close(); process.exit(0); };
  process.on('SIGTERM', close); process.on('SIGINT', close);
}
