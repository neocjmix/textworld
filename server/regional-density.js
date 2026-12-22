import { coreSpan, coreSlope } from '../shared/radial-chart.js';
import { CHART, cellChart, geography } from '../shared/geography.js';
import { BACKGROUND, sampleBackground, resizeBackground } from './background-density.js';
import { DENSITY, inkArea } from './density.js';
import { browserInk, TraceIndex } from './traces.js';
import { cellKey, wrap } from '../shared/world.js';

const minute = 60_000, hour = 60 * minute, {side} = CHART, half = side/2;
const grid = CHART.width/side;
export const REGIONAL = Object.freeze({
  upper:.065, target:.04, lower:.02, solo:.13, sampleMs:15_000,
  warmupMs:3*minute, growEveryMs:6*minute, graceMs:24*hour, halfLifeMs:72*hour,
  shrinkEveryMs:3*hour, step:8, maxExtra:192, maxRegions:48,
  publishEveryMs:90_000, maxWidth:16384, maxHeight:8192,
});
export const district = p => Math.floor(p.x/side) + grid*Math.floor(p.y/side);
export const districtCenter = k => ({x:k%grid*side+half,y:Math.floor(k/grid)*side+half});
export function regionalFloor(areas) {
  return { width:DENSITY.minWidth+(areas?.reduce((n,a)=>n+a[2],0)||0),
    height:DENSITY.minHeight+(areas?.reduce((n,a)=>n+a[3],0)||0) };
}

// Estimate this square's physical area by the oriented area of a polygon
// sampled on its four sides. Use the lift so the date line is ordinary land.
export function districtArea(world,key) {
  if (!world.geography?.length) return world.width * world.height / (grid * CHART.height/side);
  const {x,y} = districtCenter(key), map = geography(world);
  const start = map.forward(x-half,y-half);
  let twice = 0, previous = start;
  for (const [i,j,dx,dy] of [[-1,-1,1,0],[1,-1,0,1],[1,1,-1,0],[-1,1,0,-1]]) {
    for (let n=1; n<=8; n++) {
      const p = map.forward(x+i*half+dx*n*side/8,y+j*half+dy*n*side/8);
      twice += (previous.x-start.x)*(p.y-start.y) - (previous.y-start.y)*(p.x-start.x);
      previous = p;
    }
  }
  return twice/2;
}

// No GPS, messages, visitor count, erased space or automated drawings in the
// demand signal. Replace a glyph in-place without double-counting CJK tails.
export class RegionalInk {
  constructor(world) { this.world = world; this.reset(); }
  reset() {
    this.epoch = this.world.epoch;
    this.heads = new Map(); this.bins = new Map(); this.total=0;
    this.areas = new Float64Array(CHART.width*CHART.height/(side*side));
    this.changed(this.world.cells.values());
  }
  // The footprint is immutable for the lifetime of this index. Populate
  // it with the first glyph (or the staged index of the next chart), so a
  // 15-second sample never has to integrate every district on the map.
  area(key) { return this.areas[key] ||= districtArea(this.world,key); }
  changed(cells) {
    const {world,bins,heads} = this;
    for (const c of cells) {
      const id = c.y*world.width+c.x;
      const old = heads.get(id);
      if (old) {
        const bin = bins.get(old.key);
        bin.total -= old.width; this.total-=old.width;
        const left = bin.by.get(old.author)-old.width;
        if (left) bin.by.set(old.author,left); else bin.by.delete(old.author);
        if (!bin.total) bins.delete(old.key);
        heads.delete(id);
      }
      const width = inkArea(c);
      if (!width || !browserInk(c)) continue;
      const key = district(cellChart(c.x,c.y,world));
      if (!this.areas[key]) this.area(key);
      const bin = bins.get(key) || {total:0,by:new Map()};
      bin.by.set(c.author,(bin.by.get(c.author) || 0)+width);
      bin.total += width; this.total+=width;
      bins.set(key,bin);
      heads.set(id,{key,width,author:c.author});
    }
  }
}

