import { setImmediate as nextTurn } from 'node:timers/promises';
import { cellKey, wrap } from '../shared/world.js';
import { geography } from '../shared/geography.js';
import { ResizeStaging, releaseRetired } from './resize-staging.js';
import { allocate } from './regional-density.js';
import { residual, idleAnchor } from './geographic-carry.js';
import { inkArea } from './density.js';

import { around, keyOf, nudge, occupied, reconcileEdits } from './regional-edits.js';

// A resize is sparse. Walk connected islands of ink (including explicit spaces,
// CJK tails and one-cell gaps). Lift neighbours as we walk so lines across both
// seams keep the same shape. A component winding all the way around the torus
// has no rigid embedding after a circumference change: wait rather than cut it.
export function* layoutSteps(source, from, to) {
  const before = geography(from), after = geography(to);
  const xy = (x,y) => {
    const q = before.inverse(x+.5,y+.5);
    const p = after.forward(q.x,q.y);
    return {x:p.x-.5, y:p.y-.5};
  };
  const positions = new Map(), islands = [], blanks = [];
  let count = 0;
  for (const c of source) {
    if (occupied(c)) positions.set(keyOf(c.x,c.y,from), {c, island:null});
    else blanks.push(c);
    if (!(++count%192)) yield;
  }
  for (const node of positions.values()) {
    if (node.island) continue;
    const island = {nodes:[node],sx:0,sy:0,rx:0,ry:0,anchors:0};
    node.island = island; node.x = node.c.x; node.y = node.c.y;
    for (let i=0;i<island.nodes.length;i++) {
      const it = island.nodes[i];
      island.sx += it.x; island.sy += it.y;
      const remainder = residual.get(it.c);
      if (remainder) { island.rx += remainder.x; island.ry += remainder.y; island.anchors++; }
      for (const [dx,dy] of around) {
        const x = it.x+dx, y = it.y+dy;
        const other = positions.get(keyOf(x,y,from));
        if (!other) continue;
        if (other.island) {
          if (other.island !== island || other.x !== x || other.y !== y) return null;
        } else {
          other.x = x; other.y = y; other.island = island; island.nodes.push(other);
        }
      }
      if (!(++count%192)) yield;
    }
    islands.push(island);
  }
  // Reserve larger phrases first. Avoid joining two unrelated words or sitting
  // one row on top of another during contraction. No glyph can be displaced
  // from the rest of its island to rescue a colliding plan.
  islands.sort((a,b) => b.nodes.length - a.nodes.length || a.sy-b.sy || a.sx-b.sx);
  const cells = new Map(), reserved = new Set(), taken = new Set();
  let ink = 0;
  for (const island of islands) {
    const cx = island.sx/island.nodes.length, cy = island.sy/island.nodes.length;
    // Feed back subcell rounding error. Otherwise 96 one-column retreats
    // can strand a remote phrase dozens of tiles from its original address.
    const loc = xy(cx+island.rx/(island.anchors||1),cy+island.ry/(island.anchors||1));
    // Apply a single integer translation even when the centroid is fractional.
    const dx0 = Math.round(loc.x-cx), dy0 = Math.round(loc.y-cy);
    let found = false;
    for (const [ox,oy] of nudge) {
      const dx=dx0+ox, dy=dy0+oy;
      let ok=true;
      for (const it of island.nodes) {
        if (reserved.has(keyOf(it.x+dx,it.y+dy,to))) { ok=false; break; }
        if (!(++count%256)) yield;
      }
      if (ok) { island.dx=dx; island.dy=dy; found=true; break; }
    }
    if (!found) return null;
    for (const it of island.nodes) {
      const x=wrap(it.x+island.dx,to.width), y=wrap(it.y+island.dy,to.height);
      const id = keyOf(x,y,to);
      if (taken.has(id)) return null;
      taken.add(id);
      it.at = {x,y};
      const c = { ...it.c, x, y };
      if (c.width === 0) c.leadX = wrap(x-1,to.width);
      if (it === island.nodes[0]) residual.set(c, {x:loc.x-cx-island.dx,y:loc.y-cy-island.dy});
      cells.set(cellKey(x,y),c); ink += inkArea(c);
      reserved.add(id);
      for (const [ox,oy] of around) reserved.add(keyOf(x+ox,y+oy,to));
      if (!(++count%128)) yield;
    }
  }
  const tracking = new Map(), blanksAt=new Map();
  function point(x,y,peer) {
    const it = positions.get(keyOf(x,y,from));
    if (it) return {...it.at};
    // Preserve a caret following a line or between two halves of a draft.
    for (const [dx,dy] of around) {
      const near = positions.get(keyOf(x+dx,y+dy,from));
      if (near) {
        const a = wrap(near.at.x-dx,to.width), b = wrap(near.at.y-dy,to.height);
        if (!taken.has(keyOf(a,b,to))) return {x:a,y:b};
      }
    }
    const last = peer && idleAnchor.get(peer);
    // Stationary readers keep the same place even through many tiny steps.
    // A deliberate move or following a nearby line supersedes the old hint.
    const rest = last && last.x===x && last.y===y && last.epoch===from.epoch;
    const dest = rest ? xy(x+last.dx,y+last.dy) : xy(x,y);
    const target = {x:wrap(Math.round(dest.x),to.width),y:wrap(Math.round(dest.y),to.height)};
    for (const [dx,dy] of nudge) {
      if (!taken.has(keyOf(target.x+dx,target.y+dy,to))) {
        const next = {x:wrap(target.x+dx,to.width),y:wrap(target.y+dy,to.height)};
        if (peer) tracking.set(peer,{...next,epoch:from.epoch+1,
          dx:dest.x-Math.round(dest.x)-dx,dy:dest.y-Math.round(dest.y)-dy});
        return next;
      }
    }
    return target;
  }
  // Preserve live deletion marks where there is still blank paper. They have
  // no occupancy and can never replace a character or its continuation.
  for (const old of blanks) {
    const p = point(old.x,old.y), id = cellKey(p.x,p.y);
    if (!cells.has(id)) { cells.set(id,{...old,...p}); blanksAt.set(keyOf(old.x,old.y,from),p); }
    if (!(++count%192)) yield;
  }
  for (const it of positions.values()) {
    const { c, at } = it;
    const atCell = cells.get(cellKey(at.x,at.y));
    if (!atCell || c.version !== atCell.version || c.text !== atCell.text) return null;
    if (c.width === 2) {
      const tail = cells.get(cellKey(wrap(at.x+1,to.width),at.y));
      if (tail?.width !== 0 || tail.leadX !== at.x || tail.version !== c.version) return null;
    }
    if (c.width === 0) {
      const head = cells.get(cellKey(wrap(at.x-1,to.width),at.y));
      if (head?.width !== 2 || head.version !== c.version || c.leadX !== wrap(c.x-1,from.width)) return null;
    }
    if (!(++count%192)) yield;
  }
  return {
    geography:to.geography, cells, ink, point, cursor:peer => point(peer.x,peer.y,peer),
    revise(dirty) {
      return reconcileEdits(dirty,{from,to,positions,blanksAt,taken,cells,point,xy},this);
    },
    settle() {
      for (const [peer,at] of tracking) idleAnchor.set(peer,at);
      tracking.clear();
    },
    // Empty space is elastic. Conservatively send a new observation instead
    // of claiming that every empty address retained a rigid translation.
    translates:() => false,
    summary:{strategy:'regional-islands-v1',seed:0, horizontalSeams:0, verticalSeams:0,
      lostTextCells:0, brokenAdjacencies:0, survivingCells:positions.size, destroyedCells:0},
  };
}

