// Offline semantics for Literally. Consume normalized, trusted, atomic engine changes.
// No transport, clock, file I/O, production mutation, or character-width inference here.
import { Forager } from './forager.mjs';
export const V2 = Object.freeze({
  memoryLines:10, writerHeadroom:.80, freePhrases:2, signalHops:2,
  botFootprint:1, careSteps:2, forageEvery:64, targetDensity:.04,
  countSpan:.5, contextSpan:.5, relief:2, elastic:0, openFloor:0, rowGuard:false, renewedGrace:false, limit:Math.floor(4096*2048*.04), mode:'event'
});
const mod = (i,n) => ((i%n)+n)%n;
export const L=16;
export function age(g) { return Math.max(0,g.r-g.h+g.d); }
export function opacity(g) { return [1,1,1,1,1,.86,.72,.58,.44,.30][age(g)] ?? 0; }
export function head(x,y,text='가',width=2) {return {x,y,text,width};}
export function line(x,y,n=8) {
  return Array.from({length:n},(_,i)=>head(x+2*i,y));
}
export function limits(area, cfg) {
  const p=Math.max(1,Math.sqrt(area/418))*cfg.botFootprint;
  return {sticker:Math.round(4*p), speech:Math.round(1.55*p), total:Math.ceil(96*p)};
}
export function guide(V,A,B,cfg) {
  return Math.max(0,Math.min(Math.floor(V/cfg.freePhrases),Math.floor(cfg.writerHeadroom*B/L)-A));
}
export function densityBand(targetDensity) {
  return {lower:targetDensity*.5,target:targetDensity,upper:targetDensity*1.625};
}