// Track high and low clocks independently. The high trigger uses the area
// actually available; to shrink, this place must itself have gone quiet.
// Neighbours growing cannot start its retreat merely by increasing that area.
export function sampleDistrict({ now, area, extra, ink, authors, before = {} }, policy = REGIONAL) {
  const s = { ...before };
  const density = ink/area;
  const local = ink / (side + .875*coreSpan(extra)) ** 2;
  const high = density > (authors >= 2 ? policy.upper : policy.solo);
  if (high) s.high ??= now;
  else if (!s.growing || density <= policy.target) { delete s.high; delete s.growing; }
  if (extra && local < policy.lower && density < policy.lower) {
    if (s.low == null) { s.low = now; s.peak = extra; }
  } else { delete s.low; delete s.peak; }
  if (s.high != null && now-s.high >= policy.warmupMs && density > policy.target) s.growing = true;
  const since = s.last == null ? Infinity : now-s.last;
  let delta = 0;
  if (s.growing && since >= policy.growEveryMs && extra < policy.maxExtra) {
    // Convert through the slope of the local span and recheck each step.
    const need = Math.ceil((Math.sqrt(ink/policy.target)-Math.sqrt(area))/(.875*coreSlope(extra)));
    delta = Math.min(policy.step,policy.maxExtra-extra,Math.max(1,need));
  } else if (s.low != null && now-s.low >= policy.graceMs && since >= policy.shrinkEveryMs) {
    const elapsed = now-s.low-policy.graceMs;
    const wanted = Math.floor(s.peak * 2 ** (-elapsed/policy.halfLifeMs));
    delta = -Math.max(0,Math.min(extra,policy.step,extra-wanted));
  }
  return { state:s, delta:delta || 0, density };
}

