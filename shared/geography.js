import { radialChart } from './radial-chart.js';

// The reference chart is the original equal-area world. A region is a
// 64-by-64 square on this chart regardless of the current tile allocation.
// An entry [x, y, width, height] is its centre and its EXTRA columns/rows.
// No place names, content, device locations or clocks enter the projection.
export const CHART = Object.freeze({ width:4096, height:2048, side:64 });
const R = CHART.side / 2;
const period = (x,n) => x - n * Math.floor(x / n);
const signed = (x,n) => x - n * Math.floor(x / n + .5);

// Compact, continuous density, with a flat central half and linear shoulders.
// Its integral goes from -.5 to .5. Subtract the uniform contribution t/L
// to make the displacement periodic and zero at the antipode.
function integral(distance, length,R) {
  const r = Math.abs(distance) / R;
  const mass = r <= .5 ? r * .5 : r >= 1.5 ? .5 : .5 - .25 * (1.5-r) ** 2;
  return Math.sign(distance) * mass - distance / length;
}
function slope(distance, length,R) {
  return Math.min(1, Math.max(0, 1.5 - Math.abs(distance) / R)) / (2*R) - 1/length;
}
function envelope(absolute, half,tail) {
  if (absolute <= half) return 1;
  if (absolute >= half + tail) return 0;
  const t = (absolute - half) / tail;
  return (1-t) * (1-t) * (1+2*t);
}

// Compose two monotone maps. Do not add a 2-D displacement vector directly:
// under extreme load that can fold one street onto another. At fixed transverse
// coordinate the baseline derivative after subtracting the linear terms is
// b = (size - total) / length > 0. A smooth cutoff's derivative costs at
// most 1.5 / reach, multiplied by each displacement (bounded by amount/2).
// Choose reach so the sum costs at most b/2. Each axis stays increasing even
// with all allocations aligned. Their Jacobian determinant is the product.
function axis(length, size, parts) {
  const scale = size / length;
  if (!parts.length) return { apply:x => x*scale, undo:x => x/scale, derivative:()=>scale };
  const total = parts.reduce((n,p) => n+p.amount,0);
  if (!(total < size)) throw new RangeError('Geographic allocation exceeds world');
  const reach=1.5*total/Math.min(1,(size-total)/length);
  // Fade in the new shoulders over one chart district. Small maps in
  // circulation (<=48 extra columns) keep exactly their old transformation.
  const influence=Math.max(0,Math.min(1,(total-48)/64));
  function weight(p,d) {
    const g=(Math.abs(d)-p.start)/reach;
    if(g<=0) return 1;
    if(g>=1) return 1-influence;
    return 1-influence*g*g*(3-2*g);
  }
  function offset(p,d) {
    return integral(d,length,p.radius)*weight(p,d);
  }
  function rate(p,d) {
    const g=(Math.abs(d)-p.start)/reach;
    const v= slope(d,length,p.radius)*weight(p,d);
    return g<=0||g>=1?v:v-Math.abs(integral(d,length,p.radius))*influence*6*g*(1-g)/reach;
  }
  // Spread the shoulders when a whole band grows at once. Combine the
  // actual contributions at this cross-section, never all cities on the
  // same meridian. A far city can therefore grow without taking local space.
  const lines=new Map();
  for (const p of parts) {
    const band=parts.reduce((n,q)=>n+Math.max(0,1-Math.abs(signed(p.cross-q.cross,p.period))/128)*q.amount,0);
    p.tail=Math.max(3*p.half,1.75*band-72);
    if(!lines.has(p.center)) lines.set(p.center,{center:p.center,sources:[]});
    lines.get(p.center).sources.push(p);
  }
  const ordered=[...lines.values()], live=[];
  let cached;
  // Hold the cross-coordinate fixed throughout an inverse solve. Consecutive
  // pixels on the same scanline can reuse these weights without allocations.
  function select(y) {
    if(y===cached) return;
    cached=y;
    live.length=0;
    for (const entry of ordered) {
      let mass=0;
      for (const p of entry.sources) {
        const cross=Math.abs(signed(y-p.cross,p.period));
        if(cross<p.half+p.tail) mass+=p.amount*envelope(cross,p.half,p.tail);
      }
      if(mass>0) {
        entry.amount=mass;
        // Widen the core sublinearly as many sources converge. The cap
        // keeps the full integral inside the periodic half-circumference.
        entry.radius=Math.min(length/3,R*Math.pow(Math.max(1,mass/112),7/8));
        entry.start=Math.max(80,entry.radius*1.5);
        live.push(entry);
      }
    }
  }
  function apply(x,y) {
    select(y);
    let value=x*scale;
    for (const p of live) value+=p.amount*offset(p,signed(x-p.center,length));
    return value;
  }
  function undo(value,y) {
    select(y);
    let x=value/scale;
    if(!live.length) return x;
    let lo=x-total/scale,hi=x+total/scale;
    // The first few Newton steps usually suffice. Bisect the bracket
    // thereafter so a near-tangent shoulder cannot keep alternating sides.
    for(let n=0;n<56;n++) {
      let f=x*scale-value,d=scale;
      for(const p of live) {
        const t=signed(x-p.center,length);
        f+=p.amount*offset(p,t);
        d+=p.amount*rate(p,t);
      }
      if(Math.abs(f)<1e-8) return x;
      if(f>0) hi=x; else lo=x;
      const next=x-f/d;
      x=n<7 && next>lo && next<hi?next:(lo+hi)/2;
    }
    return x;
  }
  function derivative(x,y) {
    select(y);
    let d=scale;
    for (const p of live) d+=p.amount*rate(p,signed(x-p.center,length));
    return d;
  }
  return {apply,undo,derivative};
}

