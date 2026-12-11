import { WebSocket } from 'ws';
import { RegionStore, decodeBinary } from '../shared/regions.js';

// Test client for the browser protocol. Binary region snapshots and frames are
// composed with the same RegionStore the browser uses, and surfaced as
// 'snapshot' / 'view' messages so tests can wait for observable state.
export function connect(url, options) {
  const socket = new WebSocket(url, options), messages = [], waiters = [];
  const state = { cells: new Map(), peers: [], world: null, selfId: null, view: null, regions: null };
  let store = null;
  const peerList = () => [...store.peers.values()].map(peer => ({ ...peer }));
  const visible = () => [...store.cells.values()].map(cell => ({ ...cell }));
  const push = message => {
    messages.push(message);
    for (const waiter of [...waiters]) if (messages.length > waiter.after && waiter.predicate(message)) {
      waiters.splice(waiters.indexOf(waiter), 1); clearTimeout(waiter.timer); waiter.resolve(message);
    }
  };
  socket.on('error', () => {});
  socket.on('message', (raw, binary) => {
    if (binary) {
      const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
      const decoded = decodeBinary(bytes, state.world?.width);
      if (decoded.snapshot) {
        const head = decoded.snapshot;
        store = new RegionStore({ geometry: { cols: head.regions.cols, rows: head.regions.rows } });
        store.reset(head.world);
        store.subscribe(head.regions.list);
        for (const frame of head.regions.frames) store.apply(frame);
        state.regions = store;
        state.cells = new Map(visible().map(cell => [`${cell.x},${cell.y}`, cell]));
        Object.assign(state, { peers: peerList(), world: head.world, selfId: head.selfId, view: head.view });
        const colors = {};
        for (const [version, { palette }] of store.versions) if (palette !== null) colors[version] = palette;
        push({ ...head, cells: visible(), peers: peerList(), colors, binaryBytes: raw.length });
        return;
      }
      if (!store) return;
      const cells = [], forget = [], changedPeers = [], departed = [], jumps = [], colors = {};
      let gap = false;
      for (const frame of decoded.frames) {
        const result = store.apply(frame);
        if (result === 'gap') { gap = true; continue; }
        if (result !== 'ok') continue;
        for (const [x, y, text, width, leadX, version, palette] of frame[7]) {
          if (palette !== null) colors[version] = palette;
          if (text || width === 0) cells.push({ x, y, text, width, leadX, version }); else forget.push({ x, y });
        }
        changedPeers.push(...store.last.changed); departed.push(...store.last.gone); jumps.push(...store.last.jumps);
      }
      state.cells = new Map(visible().map(cell => [`${cell.x},${cell.y}`, cell]));
      state.peers = peerList();
      push({ type: 'view', world: state.world, gap, binaryBytes: raw.length, observation: {
        partial: true, revision: store.tick, view: state.view, cells, forget, colors,
        peers: [...new Set(changedPeers)].map(id => store.peers.get(id)).filter(Boolean).map(peer => ({ ...peer })),
        departed, jumps } });
      for (const id of jumps) if (id !== state.selfId) push({ type: 'jump', id });
      return;
    }
    const value = JSON.parse(raw.toString());
    if (Array.isArray(value) && value[0] === 'tw3') {
      const [, , epoch, list, rect] = value;
      if (store && epoch === state.world?.epoch) {
        store.subscribe(list);
        state.view = { x: rect[0], y: rect[1], cols: rect[2], rows: rect[3] };
        state.cells = new Map(visible().map(cell => [`${cell.x},${cell.y}`, cell]));
        state.peers = peerList();
      }
      push({ type: 'regions', epoch, list, view: state.view });
      return;
    }
    for (const message of [value]) {
      // Like the browser, a client knows its own confirmed cursor from the
      // ACK; other participants learn it from the next region frame.
      if (message.cursor && (message.type === 'ack' || message.type === 'error')
        && (message.epoch === undefined || message.epoch === state.world?.epoch)) {
        const self = state.peers.find(peer => peer.id === state.selfId);
        if (self) Object.assign(self, { x: message.cursor.x, y: message.cursor.y });
      }
      push(message);
    }
  });
  const next = (predicate, after = 0, timeout = 3000) => new Promise((resolve, reject) => {
    const existing = messages.slice(after).find(predicate);
    if (existing) return resolve(existing);
    const waiter = { predicate, after, resolve, timer: setTimeout(() => {
      waiters.splice(waiters.indexOf(waiter), 1);
      reject(new Error(`Timed out waiting for protocol message; recent: ${JSON.stringify(messages.slice(-3))}`));
    }, timeout) };
    waiters.push(waiter);
  });
  const send = value => socket.send(JSON.stringify({ layout: 2, ...value }));
  const sync = async () => {
    const after = messages.length; send({ type: 'sync' });
    return next(message => message.type === 'snapshot', after);
  };
  const locate = async (x, y, epoch = state.world.epoch) => {
    send({ type: 'move', epoch, x, y });
    return sync();
  };
  return { socket, messages, next, send, state, sync, locate };
}

export const observationOf = message => message.type === 'view' ? message.observation
  : message.type === 'snapshot' ? message : null;
export const hasCell = (message, x, y, text, version) => observationOf(message)?.cells.some(cell =>
  cell.x === x && cell.y === y && cell.text === text && (version === undefined || cell.version === version));
export const hasPeer = (message, id, x, y) => observationOf(message)?.peers.some(peer =>
  peer.id === id && (x === undefined || peer.x === x) && (y === undefined || peer.y === y));