const saveSQL = "INSERT OR REPLACE INTO meta(key,value) VALUES('regional_clocks',?)";
export class RegionalDensity {
  constructor(world, policy = {}, traces = null) {
    this.world = world;
    this.traces = traces;
    this.policy = {...REGIONAL, maxWidth:DENSITY.maxWidth, maxHeight:DENSITY.maxHeight, ...policy};
    this.ink = new RegionalInk(world);
    this.nextAt = -Infinity;
    const raw = world.db.prepare("SELECT value FROM meta WHERE key='regional_clocks'").get();
    const saved = raw && JSON.parse(raw.value);
    this.clocks = saved?.epoch === world.epoch ? new Map(saved.list) : new Map();
    this.background = saved?.epoch === world.epoch ? saved.background || {} : {};
    this.lastPublish = saved?.published ?? -Infinity;
    this.retries = new Map();
  }
  // Build replacement indexes from the unpublished layout. Visibility and
  // density must keep consulting the live cells throughout staging.
  prepareIndexes(to, cells) {
    const world = this.world;
    const view = { ...to, cells:new Map(), epoch:world.epoch+1,
      getCell(x,y) { return cells.get(cellKey(wrap(x,to.width),wrap(y,to.height))); } };
    const ink = new RegionalInk(view), traces = this.traces && new TraceIndex(view);
    view.cells = cells;
    return {
      add(batch) {
        ink.changed(batch);
        traces?.changed(batch,true);
      },
      revise({removals,put}) {
        const final = new Map(put);
        for (const [id,c] of removals) {
          if (!final.has(id)) final.set(id,{x:c.x,y:c.y,width:1,text:''});
        }
        ink.changed(final.values());
        traces?.changed(final.values());
      },
      publish: () => {
        if (world.epoch !== view.epoch || world.cells !== cells || this.ink.epoch === world.epoch) return;
        Object.assign(this.ink,ink,{world});
        if (traces) Object.assign(this.traces,traces,{world});
      },
    };
  }
  sample(key,extra,now) {
    const bin=this.ink.bins.get(key);
    const result=sampleDistrict({ now, area:this.ink.area(key), extra,
      ink:bin?.total || 0, authors:bin?.by.size || 0, before:this.clocks.get(key) },this.policy);
    if (!extra && result.state.high == null) this.clocks.delete(key);
    else this.clocks.set(key,result.state);
    return result;
  }
  sampleWorld(now) {
    const result=sampleBackground(this.world,this.ink.total,now,this.background,this.policy);
    this.background=result.state;
    return result;
  }
  save() {
    const encoded=this.encode(this.world.epoch);
    if (this.saved===encoded) return;
    this.saved=encoded;
    this.world.enqueue(()=>this.world.statement(saveSQL).run(encoded));
  }
  // Recheck just the sampled district on the live, pre-swap chart. A late
  // recovery must cancel its low-water clock even when staging is abandoned.
  stillDue(decision,step) {
    const {key}=decision;
    if (key===BACKGROUND) {
      const next=this.sampleWorld(this.world.now());
      const to=resizeBackground(this.world,decision,step);
      const valid=next.delta*step>0 && Math.abs(to.width-this.world.width)<=Math.abs(next.vector[0]) &&
        Math.abs(to.height-this.world.height)<=Math.abs(next.vector[1]);
      if (!valid) this.save();
      return valid;
    }
    const extra=this.world.geography?.find(([x,y])=>district({x,y})===key)?.[2] || 0;
    const {delta}=this.sample(key,extra,this.world.now());
    const valid=Math.sign(delta)===Math.sign(step) && Math.abs(delta)>=Math.abs(step);
    if (!valid) this.save();
    return valid;
  }
  // An unsafe layout is not a publication. Give the next waiting area
  // its turn and back off this one independently of the pressure clocks.
  defer(decision,now=this.world.now()) {
    const {key,delta}=decision, last=this.retries.get(key);
    const sign=Math.sign(delta);
    const tries=Math.min(5,last?.sign===sign?last.tries+1:1);
    this.retries.set(key,{sign,tries,at:now,until:now+Math.min(300000,this.policy.sampleMs*2**tries)});
  }
  observe(now = this.world.now()) {
    const {world,policy} = this;
    if (world.epoch !== this.ink.epoch) this.ink.reset();
    this.nextAt = now + policy.sampleMs;
    const areas = world.geography || [];
    const allocations = new Map(areas.map(a=>[district({x:a[0],y:a[1]}),a[2]]));
    const background=this.sampleWorld(now);
    const due = background.delta ? [background] : [];
    const keys = new Set([...this.ink.bins.keys(),...allocations.keys(),...this.clocks.keys()]);
    for (const key of keys) {
      const extra = allocations.get(key) || 0;
      const {state,delta,density} = this.sample(key,extra,now);
      const change = delta > 0 ? Math.min(delta,policy.maxWidth-world.width,policy.maxHeight-world.height) :
        Math.max(delta,CHART.width-world.width,CHART.height-world.height);
      if (change && Math.sign(change) === Math.sign(delta) && (extra || areas.length < policy.maxRegions)) {
        due.push({ key, delta:change, density, since:state.last ?? (state.high ?? state.low) });
      }
    }
    this.save();
    if (this.retries.size) {
      const waiting=new Map(due.map(d=>[d.key,Math.sign(d.delta)]));
      for (const [key,attempt] of this.retries) {
        if (waiting.get(key)!==attempt.sign) this.retries.delete(key);
      }
    }
    if (now-this.lastPublish < policy.publishEveryMs) return null;
    const since=d=>Math.max(d.since,this.retries.get(d.key)?.at??-Infinity);
    return due.filter(d=>(this.retries.get(d.key)?.until??-Infinity)<=now)
      .sort((a,b) => since(a)-since(b) || b.density-a.density ||
      (a.key===BACKGROUND ? -1 : b.key===BACKGROUND ? 1 : a.key-b.key))[0] || null;
  }
  encode(epoch, clocks=this.clocks, published=this.lastPublish, background=this.background) {
    return JSON.stringify({ epoch, published:Number.isFinite(published) ? published : null, list:[...clocks], background });
  }
  // Invoked within the same transaction as installing the new cells and chart.
  transaction(key, now, to) {
    const clocks = new Map(this.clocks);
    const background=key===BACKGROUND ? {...this.background,last:now} : this.background;
    if (key!==BACKGROUND) {
      if (to.geography.some(a=>district({x:a[0],y:a[1]}) === key)) clocks.set(key,{...clocks.get(key),last:now});
      else clocks.delete(key);
    }
    const saved = this.encode(this.world.epoch+1,clocks,now,background);
    return {
      install: () => this.world.statement(saveSQL).run(saved),
      published: () => { this.retries.delete(key); this.clocks = clocks; this.background=background; this.lastPublish = now; this.saved = saved; if (this.ink.epoch !== this.world.epoch) this.ink.reset(); },
    };
  }
}

export function allocate(world, decision) {
  const {key,delta}=decision;
  if(key===BACKGROUND) return resizeBackground(world,decision,delta);
  if (!Number.isInteger(delta) || !delta) throw new RangeError('Expected a whole step');
  const a = (world.geography || []).filter(p=>district({x:p[0],y:p[1]}) !== key);
  const prev = (world.geography || []).find(p=>district({x:p[0],y:p[1]}) === key);
  const next = (prev?.[2] || 0) + delta;
  if (next < 0) throw new RangeError('Cannot remove the geographic floor');
  const {x,y} = districtCenter(key);
  if (next) a.push([x,y,next,next]);
  a.sort((p,q)=>p[1]-q[1] || p[0]-q[0]);
  return { width:world.width+delta,height:world.height+delta,geography:a };
}
