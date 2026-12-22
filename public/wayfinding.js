import { createTraceLayer } from './trace-marks.js';
import { REGION, chunkColumns } from '../shared/regions.js';
import { profileColor } from '../shared/profile-colors.js';
import { edgePosition, project, clearBearing } from './paper-projection.js';
export { edgePosition, project } from './paper-projection.js';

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
    // An edge cursor behind a round control has not actually appeared yet.
    const covered=q.inside && !p.approximate && holes?.some(r=>
      q.x>r.left && q.x<r.right && q.y>r.top && q.y<r.bottom);
    if (!q.inside || covered) points.push({ ...p, ...q, inside:false });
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

// Only shorten freely coasting motion towards the single bearing that
// was showing at touch-down. No change to a held drag, wheel, heading or
// cell position. A nearby player can move independently the whole time.
export function meetingDecay(start,vx,vy,normal,{world,camera,cell,size,peers,selfId,agents}) {
  const speed=Math.hypot(vx,vy);
  if (!start || !agents || speed<.09 || (start.dx*vx+start.dy*vy)<.88*start.d*speed) return normal;
  let sole;
  for (const peer of peers.values()) {
    if (peer.id===selfId || agents.has(peer.id)) continue;
    if (sole) return normal;
    sole=peer;
  }
  if (!sole) return normal;
  const p=project(sole,world,camera,cell,size);
  if (!p.inside) return normal;
  const along=(p.dx*vx+p.dy*vy)/speed;
  // Ease out without seeking a location. An approaching hand that
  // already passed the middle should have very little momentum left.
  const remaining=Math.max(0,along-.22*Math.min(size.width,size.height));
  return Math.min(normal,Math.max(15,remaining/speed));
}

export const nearScale=(p,size)=>p.approximate || p.count!==1 || p.crowded ? 1 :
  1+.65*Math.max(0,Math.min(1,(1.8-Math.max(Math.abs(p.dx)*2/size.width,Math.abs(p.dy)*2/size.height))/.6));

export function createWayfinding(host, repaint) {
  let bins = [], handles = null, holes = [], dirty = true, last = [];
  const controls = ['.identity', '.map-actions', '.action-dock'].map(s => document.querySelector(s));
  const observer = new ResizeObserver(() => { dirty = true; repaint(); });
  for (const el of [...controls, host]) observer.observe(el);
  const pool = [], traces = createTraceLayer(host,repaint);
  let places;
  import('./places.js').then(({ createPlaces }) => {
    places = createPlaces(host); repaint();
  }).catch(error => console.warn('places unavailable', error));
  function paint(groups,size) {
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
      node.classList.toggle('over-ink', !!p.crowded);
      node.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
      node.style.color = p.color;
      node.firstChild.style.transform='translate(-50%,-50%) scale('+nearScale(p,size).toFixed(2)+')';
      const text = p.count > 1 ? (p.count > 99 ? '99+' : String(p.count)) : '';
      if (node.firstChild.textContent !== text) node.firstChild.textContent = text;
      node.lastChild.style.transform = 'rotate(' + p.angle.toFixed(3) + 'rad)';
    }
    for (let i = groups.length; i < pool.length; i++) pool[i].hidden = true;
    last = groups;
  }
  return {
    remember:traces.remember, rested:traces.rested,
    touch:traces.touch, confirm:traces.confirm,
    single:()=>last.length===1 && last[0].count===1 ? last[0] : null,
    openingAt: state => traces.openingAt(state),
    // The existing measured left dock plus half the reply target.
    writingInset: ()=>(holes[2]?.right ?? 60)+24,
    agents(regions) { return handles && new Set(handles.map(h => regions?.labels.get(h)?.id)); },
    reset() { bins = []; handles = null; paint([]); places?.clear(); traces.clear(); },
    receive([, , far, local, lines]) { bins = far; handles = local; traces.receive(lines); repaint(); },
    draw(state) {
      if (!state.connected) { if (last.length) paint([]); return; }
      if (dirty) {
        dirty = false;
        const origin = host.getBoundingClientRect();
        holes = controls.map(el => { const b = el.getBoundingClientRect();
          return { left: b.left - origin.left, right: b.right - origin.left, top: b.top - origin.top, bottom: b.bottom - origin.top }; });
      }
      const agents = this.agents(state.regions);
      const people = agents ? offscreenPeople({ ...state, holes, bins, agents }) : [];
      for (let i=0;i<people.length;i++)
        people[i]=clearBearing(people[i],state,holes,21,18,people.slice(0,i));
      paint(people,state.size);
      const marks = traces.draw({...state,agents}, people, holes);
      places?.draw(state, marks.length ? [...people, ...marks] : people, holes);
    },
    inspect: () => ({ traces:traces.inspect(), places: places?.inspect() || [], people: last.map(({ x, y, count, approximate, angle }) => ({ x, y, count, approximate, angle })) }),
  };
}
