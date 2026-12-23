import { createRim, paintRim, rimX, rimY } from './rim-indicator.js';
import { createTraceLayer } from './trace-marks.js';
import { REGION, chunkColumns } from '../shared/regions.js';
import { profileColor } from '../shared/profile-colors.js';
import { edgePosition, project, clearBearing, clearPaper } from './paper-projection.js';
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
    // The closest cursor supplies the bearing, even for a crowd. Never point
    // halfway between two streets. Dot products work across the ±π cut.
    const match = kept.find(g => (group.dx * g.dx + group.dy * g.dy) >= joins * group.d * g.d);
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
    } else kept.push(group);
  }
  // A wider count can move the tag along its ray. Check the new footprint
  // again after each merge, always retaining the nearest hand's heading.
  const placed = [];
  for (let p of kept) {
    while (true) {
      p.rx = rimX(p);
      const point = edgePosition(p, size, holes, p.rx, rimY);
      if (!point) break;
      Object.assign(p, point);
      const index = placed.findIndex(g => Math.abs(g.x-p.x) < Math.max(38, g.rx+p.rx-18) && Math.abs(g.y-p.y) < 29);
      if (index < 0) { placed.push(p); break; }
      const [other] = placed.splice(index, 1);
      const total = p.count + other.count;
      if (other.d <= p.d) p = other;
      p.count = total;
    }
  }
  return placed;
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

// A visitor is a separate bearing, never a person in the crowd count or a
// target for braking. On the same ray, leave space for the existing arrow.
export function offscreenVisitors(state,holes=[],people=[]) {
  const {world,camera,cell,size,visitors}=state;
  if (!visitors?.length) return [];
  const points=visitors.map(p=>{
    const ray=project(p,world,camera,cell,size);
    if (p.clipped) ray.inside=false;
    return ray;
  });
  const placed=[],reserved=holes.slice();
  const reserve=p=>{
    const w=p.rx||13;
    reserved.push({left:p.x-w,right:p.x+w,top:p.y-12,bottom:p.y+12});
  };
  people.forEach(reserve);
  for (const ray of groupBearings(points,size,holes)) {
    const label='!',rx=rimX({label}),edge=edgePosition(ray,size,reserved,rx,rimY);
    if (!edge) continue;
    let p=clearBearing({...edge,label,rx},state,reserved,rx,rimY);
    if (p.crowded) {
      // A long word can fill the entire rim. Try the next blank row on
      // the same ray, using the tighter footprint of a single glyph.
      const u=Math.cos(p.angle),v=Math.sin(p.angle);
      const distance=Math.hypot(p.x-size.width/2,p.y-size.height/2);
      for (let inset=8;inset<=42 && inset<distance/3;inset+=2) {
        const x=p.x-u*inset,y=p.y-v*inset;
        if (!clearPaper({x:x+u*4,y:y+v*4},6+6*Math.abs(u),8+4*Math.abs(v),state)) continue;
        p={...p,x,y,crowded:false};break;
      }
    }
    placed.push(p);reserve(p);
  }
  return placed;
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
  // The reconnect message only appears while wayfinding is suspended.
  const controls = ['.map-actions', '.action-dock'].map(s => document.querySelector(s));
  const observer = new ResizeObserver(() => { dirty = true; repaint(); });
  for (const el of [...controls, host]) observer.observe(el);
  const pool = [], warnings = [], traces = createTraceLayer(host,repaint);
  let alerts=[];
  let places;
  import('./places.js').then(({ createPlaces }) => {
    places = createPlaces(host); repaint();
  }).catch(error => console.warn('places unavailable', error));
  function paint(groups,size) {
    for (let i = 0; i < groups.length; i++) {
      const p = groups[i];
      let node = pool[i];
      if (!node) {
        node = createRim('bearing');
        host.append(node); pool.push(node);
      }
      node.hidden = false;
      node.classList.toggle('distant', p.approximate);
      node.classList.toggle('over-ink', !!p.crowded);
      node.style.color = p.color;
      paintRim(node, p, nearScale(p, size));
    }
    for (let i = groups.length; i < pool.length; i++) pool[i].hidden = true;
    last = groups;
  }
  function paintVisitors(groups) {
    for (let i=0;i<groups.length;i++) {
      if (!warnings[i]) {
        warnings[i]=createRim('visitor-bearing');
        host.append(warnings[i]);
      }
      warnings[i].hidden=false;
      warnings[i].classList.toggle('over-ink',!!groups[i].crowded);
      paintRim(warnings[i],groups[i],1.18);
    }
    for(let i=groups.length;i<warnings.length;i++) warnings[i].hidden=true;
    alerts=groups;
  }
  return {
    remember:traces.remember, rested:traces.rested,
    touch:traces.touch, confirm:traces.confirm,
    single:()=>last.length===1 && last[0].count===1 ? last[0] : null,
    openingAt: state => traces.openingAt(state),
    // The existing measured left dock plus half the reply target.
    writingInset: ()=>(holes[1]?.right ?? 60)+24,
    agents(regions) { return handles && new Set(handles.map(h => regions?.labels.get(h)?.id)); },
    reset() { bins = []; handles = null; paint([]); paintVisitors([]); places?.clear(); traces.clear(); },
    receive([, , far, local, lines]) { bins = far; handles = local; traces.receive(lines); repaint(); },
    draw(state) {
      if (!state.connected) { if (last.length) paint([]); if (alerts.length) paintVisitors([]); return; }
      if (dirty) {
        dirty = false;
        const origin = host.getBoundingClientRect();
        holes = controls.map(el => { const b = el.getBoundingClientRect();
          return { left: b.left - origin.left, right: b.right - origin.left, top: b.top - origin.top, bottom: b.bottom - origin.top }; });
      }
      const agents = this.agents(state.regions);
      const people = agents ? offscreenPeople({ ...state, holes, bins, agents }) : [];
      for (let i=0;i<people.length;i++)
        people[i]=clearBearing(people[i],state,holes,people[i].rx,rimY,people.slice(0,i));
      paint(people,state.size);
      paintVisitors(offscreenVisitors(state,holes,people));
      const occupied=alerts.length?[...people,...alerts]:people;
      const marks = traces.draw({...state,agents}, occupied, holes);
      places?.draw(state, marks.length ? [...occupied, ...marks] : occupied, holes);
    },
    inspect: () => ({ traces:traces.inspect(), places: places?.inspect() || [], visitors:alerts, people: last.map(({ x, y, count, approximate, angle }) => ({ x, y, count, approximate, angle })) }),
  };
}