export function layout(source, from, to) {
  const steps = layoutSteps(source,from,to);
  for (;;) { const next = steps.next(); if (next.done) return next.value; }
}

function* stageRows(staging,plan,indexes,weather) {
  if (weather) yield* weather.stage();
  const batch=[];
  for (const cell of plan.cells.values()) {
    staging.put(cell);
    weather?.fallback(cell);
    batch.push(cell);
    if (batch.length===128) { indexes.add(batch); batch.length=0; }
    yield;
  }
  if (batch.length) indexes.add(batch);
}

// Only the finished scratch table can go live. The snapshot shares immutable
// cell objects; their replacements are captured until the last possible turn.
// A stale epoch, too many edits or an unsafe join invalidates the attempt.
export function reshapeRegion(world, getPeers, controller, decision, { pause=nextTurn, sliceMs=3 } = {}) {
  if (world.resizeJob) return world.resizeJob.done;
  const from = world.metadata(), epoch = world.epoch, initialInk=world.ink;
  const initial=[...world.cells.values()], dirty=new Map();
  let observed=world.seq;
  const job = { cancelled:false, capture(changes) {
    if (world.epoch!==epoch || job.cancelled) return;
    if (world.seq!==observed+1 || world.seq-from.seq>256) {job.cancelled=true;return;}
    observed=world.seq;
    for(const c of changes) {
      const key=keyOf(c.x,c.y,from);
      dirty.delete(key); // preserve final acceptance order within a version
      dirty.set(key,c);
      if(dirty.size>512){job.cancelled=true;break;}
    }
  } };
  world.resizeJob = job;
  const stale = () => job.cancelled || world.epoch !== epoch || world.seq !== observed;
  const deferred = { changed:false,reason:'superseded' };
  job.done = (async () => {
    let staging;
    try {
      await releaseRetired(world.db,job,pause);
      if (stale()) return deferred;
      let plan, to, step = decision.delta;
      // A thinner valid change beats a larger unsafe one.
      while (step) {
        to = allocate(from,{...decision,delta:step});
        const steps = layoutSteps(initial,from,to);
        let started = performance.now();
        for (;;) {
          const next = steps.next();
          if (next.done) { plan = next.value; break; }
          if (performance.now()-started >= sliceMs) {
            await pause();
            if (stale()) return deferred;
            started = performance.now();
          }
        }
        if (plan) break;
        step = Math.trunc(step/2);
      }
      if (!plan || plan.ink !== initialInk) return {changed:false,reason:'protected'};
      staging = new ResizeStaging(world.db);
      const indexes=controller.prepareIndexes(to,plan.cells);
      const weather=world.weathering?.prepareRegional(plan,from,to,job,staging);
      const pending=stageRows(staging,plan,indexes,weather);
      while (true) {
        const started=performance.now();
        let done=false;
        staging.db.exec('BEGIN IMMEDIATE');
        try {
          do {
            if (pending.next().done) { done=true; break; }
          } while (performance.now()-started < sliceMs);
          staging.db.exec('COMMIT');
        } catch (error) { staging.db.exec('ROLLBACK'); throw error; }
        if (done) break;
        await pause();
        if (stale()) return deferred;
      }
      if (stale()) return deferred;
      // Only observed decisions carry a density. An explicit geometric step
      // (e.g. a recovery drill) has no demand timer to re-evaluate.
      if (dirty.size && decision.density!=null && !controller.stillDue(decision,step)) return deferred;
      // No yield between replay, proof of the final occupancy and SQL swap.
      const patch=dirty.size ? plan.revise(dirty) : null;
      if ((dirty.size && !patch) || plan.ink!==world.ink) return deferred;
      if (patch) indexes.revise(patch);
      world.flush();
      if (world.journal.length || (weather && !weather.revise(patch,dirty))) return deferred;
      const clocks = controller.transaction(decision.key,world.now(),to);
      plan.install = () => {
        if (patch) {
          for(const c of patch.removals.values()) staging.remove.run(c.x,c.y);
          for(const c of patch.put.values()) staging.put(c);
        }
        weather?.install();
        staging.install();
        clocks.install();
      };
      const result = world.resize(to.width,to.height,getPeers(),{ prepared:plan,seed:0,regionalIndexes:indexes,regionalWeather:weather });
      indexes.publish();
      plan.settle();
      clocks.published();
      await releaseRetired(world.db,job,pause);
      return Object.assign(result,{ step, preservation:'text', concurrentCells:dirty.size });
    } finally {
      try { await staging?.discard(job,pause); }
      finally { world.resizeJob = null; }
    }
  })();
  return job.done;
}
