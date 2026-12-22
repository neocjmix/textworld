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
function integral(distance, length) {
  const r = Math.abs(distance) / R;
  const mass = r <= .5 ? r * .5 : r >= 1.5 ? .5 : .5 - .25 * (1.5-r) ** 2;
  return Math.sign(distance) * mass - distance / length;
}
function slope(distance, length) {
  return Math.min(1, Math.max(0, 1.5 - Math.abs(distance) / R)) / (2*R) - 1/length;
}
function envelope(absolute, half) {
  if (absolute <= half) return 1;
  if (absolute >= half * 4) return 0;
  const t = (absolute - half) / (3*half);
  return (1-t) * (1-t) * (1+2*t);
}

// Compose two monotone maps. Do not add a 2-D displacement vector directly:
// under extreme load that can fold one street onto another. At fixed transverse
// coordinate, every derivative is at least (size - sum(extra)) / reference.
// The same proof applies in reverse order to the inverse.
function axis(length, size, parts) {
  const scale = size / length;
  if (!parts.length) return { apply:x => x*scale, undo:x => x/scale };
  const total = parts.reduce((n,p) => n+p.amount,0);
  if (!(total < size)) throw new RangeError('Geographic allocation exceeds world');
  function apply(x, y) {
    let value = x * scale;
    for (const p of parts) {
      const cross = Math.abs(signed(y - p.cross, p.period));
      if (cross < p.half*4) value += p.amount * envelope(cross,p.half) * integral(signed(x - p.center,length),length);
    }
    return value;
  }
  function undo(value, y) {
    let x = value / scale;
    // Signed displacements have magnitude <= total/2. Work on the lift to
    // the real line, including across longitude 180 and the polar seam.
    let lo = x - total / scale, hi = x + total / scale;
    for (let n = 0; n < 42; n++) {
      let f = x * scale - value, d = scale;
      for (const p of parts) {
        const cross = Math.abs(signed(y - p.cross,p.period));
        if (cross >= p.half*4) continue;
        const t = signed(x - p.center,length);
        const amount = p.amount * envelope(cross,p.half);
        f += amount * integral(t,length);
        d += amount * slope(t,length);
      }
      if (Math.abs(f) < 1e-8) return x;
      if (f > 0) hi = x; else lo = x;
      const next = x - f/d;
      x = next > lo && next < hi ? next : (lo+hi)/2;
    }
    return x;
  }
  return { apply, undo };
}

const cache = new WeakMap();
export function geography(world) {
  const {width,height,geography:areas} = world;
  const cached = cache.get(world);
  if (cached && cached.width === width && cached.height === height && cached.areas === areas) return cached;
  const a = areas || [];
  const xAxis = axis(CHART.width, width, a.filter(p=>p[2]).map(([x,y,w]) =>
    ({center:x, amount:w, cross:y, half:R, period:CHART.height})));
  const yAxis = axis(CHART.height, height, a.filter(p=>p[3]).map(([x,y,w,h]) => {
    const cross = xAxis.apply(x,y);
    // Cover the enlarged core even if several neighbouring areas also grew.
    const half = Math.max(xAxis.apply(x+R,y)-cross,cross-xAxis.apply(x-R,y));
    return {center:y, amount:h, cross, half, period:width};
  }));
  const map = { width,height,areas,
    forward(x,y) { const X = xAxis.apply(x,y); return {x:X, y:yAxis.apply(y,X)}; },
    inverse(X,Y) { const y = yAxis.undo(Y,X); return {x:xAxis.undo(X,y), y}; },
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
  const token = params.get('at');
  if (/^[0-9a-z]{1,6}\.[0-9a-z]{1,6}$/.test(token || '')) {
    const [a,b] = token.split('.').map(t => (parseInt(t,36)+.5)/1024);
    if (a < CHART.width && b < CHART.height) return chartCell(a,b,world);
  }
  return {x,y};
}