export class Ecology {
  constructor(cfg={}, width=1024, height=512) {
    this.cfg=Object.freeze({...V2,...cfg});
    const c=this.cfg;
    if (typeof c.renewedGrace!=='boolean' || typeof c.rowGuard!=='boolean' || ![c.memoryLines,c.freePhrases,c.signalHops,c.careSteps,c.forageEvery,c.limit].every(Number.isSafeInteger) ||
      !(c.memoryLines>=8 && c.memoryLines<=16 && c.writerHeadroom>=.6 && c.writerHeadroom<=.95 &&
        c.freePhrases>=1 && c.freePhrases<=4 && c.signalHops>=0 && c.signalHops<=3 &&
        c.careSteps>=0 && c.careSteps<=2 && (c.forageEvery===0 || c.forageEvery>=32 && c.forageEvery<=256) &&
        c.targetDensity>=.03 && c.targetDensity<=.05 && c.botFootprint>=0 && c.botFootprint<=1.5 &&
        [0,.25,.5].includes(c.openFloor) && c.elastic>=0 && c.elastic<=1 && c.countSpan>0 && c.countSpan<=2 && c.contextSpan>=.5 && c.contextSpan<=1 && c.relief>=2 && c.relief<=3 && c.limit>=1 && ['event','ttl'].includes(c.mode)))
      throw Error('Invalid policy');
    this.width=width; this.height=height;
    this.grid=new Map(); this.all=new Set(); this.windows=new Map();
    this.sectors=new Map(); this.traces=new Map();
    this.forager=new Forager(c.forageEvery);
    this.seq=0; this.epoch=0; this.ink=0; this.automatic=0;
    this.stats={written:0,overwrite:0,weather:0,limit:0,bite:0,ttl:0,care:0,autoBlocked:0};
  }
  key(x,y){ return mod(y,this.height)*this.width + mod(x,this.width); }
  at(x,y){ return this.grid.get(this.key(x,y)); }
  has(g){ return this.all.has(g); }
  zone(x,y){ return Math.floor(x/32)+':'+Math.floor(y/16); }
  // Four overlapping windows at each scale. Division adjusts after non-integral resizing.
  boxes(x,y) {
    const result=[];
    for (const step of [16,32]) {
      const nx=Math.max(2,Math.round(this.width/step)),ny=Math.max(2,Math.round(this.height/(step/2)));
      const i=Math.floor(x*nx/this.width),j=Math.floor(y*ny/this.height);
      for(let a=i;a>=i-1;a--) for(let b=j;b>=j-1;b--) {
        const u=mod(a,nx),v=mod(b,ny),id=step+'/'+u+'/'+v;
        let w=this.windows.get(id);
        if (!w) {
          const x0=Math.ceil(u*this.width/nx),y0=Math.ceil(v*this.height/ny);
          const width=Math.ceil((u+2)*this.width/nx)-x0,height=Math.ceil((v+2)*this.height/ny)-y0;
          w={x:x0,y:y0,width,height,large:step===32,live:new Set(),
             B:Math.round(this.cfg.memoryLines*L*Math.sqrt(width*height/512))};
          this.windows.set(id,w);
        }
        result.push(w);
      }
    }
    return result;
  }
  slots(w,ignore=null, length=L, publicOnly=false, stop=Infinity) {
    let v=0;
    for (let row=0;row<w.height;row++) {
      const y=mod(w.y+row,this.height)*this.width;
      let run=0;
      for(let col=0;col<w.width;col++){
        const g=this.grid.get(y+mod(w.x+col,this.width));
        if (g && (!publicOnly || g.source==='public') && !ignore?.includes(g)) run=0;
        else if(++run===length) {v++; if(v>=stop)return v; run=0;}
      }
    }
    return v;
  }
  view(x,y,large=false,online=null) {
    const w=this.boxes(x,y).find(w=>w.large===large);
    const V=this.slots(w), B=w.B, seen=new Set(), list=[...w.live];
    let n=0;
    for(let j=list.length-1;j>=0 && n<this.cfg.countSpan*B;) {
      const version=list[j].version;
      do {
        const g=list[j--];
        if(!online || online.has(g.author)) seen.add(g.author);
        n+=g.width;
      } while(j>=0 && list[j].version===version);
    }
    return {V,A:seen.size,B,J:guide(V,seen.size,B,this.cfg)};
  }
  add(g) {
    this.all.add(g);
    for(let r=0;r<g.width;r++) this.grid.set(this.key(g.x+r,g.y),g);
    if(g.source==='public') {
      this.ink+=g.width;
      g.zone=this.zone(g.x,g.y);
      if(!this.sectors.has(g.zone)) this.sectors.set(g.zone,new Set());
      this.sectors.get(g.zone).add(g);
      g.windows=this.boxes(g.x,g.y);
      for(const w of g.windows) w.live.add(g);
    } else this.automatic+=g.width;
  }
  drop(g,reason) {
    if(!this.all.delete(g)) return;
    for(let r=0;r<g.width;r++) this.grid.delete(this.key(g.x+r,g.y));
    if(g.source==='public') {
      this.forager.invalidate(g);
      this.sectors.get(g.zone).delete(g);
      this.ink-=g.width;
      for(const w of g.windows) w.live.delete(g);
      if(reason) this.stats[reason]+=g.width;
    } else this.automatic-=g.width;
  }
  // Server derives origin. The fixture caller supplies trusted source and a total order.
  commit(author,cells,{source='public',version=this.seq+1,epoch=this.epoch,ts=0}={}) {
    if(epoch!==this.epoch || version<=this.seq) return {ignored:true,born:[],gone:[]};
    const touched=new Set(), arrivals=[], owned=new Set(), zones=new Set();
    for(const c of cells) {
      const width=c.width??1, x=mod(c.x,this.width),y=mod(c.y,this.height);
      for(let i=0;i<Math.max(1,width);i++) {
        const old=this.at(x+i,y);
        if(old) touched.add(old);
      }
      if(!width || !c.text?.trim()) continue;
      if(![1,2].includes(width)) throw Error('Unsupported width');
      for(let i=0;i<width;i++) {
        const k=this.key(x+i,y);
        if(owned.has(k)) throw Error('Supply the final, normalized atomic write plan');
        owned.add(k);
      }
      arrivals.push({x,y,text:c.text,width,version,source,author,r:0,h:0,d:0,warned:false,protected:false,ts});
    }
    if(source!=='public' && [...touched].some(g=>g.source==='public')){
      this.stats.autoBlocked++;
      return {blocked:true,born:[],gone:[]};
    }
    this.seq=version;
    for(const g of touched) {
      if(source==='public' && g.source==='public' && g.author!==author) zones.add(g.zone);
      this.drop(g,'overwrite');
    }
    const dirty=new Set(), currentZones=new Set();
    for(const g of arrivals) {
      this.add(g);
      if(g.source==='public'){
        currentZones.add(g.zone);
        this.stats.written+=g.width;
        for(const w of g.windows) dirty.add(w);
        for(const h of [this.at(g.x-1,g.y),this.at(g.x+g.width,g.y)])
          if(h?.source==='public' && h.author!==author) zones.add(g.zone);
      }
    }
    const gone=dirty.size && this.cfg.mode==='event' ? this.weather(dirty) : [];
    for(const zone of currentZones) {
      const trace=this.traces.get(zone);
      if(trace) {
        let n=0;
        for(const g of this.sectors.get(zone)) if(g.version>trace.version) n+=g.width;
        if(n>=this.cfg.memoryLines*L) this.traces.delete(zone);
      }
    }
    for(const z of zones) this.mark(z,'edit');
    return {born:arrivals,gone};
  }
  mark(zone,kind) { this.traces.set(zone,{kind,version:this.seq}); }
  heart(x,y,actor,version,epoch=this.epoch) {
    const g=this.at(x,y);
    if(!g || g.source!=='public' || g.h || !this.cfg.careSteps ||
      this.epoch!==epoch || g.version!==version || this.cfg.mode==='ttl') return false;
    g.h=this.cfg.careSteps; this.stats.care+=g.width;
    if(g.author!==actor) this.mark(g.zone,'heart');
    return true;
  }
  // Preflight before a user-confirmed stretch of up to eight columns.
  careRun(x,y,actor,preview,epoch) {
    if(this.epoch!==epoch || !preview.length) return false;
    let span=0;
    const target=[];
    for(const v of preview) {
      const g=this.at(x+span,y);
      if(!g || g.x!==mod(x+span,this.width) || g.version!==v ||
         g.source!=='public' || (span+=g.width)>8) return false;
      target.push(g);
    }
    for(const g of target) this.heart(g.x,y,actor,g.version,epoch);
    return true;
  }
  // Experimental local loan. Purely spatial, ignores bots and presence.
  effectiveBudget(w,list) {
    w.relief=this.cfg.relief;
    if(!this.cfg.elastic || w.large || list.length<6) return w.B;
    let n=0;
    const authors=new Set();
    for(let i=list.length-1;i>=0 && n<w.B;) {
      const v=list[i].version;
      do { const g=list[i--]; n+=g.width; authors.add(g.author); }
      while(i>=0 && list[i].version===v);
      if(authors.size>=6) break;
    }
    if(authors.size<6)return w.B;
    const reserve=this.cfg.freePhrases;
    const v=this.slots(w,null,L,true,reserve+8);
    if(v<reserve) w.relief=Math.max(2,w.relief-this.cfg.openFloor*(reserve-v)/reserve);
    return Math.round(w.B*(1+this.cfg.elastic*Math.max(0,v-reserve)/8));
  }
  // One simultaneous retirement pass. Each window sees the same post-edit snapshot.
  weather(dirty) {
    const changed=new Set(), eligible=[], anchors=new Map();
    for(const w of dirty) {
      const a=[...w.live], recent=new Set(), own=new Map(), B=this.effectiveBudget(w,a);
      const rows=this.cfg.rowGuard ? new Map() : null;
      // Only live post-trigger public heads count. Reusing one address never adds weight.
      let n=0;
      for(let j=a.length-1;j>=0;) {
        const end=j,version=a[j].version;
        while(j>=0 && a[j].version===version) j--;
        for(let k=end;k>j;k--) {
          const g=a[k], s=own.get(g.author)??0;
          if(n<this.cfg.contextSpan*B) recent.add(g.author);
          const active=recent.has(g.author);
          const protectedNow=active && s<L;
          // A third different row cannot hold a tail of the previous-phrase discount.
          const ys=rows?.get(g.author);
          const priorAllowed=!ys || ys.size<2 || ys.has(g.y);
          let r=protectedNow ? 0 : Math.floor(10*n/(B*(active && s<2*L && priorAllowed?w.relief:1)));
          if(g.grace?.box===w && r<12) {
            const t=g.grace;
            let since=0;
            for(let i=a.length-1;i>=0 && a[i].version>t.seq;i--)since+=a[i].width;
            r=Math.max(r,t.raw+Math.floor(10*since/t.budget));
          }
          if(this.cfg.renewedGrace && g.h && !g.grace && r>=10) {
            const ix=g.windows.indexOf(w);
            const best=anchors.get(g);
            if(!best || r>best.raw || (r===best.raw && ix<best.ix))
              anchors.set(g,{raw:r,ix,box:w,seq:this.seq,budget:B});
          }
          if(!changed.has(g)){g.protected=false; changed.add(g);}
          g.protected ||= protectedNow;
          if(r>g.r){
            if(g.r<7 && r>=7) eligible.push(g);
            g.r=r;
          }
        }
        for(let k=end;k>j;k--) {
          const g=a[k];
          if(rows){
            let ys=rows.get(g.author);
            if(!ys) rows.set(g.author,ys=new Set());
            // All rows tied in a version are treated equally.
            if(ys.size<2 || ys.cut===version) {
              ys.add(g.y);
              if(ys.size===2) ys.cut=version;
            }
          }
          n+=g.width; own.set(g.author,(own.get(g.author)??0)+g.width);
        }
      }
    }
    for(const [g,anchor] of anchors) if(age(g)<10)g.grace=anchor;
    const proposals=this.forager.resolve(this,dirty);
    for(const p of proposals) {
      if(!p.group.every(g=>this.has(g) && g.r===9 && !g.d && g.warned)) continue;
      this.forager.bites++;
      for(const g of p.group){
        g.d=1; this.forager.bitWidth+=g.width;
        if(g.h) this.forager.saved+=g.width;
      }
      if(p.group.every(g=>!g.h)) this.forager.opened++;
    }
    const gone=[];
    for(const g of changed) if(age(g)>=10) {
      const why=g.d && g.r-g.h<10?'bite':'weather';
      this.drop(g,why); gone.push(g);
    }
    while(this.ink>this.cfg.limit) {
      let version;
      for(const g of this.all) {
        if(g.source!=='public') continue;
        if(version!==undefined && g.version!==version) break;
        version=g.version;
        this.drop(g,'limit'); gone.push(g);
      }
    }
    if(this.cfg.forageEvery) {
      for(const g of eligible) if(this.has(g)) this.forager.earned(g.zone,g.width);
      this.forager.propose(this,dirty);
    }
    return gone;
  }
  tick(now) {
    if(this.cfg.mode!=='ttl') return;
    for(const g of this.all) if(g.ts+900000<=now) this.drop(g,'ttl');
  }
  // Expected remap from the engine. Confirm g's version and width at the destination.
  remap(width,height,epoch,seq,map,read) {
    if(epoch<=this.epoch) throw Error('Stale epoch');
    const old=[...this.all], marks=[...this.traces];
    const keep=[];
    for(const g of old){
      const p=map(g.x,g.y), c=p && read(p.x,p.y);
      if(c?.version===g.version && c.width===g.width && c.text===g.text)
        keep.push({...g,x:p.x,y:p.y,windows:undefined,protected:false});
    }
    this.width=width;this.height=height;this.epoch=epoch;this.seq=seq;
    this.grid.clear();this.all.clear();this.windows.clear();this.sectors.clear();
    this.traces.clear();this.forager.clear();this.ink=0;this.automatic=0;
    for(const g of keep){
      this.add(g);
      if(g.grace)g.grace={...g.grace,box:g.windows[g.grace.ix]};
    }
    for(const [zone,t] of marks) {
      const [x,y]=zone.split(':').map(Number),p=map(x*32,y*16);
      if(p) {const k=this.zone(p.x,p.y);if((this.traces.get(k)?.version??-1)<t.version)this.traces.set(k,t);}
    }
  }
}