const cache = new WeakMap();
export function geography(world) {
  const {width,height,geography:areas} = world;
  const cached = cache.get(world);
  const bands=world.projection===1;
  if (cached && cached.width===width && cached.height===height && cached.areas===areas && cached.bands===bands) return cached;
  if(areas?.length && !bands) {
    const map=radialChart(world,CHART);
    map.bands=false;
    cache.set(world,map);
    return map;
  }
  const a = areas || [];
  const xAxis = axis(CHART.width, width, a.filter(p=>p[2]).map(([x,y,w]) =>
    ({center:x, amount:w, cross:y, half:R, period:CHART.height})));
  const yAxis = axis(CHART.height, height, a.filter(p=>p[3]).map(([x,y,w,h]) => {
    const cross = xAxis.apply(x,y);
    // Cover the enlarged core even if several neighbouring areas also grew.
    const half = Math.max(xAxis.apply(x+R,y)-cross,cross-xAxis.apply(x-R,y));
    return {center:y, amount:h, cross, half, period:width};
  }));
  const map = { width,height,areas,bands,
    forward(x,y) { const X = xAxis.apply(x,y); return {x:X, y:yAxis.apply(y,X)}; },
    inverse(X,Y) { const y = yAxis.undo(Y,X); return {x:xAxis.undo(X,y), y}; },
    area(x,y) { return xAxis.derivative(x,y)*yAxis.derivative(y,xAxis.apply(x,y)); },
  };
  cache.set(world,map);
  return map;
}

export function chartCell(x,y,world) {
  const p = geography(world).forward(x,y);
  return { x:period(Math.floor(p.x),world.width), y:period(Math.floor(p.y),world.height) };
}
export function cellChart(x,y,world) {
  const p = geography(world).inverse(x+.5,y+.5);
  return { x:period(p.x,CHART.width), y:period(p.y,CHART.height) };
}
export function reproject(point,from,to) {
  const p = cellChart(point.x,point.y,from);
  return chartCell(p.x,p.y,to);
}

// A link remembers the centre of the *map cell*. It never uses the original
// GPS reading. Keep x/y for readers that predate the variable-scale chart.
export function addressOf(point,world) {
  const p = cellChart(point.x,point.y,world);
  return new URLSearchParams({ x:point.x, y:point.y,
    at:Math.floor(p.x*1024).toString(36) + '.' + Math.floor(p.y*1024).toString(36) }).toString();
}
export function readAddress(params,world) {
  if (!params.has('x') || !params.has('y')) return null;
  const x = Number(params.get('x')), y = Number(params.get('y'));
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return null;
  return readPlace(params,world) || {x,y};
}
export function readPlace(params,world) {
  const token = params.get('at');
  if (/^[0-9a-z]{1,6}\.[0-9a-z]{1,6}$/.test(token || '')) {
    const [a,b] = token.split('.').map(t => (parseInt(t,36)+.5)/1024);
    if (a < CHART.width && b < CHART.height) return chartCell(a,b,world);
  }
  return null;
}
