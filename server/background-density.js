import { CHART } from '../shared/geography.js';

// The base chart may grow as a whole in addition to any local allocations.
// Only its own surplus can be given back. Growing other places must not start
// this clock. An older deployment may have added unequal numbers on each axis.
export const BACKGROUND='world';
export function backgroundRoom({width,height,geography}) {
  let x=width-CHART.width, y=height-CHART.height;
  for(const a of geography || []) { x-=a[2]; y-=a[3]; }
  return [Math.max(0,x),Math.max(0,y)];
}
export function sampleBackground(world,ink,now,before,policy) {
  const state={...before},size=[world.width,world.height];
  const extra=backgroundRoom(world);
  const density=ink/(size[0]*size[1]);
  const baseDensity=ink/((CHART.width+extra[0])*(CHART.height+extra[1]));
  if (density>policy.upper) state.high??=now;
  else if (!state.growing || density<=policy.target) { delete state.high; delete state.growing; }
  if (state.high!=null && now-state.high>=policy.warmupMs && density>policy.target) state.growing=true;
  if (extra.some(Boolean) && baseDensity<policy.lower && density<policy.lower) {
    if (state.low==null) { state.low=now; state.peak=extra; }
  } else { delete state.low; delete state.peak; }
  const since=state.last==null ? Infinity : now-state.last;
  // Similar changes along both axes. Even with an empty world the surplus
  // retreats in small steps and never crosses the chart or regional floors.
  const cap=size.map(n=>Math.max(1,Math.floor(n/32)));
  const max=[policy.maxWidth,policy.maxHeight];
  let vector=[0,0];
  if (state.growing && since>=policy.growEveryMs) {
    const scale=Math.sqrt(density/policy.target)-1;
    vector=size.map((n,i)=>Math.max(0,Math.min(max[i]-n,cap[i],Math.ceil(n*scale))));
  } else if (state.low!=null && now-state.low>=policy.graceMs && since>=policy.shrinkEveryMs) {
    const left=2**(-(now-state.low-policy.graceMs)/policy.halfLifeMs);
    vector=extra.map((n,i)=>Math.min(0,Math.max(-cap[i],Math.floor(state.peak[i]*left)-n)) || 0);
  }
  const delta=vector.reduce((a,b)=>Math.abs(a)>Math.abs(b)?a:b);
  return {key:BACKGROUND,state,delta:delta||0,vector,density,since:state.last??state.high??state.low};
}

export function resizeBackground(world,{vector},step) {
  const n=Math.max(...vector.map(Math.abs));
  if (!Number.isSafeInteger(step) || !step || Math.abs(step)>n ||
    vector.some(v=>!Number.isSafeInteger(v) || v*step<0)) throw new RangeError('Invalid global step');
  const extra=backgroundRoom(world);
  const [dx,dy]=vector.map((v,i)=>{
    const d=Math.trunc(v*Math.abs(step)/n);
    if (d < -extra[i]) throw new RangeError('Cannot consume local space');
    return d;
  });
  return {width:world.width+dx,height:world.height+dy,geography:world.geography || []};
}
