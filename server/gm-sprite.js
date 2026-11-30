import { randomUUID } from 'node:crypto';
import { cellKey, graphemes, graphemeWidth, occupiedCell, wrap, writePlan } from '../shared/world.js';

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

function bodyBounds(design) {
  const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const frame of [...design.frames, ...Object.values(design.facings || {}).flat()]) {
    for (const [row, line] of frame.rows.entries()) {
      let x = -frame.anchor[0];
      const y = row - frame.anchor[1];
      for (const text of graphemes(line)) {
        const width = graphemeWidth(text);
        if (text !== ' ' || design.spaces === 'ink') {
          bounds.left = Math.min(bounds.left, x);
          bounds.right = Math.max(bounds.right, x + width - 1);
          bounds.top = Math.min(bounds.top, y);
          bounds.bottom = Math.max(bounds.bottom, y);
        }
        x += width;
      }
    }
  }
  return Number.isFinite(bounds.left) ? bounds : null;
}

export function createSprite(world, actor, publish, design) {
  const bounds = design?.trail ? bodyBounds(design) : null;
  // Only this invocation's marks can be retired when it turns back over them.
  let marks = new Map();
  let footprint = new Map(),
    credit = 0;
  const get = (c) => world.getCell(c.x, c.y);
  const key = (c) => cellKey(c.x, c.y);
  function inside(cell, position) {
    return bounds && wrap(cell.x - position.x - bounds.left, world.width) <= bounds.right - bounds.left
      && wrap(cell.y - position.y - bounds.top, world.height) <= bounds.bottom - bounds.top;
  }
  function trailBehind(position, dx, dy, text) {
    const step = Math.max(Math.abs(dx), Math.abs(dy));
    if (!step) return null;
    const width = graphemeWidth(text);
    // Start at the vacated anchor. Follow the reverse movement ray until both
    // halves of the mark clear the envelope, before wrapping world addresses.
    for (let distance = step; ; distance++) {
      const x = -Math.round(distance * dx / step), y = -Math.round(distance * dy / step);
      if (!bounds || x + width - 1 < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom)
        return {x: wrap(position.x + x, world.width), y: wrap(position.y + y, world.height), text};
    }
  }
  function remap(resize) {
    const next = new Map();
    for (const cell of footprint.values()) {
      const mapped = resize.mapping(cell.x, cell.y);
      const live = mapped && get(mapped);
      if (mapped) next.set(key(mapped), { ...cell, ...mapped });
      if (live?.version === cell.version && live.author === cell.author)
        for (const part of world.spanAt(live.x, live.y)) next.set(key(part), part);
    }
    footprint = next;
    const movedMarks = new Map();
    for (const mark of marks.values()) {
      const mapped = resize.mapping(mark.x, mark.y);
      const live = mapped && get(mapped);
      if (live?.version === mark.version && live.author === mark.author && live.text === mark.text)
        movedMarks.set(key(live), live);
    }
    marks = movedMarks;
  }
  function paint(frame, position, spaces, trail) {
    const retained = new Map(),
      changes = new Map(),
      desired = new Map();
    const ours = (c) => footprint.has(key(c)) && footprint.get(key(c)).version === get(c)?.version;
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
    // Leaving a painted address is a world erase, even after another writer
    // has replaced it. Transparent gaps were never part of the footprint.
    for (const [k, c] of footprint) {
      if (!desired.has(k) && occupiedCell(get(c))) changes.set(k, { x: c.x, y: c.y, text: '' });
    }
    const retiredMarks = [];
    if (frame) for (const [id, mark] of marks) {
      if (get(mark)?.version !== mark.version) { marks.delete(id); continue; }
      const span = world.spanAt(mark.x, mark.y);
      if (!span.some(p => inside(p, position))) continue;
      retiredMarks.push(id);
      for (const p of span) {
        if (!desired.has(key(p))) changes.set(key(p), {x:p.x,y:p.y,text:''});
      }
    }
    // Check the entire glyph (including a wrapped continuation) before touching either cell.
    // The complete trail must be outside the body, including transparent holes.
    let trailPlaced = false;
    if (trail) {
      const glyph = writePlan(trail.text, trail.x, trail.y, world).cells;
      if (glyph.every(p => !inside(p,position) && !desired.has(key(p)))) {
        for (const p of glyph) changes.set(key(p), p);
        trailPlaced = true;
      }
    }
    if (!changes.size) {
      footprint = retained;
      return { visibleCells: footprint.size, trailPlaced };
    }
    // World overwrites and erases displace a whole glyph. Resolve neighbours
    // from the old world before the single commit, including seam continuations.
    for (const p of changes.values()) {
      if ((get(p)?.width ?? 1) === 1) continue;
      for (const part of world.spanAt(p.x, p.y)) {
        const k = key(part);
        if (!changes.has(k) && !desired.has(k)) changes.set(k, {x:part.x,y:part.y,text:''});
      }
    }
    const edits = [...changes.values()];
    // Each written cell prepays its retirement. As in a participant erase,
    // removing the companion half of a wide glyph is part of the same edit.
    const cost = 2 * edits.filter(c => c.text !== '' || c.width === 0).length;
    while (credit < cost) {
      const portion = Math.min(64, cost - credit);
      chargeEffect(actor, portion, edits);
      credit += portion;
    }
    credit -= cost;
    world.persistAuthor(actor.peer.id);
    const result = world.commit(edits, {
      author: actor.peer.id,
      id: randomUUID(),
      cursor: null,
      reason: 'gm-sprite'
    });
    for (const c of result.cells) if (desired.has(key(c))) retained.set(key(c), c);
    footprint = retained;
    for (const id of retiredMarks) marks.delete(id);
    if (trailPlaced && bounds) marks.set(key(trail), get(trail));
    publish(result, actor);
    return { visibleCells: footprint.size, trailPlaced };
  }
  return { paint, remap, trailBehind };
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
