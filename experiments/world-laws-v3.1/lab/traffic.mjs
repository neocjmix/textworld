// Paired traces, same event times and compliance coins for competing policies.
// Two adjacent 32x16 squares inside a 64x32 neighborhood. No real sessions.
import {Ecology, head, line} from './ecology.mjs';
export function random(seed) {
  let k=seed>>>0;
  return ()=>((k=(Math.imul(k,1664525)+1013904223)>>>0)/4294967296);
}
export const round=n=>Math.round(n*100)/100;
export const pct=(n,d)=>d?round(100*n/d):null;
export function crowd(cfg, {seed=1,people=12,format='typed',accept=.6,turns=9,guide='local',spread=.3}={}) {
  const dice=random(seed), game=new Ecology(cfg), queue=[];
  const writers=[], active=[new Set(),new Set()], next=[0,0];
  for(let id=0;id<people;id++){
    const writer={id,side:0,prev:null};
    writers.push(writer); active[0].add(id);
    let at=dice()*850;
    for(let t=0;t<turns;t++) {
      const choice=dice();
      const burst=format==='batch' || (format==='mixed' && dice()<.45);
      const delay=850*(1+spread*(dice()*2-1));
      for(let k=0;k<8;k++) {
        if(!burst || k===0) queue.push({at,writer,t,choice,k,burst});
        at+=delay*(1+spread*(dice()*2-1));
      }
    }
  }
  queue.sort((a,b)=>a.at-b.at);
  let complete=0,prior=0,n=0,shift=0,offers=0,group=0,other=0,free=0,blind=0,loaded=0;
  let repeated=0, priorAtStart=0;
  const intact=arr=>arr?.length===8 && arr.every(g=>game.has(g));
  for(const {writer:w,t,choice,k,burst,at} of queue) {
    game.tick(at);
    if(!k) {
      const s=w.side;
      const here=game.view(s*32,0,false,active[s]);
      const away=game.view((1-s)*32,0,false,active[1-s]);
      if(t>=3) {
        if(here.V>=2) free++;
        if(active[s].size>=Math.floor(cfg.writerHeadroom*cfg.memoryLines)) {
          loaded++;
          if(here.J>0) blind++;
        }
        if(intact(w.prev)) priorAtStart++;
      }
      const offered=guide==='even' ? (active[s].size>active[1-s].size+1) :
                    guide==='local' && here.J===0 && away.J>0;
      if(offered) {
        offers++;
        if(choice<accept) {
          active[s].delete(w.id);w.side=1-s;active[w.side].add(w.id);
          shift++; if(w.moved) repeated++; w.moved=true;
        }
      }
      const index=(next[w.side]++)%32;
      w.x=32*w.side+16*(index%2); w.y=(Math.floor(index/2)*7)%16;
      w.now=[];
      if(t>=3){
        group+=active[w.side].size-1;
        if(active[w.side].size>1) other++;
      }
    }
    const pieces=burst?line(w.x,w.y):[head(w.x+k*2,w.y)];
    w.now.push(...game.commit(w.id,pieces,{ts:at}).born);
    if(burst || k===7) {
      if(t>=3) {
        complete+=+intact(w.now); prior+=+intact(w.prev); n++;
      }
      w.prev=w.now;
    }
  }
  return {n,complete,prior,shift,repeated,offers,group,other,free,blind,loaded,
          atStart:priorAtStart,written:game.stats.written,overwritten:game.stats.overwrite,
          surviving:game.ink,actors:people};
}
export function sumStats(rows) {
  const sums={};
  for(const r of rows) for(const [k,v] of Object.entries(r)) sums[k]=(sums[k]||0)+v;
  return sums;
}
export function describe(rows) {
  const r=sumStats(rows),n=r.n;
  return {samples:n,completePct:pct(r.complete,n),priorPct:pct(r.prior,n),
    startPct:pct(r.atStart,n),roomPct:pct(r.free,n),peerPct:pct(r.other,n),
    localPeers:round(r.group/n),movesPerActor:round(r.shift/r.actors),
    repeatsPerActor:round(r.repeated/r.actors),missedCrowdPct:pct(r.blind,r.loaded),
    overwritePct:pct(r.overwritten,r.written),meanInk:round(r.surviving/rows.length)};
}
