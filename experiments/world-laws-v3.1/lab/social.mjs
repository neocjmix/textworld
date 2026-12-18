import {limits} from './ecology.mjs';
// One resident per simulated territory. "stimulus" is one coalesced, trusted human action.
// This model does not schedule its own messages. Callers pass a pending opportunity.
export class Resident {
  constructor(game,area=418) {
    this.game=game;
    this.ceiling=limits(area,game.cfg);
    this.queue=[];
    this.lastStimulus=-1;
    this.writes=0;this.withdrawals=0;
  }
  live(piece) {return piece.cells.filter(c=>this.game.has(c));}
  compact() {this.queue=this.queue.filter(p=>this.live(p).length);}
  evict(piece) {
    this.withdrawals++;
    for(const g of this.live(piece)) this.game.drop(g);
    this.compact();
  }
  yieldSpace(x,y) {
    this.compact();
    const game=this.game;
    // This fixture has a single territory. Only reclaim matching current bot glyphs.
    while(this.queue.length && game.view(x,y).V<game.cfg.freePhrases) {
      const next=this.queue.find(g=>g.kind==='speech')??this.queue[0];
      this.evict(next);
    }
  }
  attempt({humans,mutual=false,stimulus,kind,cells,x=0,y=0,online=null}) {
    const game=this.game;
    if(!humans || !this.ceiling[kind] || stimulus<=this.lastStimulus) return 'quiet';
    this.lastStimulus=stimulus;
    this.yieldSpace(x,y);
    if(mutual || game.view(x,y,false,online).J<=1) return 'yield';
    if(cells.some(c=>Array.from({length:c.width||1},(_,i)=>game.at(c.x+i,c.y)).some(Boolean))) return 'occupied';
    const cost=cells.reduce((n,c)=>n+(c.text.trim()?c.width:0),0);
    if(cost>this.ceiling.total) return 'large';
    // Conservative preflight ignoring any space gained by future eviction.
    const rect={x,y,width:32,height:16}, staged=new Set();
    for(const c of cells)if(c.text.trim())for(let i=0;i<c.width;i++)staged.add(game.key(c.x+i,c.y));
    let slots=0;
    for(let j=y;j<y+rect.height;j++){
      let run=0;
      for(let i=x;i<x+rect.width;i++){
        if(staged.has(game.key(i,j))||game.at(i,j)) run=0;
        else if(++run===16){slots++;run=0;}
      }
    }
    if(slots<game.cfg.freePhrases)return 'yield';
    this.compact();
    while(this.queue.filter(p=>p.kind===kind).length>=this.ceiling[kind])
      this.evict(this.queue.find(p=>p.kind===kind));
    while(game.automatic+cost>this.ceiling.total && this.queue.length) this.evict(this.queue[0]);
    if(game.automatic+cost>this.ceiling.total)return 'large';
    const r=game.commit('resident',cells,{source:'automatic'});
    if(r.blocked)return 'occupied';
    this.queue.push({kind,cells:r.born});
    this.writes++;
    return 'placed';
  }
}
// A visual signal traverses at most H links. It cannot mutate any glyph or fire another action.
export function signal(start,adjacency,hops,inBounds=()=>true) {
  const reached=new Set([start]);
  let edge=[start];
  for(let n=0;n<hops && edge.length;n++){
    const next=[];
    for(const src of edge) for(const dst of adjacency.get(src)??[])
      if(inBounds(dst) && !reached.has(dst)){reached.add(dst);next.push(dst);}
    edge=next;
  }
  return [...reached];
}
