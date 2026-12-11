import { RegionStore, decodeBinary } from '../shared/regions.js';

/**
 * Decoder for frames a test observes on a browser WebSocket. Text frames are
 * JSON (ACKs, errors, subscription lists, client messages); binary frames are
 * region snapshots or one tick's batch of region frames. One decoder per
 * socket, since frames refer to cursor handles announced earlier.
 * Returns an array of messages shaped like { type: 'snapshot' | 'view' | ... }.
 */
export function createServerDecoder() {
  let store = null, world = null;
  // isBinary: the `ws` library's flag (its text frames also arrive as Buffers).
  return (payload, isBinary) => {
    if (isBinary === false || typeof payload === 'string' || (!Buffer.isBuffer(payload) && !(payload instanceof Uint8Array))) {
      const value = JSON.parse(String(payload));
      if (Array.isArray(value) && value[0] === 'tw3') {
        if (store && value[2] === world?.epoch) store.subscribe(value[3]);
        return [{ type: 'regions', epoch: value[2], list: value[3] }];
      }
      return [value];
    }
    const bytes = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    const decoded = decodeBinary(bytes, world?.width);
    if (decoded.snapshot) {
      const head = decoded.snapshot;
      world = head.world;
      store = new RegionStore({ geometry: { cols: head.regions.cols, rows: head.regions.rows } });
      store.reset(head.world); store.subscribe(head.regions.list);
      for (const frame of head.regions.frames) store.apply(frame);
      return [{ ...head, cells: [...store.cells.values()], peers: [...store.peers.values()] }];
    }
    if (!store) return [];
    const out = [], cells = [], forget = [], peers = new Set(), departed = [], jumps = [];
    for (const frame of decoded.frames) {
      if (store.apply(frame) !== 'ok') continue;
      for (const [x, y, text, width, leadX, version] of frame[7]) {
        if (text || width === 0) cells.push({ x, y, text, width, leadX, version }); else forget.push({ x, y });
      }
      store.last.changed.forEach(id => peers.add(id)); departed.push(...store.last.gone); jumps.push(...store.last.jumps);
    }
    out.push({ type: 'view', world, observation: { cells, forget, departed,
      peers: [...peers].map(id => store.peers.get(id)).filter(Boolean) } });
    for (const id of jumps) out.push({ type: 'jump', id });
    return out;
  };
}

/** Client-to-server frames are always JSON. */
export const clientMessage = payload => JSON.parse(String(payload));
