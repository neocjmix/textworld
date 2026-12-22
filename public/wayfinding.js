import { REGION, chunkColumns } from '../shared/regions.js';
import { profileColor } from '../shared/profile-colors.js';
import { wrap } from '../shared/world.js';

// The ray follows the nearest copy in each axis of the torus. Its angle is
// measured on the paper, whose rows are much taller than its columns.
const delta = (a, b, n) => wrap(a - b + n / 2, n) - n / 2;
export function project(point, world, camera, cell, size) {
  const cx = size.width / 2, cy = size.height / 2;
  const dx = delta(point.x + .5, camera.x + cx / cell.width, world.width) * cell.width;
  const dy = delta(point.y + .5, camera.y + cy / cell.height, world.height) * cell.height;
  return { x: cx + dx, y: cy + dy, dx, dy, inside: Math.abs(dx) < cx && Math.abs(dy) < cy };
}

// Clip the ray just short of a control or the rim, whichever it reaches first.
// The cap stays on its bearing even when the keyboard clips the map in half.
export function edgePosition({ dx, dy }, { width, height }, holes = [], rx = 17, ry = 17) {
  const cx = width / 2, cy = height / 2;
  if (cx <= rx || cy <= ry || !(dx || dy)) return null;
  let t = Math.min((cx - rx) / Math.abs(dx), (cy - ry) / Math.abs(dy));
  for (const box of holes) {
    const ax = box.left - rx - cx, bx = box.right + rx - cx;
    const ay = box.top - ry - cy, by = box.bottom + ry - cy;
    if (!dx && (ax > 0 || bx < 0) || !dy && (ay > 0 || by < 0)) continue;
    const tx = dx ? (dx > 0 ? ax : bx) / dx : -Infinity;
    const ty = dy ? (dy > 0 ? ay : by) / dy : -Infinity;
    const exitX = dx ? (dx > 0 ? bx : ax) / dx : Infinity;
    const exitY = dy ? (dy > 0 ? by : ay) / dy : Infinity;
    const entry = Math.max(tx, ty);
    if (entry >= 0 && entry < t && entry < Math.min(exitX, exitY)) t = entry;
  }
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

const turn = Math.PI * 2, sectors = 24;
const joins = Math.cos(turn / sectors * .87);
export function groupBearings(points, size, holes = []) {
  const groups = new Map();
  for (const p of points) {
    if (p.inside || !(p.dx || p.dy)) continue;
    const angle = Math.atan2(p.dy, p.dx);
    const k = (Math.round(angle * sectors / turn) + sectors) % sectors;
    const d = Math.hypot(p.dx, p.dy);
    const prev = groups.get(k);
    const count = (prev?.count || 0) + (p.count || 1);
    if (prev && prev.d <= d) prev.count = count;
    else groups.set(k, { dx: p.dx, dy: p.dy, color: p.color, d, count, approximate: !!p.approximate, spanX: p.spanX, spanY: p.spanY });
  }
  const kept = [];
  for (const group of [...groups.values()].sort((a, b) => a.d - b.d)) {
    const point = edgePosition(group, size, holes, 21, 18);
    if (!point) continue;
    // The closest cursor supplies the bearing, even for a crowd. Never point
    // halfway between two streets. Dot products work across the ±π cut.
    const match = kept.find(g => (group.dx * g.dx + group.dy * g.dy) >= joins * group.d * g.d ||
      Math.abs(g.x - point.x) < 38 && Math.abs(g.y - point.y) < 29);
    if (match) { match.count += group.count; continue; }
    // On adjacent chunk borders the two centres may be half a screen
    // apart for hands only one cell apart. Their uncertainty cones overlap.
    // Blend ONLY coarse rays, never displace a known bearing.
    const overlap = group.approximate && kept.find(g => g.approximate &&
      Math.abs(g.dx - group.dx) <= group.spanX * 1.01 && Math.abs(g.dy - group.dy) <= group.spanY * 1.01 &&
      g.dx * group.dx + g.dy * group.dy >= .78 * group.d * g.d);
    if (overlap) {
      const total = overlap.count + group.count;
      for (const key of ['dx', 'dy']) overlap[key] = (overlap[key] * overlap.count + group[key] * group.count) / total;
      overlap.count = total; overlap.d = Math.hypot(overlap.dx, overlap.dy);
      Object.assign(overlap, edgePosition(overlap, size, holes, 21, 18));
    } else kept.push({ ...group, ...point });
  }
  return kept;
}

export function offscreenPeople({ world, peers, selfId, regions, camera, cell, size, bins, agents, holes }) {
  const points = [];
  const add = p => {
    const q = project(p, world, camera, cell, size);
    if (!q.inside) points.push({ ...p, ...q });
  };
  for (const peer of peers.values()) if (peer.id !== selfId && !agents.has(peer.id)) add(peer);
  // A chunk's exact, live cursors supersede the coarse count immediately, even
  // if the old horizon message is still in flight during a drag.
  for (const [index, count, palette] of bins) {
    if (regions?.chunks.has(index)) continue;
    const cols = chunkColumns(world.width);
    const x = (index % cols) * REGION.cols, y = Math.floor(index / cols) * REGION.rows;
    add({ x: x + (Math.min(REGION.cols, world.width - x) - 1) / 2,
      y: y + (Math.min(REGION.rows, world.height - y) - 1) / 2,
      count, color: profileColor(palette)?.ink || '#555', approximate: true,
      spanX: REGION.cols * cell.width, spanY: REGION.rows * cell.height });
  }
  return groupBearings(points, size, holes);
}

export function createWayfinding(host, repaint) {
  let bins = [], handles = [], holes = [], dirty = true, last = [];
  const controls = ['.identity', '.map-actions', '.action-dock'].map(s => document.querySelector(s));
  const observer = new ResizeObserver(() => { dirty = true; repaint(); });
  for (const el of [...controls, host]) observer.observe(el);
  const pool = [];
  let places;
  import('./places.js').then(({ createPlaces }) => {
    places = createPlaces(host); repaint();
  }).catch(error => console.warn('places unavailable', error));
  function paint(groups) {
    for (let i = 0; i < groups.length; i++) {
      const p = groups[i];
      let node = pool[i];
      if (!node) {
        node = document.createElement('div');
        node.className = 'bearing';
        node.append(document.createElement('b'), document.createElement('i'));
        host.append(node); pool.push(node);
      }
      node.hidden = false;
      node.classList.toggle('distant', p.approximate);
      node.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
      node.style.color = p.color;
      const text = p.count > 1 ? (p.count > 99 ? '99+' : String(p.count)) : '';
      if (node.firstChild.textContent !== text) node.firstChild.textContent = text;
      node.lastChild.style.transform = 'rotate(' + p.angle.toFixed(3) + 'rad)';
    }
    for (let i = groups.length; i < pool.length; i++) pool[i].hidden = true;
    last = groups;
  }
  return {
    reset() { bins = []; handles = []; paint([]); places?.clear(); },
    receive([, , far, local]) { bins = far; handles = local; repaint(); },
    draw(state) {
      if (!state.connected) { if (last.length) paint([]); return; }
      if (dirty) {
        dirty = false;
        const origin = host.getBoundingClientRect();
        holes = controls.map(el => { const b = el.getBoundingClientRect();
          return { left: b.left - origin.left, right: b.right - origin.left, top: b.top - origin.top, bottom: b.bottom - origin.top }; });
      }
      const agents = new Set(handles.map(handle => state.regions?.labels.get(handle)?.id));
      const people = offscreenPeople({ ...state, holes, bins, agents });
      paint(people);
      places?.draw(state, people, holes);
    },
    inspect: () => ({ places: places?.inspect() || [], people: last.map(({ x, y, count, approximate, angle }) => ({ x, y, count, approximate, angle })) }),
  };
}
