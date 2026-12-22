import { noteLines } from './line-usage.js';
import { REGION, chunkColumns, chunksIn, chunkOf } from '../shared/regions.js';

// A neighbourhood extends a few phone drags beyond the live regions. Never
// subscribe to their text or send remote ids, exact positions, or names.
// Build the same compact packet once per occupied chunk, at most once a second.
const RX = 5, RY = 5;
export function horizonPackets(world, clients, actors, hub, send, traces) {
  const people = new Map(), others = new Map(), viewers = [], active = new Map();
  for (const [socket, actor] of clients) {
    if (actor.closed || actor.detached || !actor.hello) continue;
    if (actor.horizon) viewers.push([socket, actor]);
  }
  if (!viewers.length) return;
  const cols = chunkColumns(world.width);
  for (const actor of actors) {
    if (actor.closed || actor.detached) continue;
    const { id, x, y, color } = actor.peer;
    const key = chunkOf(x, y, world.width);
    if (actor.source !== 'public_ws') {
      const ids = others.get(key) || [];
      const handle = hub.handles.get(id);
      if (handle != null) ids.push(handle);
      others.set(key, ids);
      continue;
    }
    if (!actor.hello) continue;
    active.set(id,actor);
    const bin = people.get(key) || [key, 0, color];
    bin[1]++;
    people.set(key, bin);
  }
  const cache = new Map(), signs = traces?.sample(active);
  for (const [socket, actor] of viewers) {
    if (socket.bufferedAmount > 64000) continue;
    const key = chunkOf(actor.peer.x, actor.peer.y, world.width);
    let bins = cache.get(key);
    if (!bins) {
      bins = [];
      if (people.size > 1) {
        const neighbourhood = chunksIn({ x: (key % cols - RX) * REGION.cols, y: (Math.floor(key / cols) - RY) * REGION.rows,
          cols: REGION.cols * (2 * RX + 1), rows: REGION.rows * (2 * RY + 1) }, world.width, world.height);
        for (const index of neighbourhood) {
          if (index !== key && people.has(index)) bins.push(people.get(index));
        }
      }
      cache.set(key, bins);
    }
    // Only classify agents whose cursors are already part of the subscription.
    const agents = [];
    if (others.size) for (const index of hub.subs.get(socket)?.chunks || []) {
      const ids = others.get(index);
      if (ids) agents.push(...ids);
    }
    const visible = hub.subs.get(socket)?.chunks;
    const alone = !bins.length && people.get(key)?.[1]===1;
    const lines = signs && visible ? signs(actor, visible, alone,()=>{
      actor.sawOtherInkAt=world.now();
    }) : null;
    const body = JSON.stringify(['horizon', world.epoch, bins, agents, ...(lines ? [lines] : [])]);
    if (actor.lastHorizon !== body) {
      if (send(socket, body)) {
        actor.lastHorizon = body;
        const usage=actor.policy?.usage;
        if (lines && usage?.role==='writer')noteLines(world,lines,actor.peer.id,active,visible,usage.lines);
      }
    }
  }
}
