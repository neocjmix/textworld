import { randomUUID } from 'node:crypto';
import { cellKey, occupiedCell, wrap, writePlan } from '../shared/world.js';

// One instance per creature invocation. Blocked marks remain due on the next move.
export function createTrail(config, random) {
  if (!config) return null;
  const characters = config.characters ?? [config.text];
  const [min, max] = Array.isArray(config.every) ? config.every : [config.every, config.every];
  const interval = () => min === max ? min : min + Math.floor(random() * (max - min + 1));
  let remaining = interval(), index = 0, direction = 1, pending = null;
  return {
    onMove() {
      if (remaining > 0) remaining--;
      if (remaining > 0) return null;
      if (pending === null) {
        const pick = config.selection === 'random' && characters.length > 1 ? Math.floor(random() * characters.length) : index;
        pending = characters[pick];
      }
      return pending;
    },
    placed() {
      if (characters.length > 1 && config.selection !== 'random') {
        if (config.selection === 'pingpong' && (index === 0 || index === characters.length - 1))
          direction = index === 0 ? 1 : -1;
        index = (index + direction + characters.length) % characters.length;
      }
      pending = null;
      remaining = interval();
    }
  };
}

// A footprint contains only cells this instance still owns, identified by world version.
export function createSprite(world, actor, publish) {
  let owned = new Map(),
    credit = 0;
  const get = (c) => world.getCell(c.x, c.y);
  const key = (c) => cellKey(c.x, c.y);
  function remap(resize) {
    const next = new Map();
    for (const cell of owned.values()) {
      const mapped = resize.mapping(cell.x, cell.y);
      const live = mapped && get(mapped);
      if (live?.version === cell.version && live.author === cell.author)
        for (const part of world.spanAt(live.x, live.y)) next.set(key(part), part);
    }
    owned = next;
  }
  function paint(frame, position, spaces, trail) {
    const retained = new Map(),
      changes = new Map(),
      desired = new Map();
    const ours = (c) => owned.has(key(c)) && owned.get(key(c)).version === get(c)?.version;
    // A space in a row advances the pen. In ink mode it also occupies a world cell.
    if (frame)
      for (const [row, line] of frame.rows.entries()) {
        const x = position.x - frame.anchor[0],
          y = position.y - frame.anchor[1] + row;
        const plan = writePlan(line, x, y, world);
        for (const c of plan.cells) {
          if (c.width === 0 || (c.text === ' ' && spaces === 'transparent')) continue;
          const glyph = [c];
          if (c.width === 2) glyph.push({ x: wrap(c.x + 1, world.width), y: c.y, text: '', width: 0, leadX: c.x });
          if (glyph.some((p) => occupiedCell(get(p)) && !ours(p))) continue;
          for (const p of glyph) desired.set(key(p), p);
          // When one half changes, write both halves at the same version.
          if (
            glyph.every(
              (p) =>
                ours(p) &&
                get(p).text === p.text &&
                get(p).width === (p.width ?? 1) &&
                get(p).leadX === (p.leadX ?? null)
            )
          ) {
            for (const p of glyph) retained.set(key(p), get(p));
          } else for (const p of glyph) changes.set(key(p), p);
        }
      }
    for (const [k, c] of owned) {
      if (!desired.has(k) && ours(c)) changes.set(k, { x: c.x, y: c.y, text: '' });
    }
    // Check the entire glyph (including a wrapped continuation) before touching either cell.
    // The body has priority and only its own footprint is retained for later cleanup.
    let trailPlaced = false;
    if (trail) {
      const glyph = writePlan(trail.text, trail.x, trail.y, world).cells;
      if (glyph.every(p => !desired.has(key(p)) && (!occupiedCell(get(p)) || ours(p)))) {
        for (const p of glyph) changes.set(key(p), p);
        trailPlaced = true;
      }
    }
    if (!changes.size) {
      owned = retained;
      return { visibleCells: owned.size, trailPlaced };
    }
    const edits = [...changes.values()];
    // Prepay retirement when ink is created. Removing owned ink spends that reservation;
    // an interrupted animation can therefore always release its final footprint.
    const cost = edits.filter((c) => c.text !== '' || c.width === 0).length;
    while (credit < cost * 2) {
      const portion = Math.min(64, cost * 2 - credit);
      chargeEffect(actor, portion, edits);
      credit += portion;
    }
    credit -= cost * 2;
    world.persistAuthor(actor.peer.id);
    const result = world.commit(edits, {
      author: actor.peer.id,
      id: randomUUID(),
      cursor: null,
      reason: 'gm-sprite'
    });
    for (const c of result.cells) if (desired.has(key(c))) retained.set(key(c), c);
    owned = retained;
    publish(result, actor);
    return { visibleCells: owned.size, trailPlaced };
  }
  return { paint, remap };
}

export function chargeEffect(actor, cost, affected) {
  const policy = actor.policy;
  policy.charge('write', [policy.write, actor.network?.write], cost, () =>
    policy.admitAction(Math.max(1, cost / 8), actor.peer, actor.peer, affected)
  );
}

export function frameAt(design, elapsed, heading) {
  const frames = design.facings?.[heading] || design.frames;
  const tick = Math.floor(elapsed / design.frameMs),
    n = frames.length;
  if (design.repeat === 'hold') return frames[Math.min(tick, n - 1)];
  if (design.repeat === 'pingpong' && n > 1) {
    const index = tick % (2 * n - 2);
    return frames[Math.min(index, 2 * n - 2 - index)];
  }
  return frames[tick % n];
}
