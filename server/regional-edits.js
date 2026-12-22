import { cellKey, wrap, occupiedCell } from '../shared/world.js';
import { inkArea } from './density.js';
import { residual } from './geographic-carry.js';

export const keyOf = (x,y,size) => wrap(y,size.height)*size.width + wrap(x,size.width);
export const around = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1],[-2,0],[2,0],[0,-2],[0,2]];
export const nudge = [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1],[-2,0],[2,0],[0,-2],[0,2]];
export const occupied = (c) => c && occupiedCell(c);

// At cutover the old world is still authoritative. Rework only the changed
// cells in the private plan. Each new component has either one translation
// dictated by its neighbours, or a few possible placements in blank space.
// A failure drops this entire private plan. No repair is made to live text.
export function reconcileEdits(dirty,{from,to,positions,blanksAt,taken,cells,point,xy},plan) {
  const removals=new Map(), put=new Map(), nodes=new Map(), empty=[];
  const dest=(x,y)=>({x:wrap(x,to.width),y:wrap(y,to.height)});
  const forget=at=>{
    const key=cellKey(at.x,at.y);
    if (!cells.has(key)) return;
    const old=cells.get(key);
    removals.set(key,old);
    plan.ink-=inkArea(old);
    cells.delete(key);
  };
  const place=(c,p)=>{
    forget(p); // an old tombstone may be under new ink
    const key=cellKey(p.x,p.y);
    const next={...c,...p};
    if (next.width===0) next.leadX=wrap(p.x-1,to.width);
    plan.ink+=inkArea(next);
    put.set(key,next);cells.set(key,next);
    return next;
  };
  for (const [key,c] of dirty) {
    const previous=positions.get(key);
    const old=previous?.at || blanksAt.get(key);
    if (previous) {
      positions.delete(key);taken.delete(keyOf(old.x,old.y,to));
      plan.summary.survivingCells--;
    }
    if (old) forget(old);
    if (occupied(c)) nodes.set(key,{c,old:previous?.at});
    else empty.push({c,old});
  }

  for (const root of nodes.values()) {
    if (root.visited) continue;
    const work=[root];
    let fixed, sx=0, sy=0;
    const requireOffset=(at,x,y)=>{
      const dx=wrap(at.x-x,to.width),dy=wrap(at.y-y,to.height);
      fixed??={dx,dy};
      return dx===fixed.dx && dy===fixed.dy;
    };
    root.visited=true;root.x=root.c.x;root.y=root.c.y;
    // Lift to one copy of the torus. A new word crossing x=0 still gets a
    // single translation and a single wide-character lead/tail check.
    for (let i=0;i<work.length;i++) {
      const node=work[i];
      sx+=node.x; sy+=node.y;
      if (node.old && !requireOffset(node.old,node.x,node.y)) return;
      for (const [dx,dy] of around) {
        const x=node.x+dx, y=node.y+dy, id=keyOf(x,y,from);
        const neighbor=positions.get(id), added=nodes.get(id);
        if (neighbor && !requireOffset(neighbor.at,x,y)) return;
        if (!added) continue;
        if (added.visited) {
          if (added.x!==x || added.y!==y) return;
        } else {
          added.visited=true;added.x=x;added.y=y;work.push(added);
        }
      }
    }
    const cx=sx/work.length,cy=sy/work.length,p=xy(cx,cy);
    const dx=fixed?.dx ?? Math.round(p.x-cx), dy=fixed?.dy ?? Math.round(p.y-cy);
    // Check the other direction too: the move cannot create an adjacency
    // with a previously unrelated phrase or collapse two cells into one.
    const fits=(tx,ty)=>{
      const next=new Set();
      for (const {x,y} of work) {
        const key=keyOf(x+tx,y+ty,to);
        if (taken.has(key) || next.has(key)) return false;
        next.add(key);
        for (const [a,b] of around) {
          const other=keyOf(x+tx+a,y+ty+b,to);
          if (!taken.has(other)) continue;
          const before=positions.get(keyOf(x+a,y+b,from))?.at;
          if (!before || keyOf(before.x,before.y,to)!==other) return false;
        }
      }
      return true;
    };
    const offset=(fixed ? [[0,0]] : nudge).find(([a,b])=>fits(dx+a,dy+b));
    if (!offset) return;
    for (const node of work) {
      const {c,x,y}=node;
      const at=dest(x+dx+offset[0],y+dy+offset[1]);
      const next=place(c,at);
      if (node===root && !fixed) residual.set(next,{x:p.x-cx-dx-offset[0],y:p.y-cy-dy-offset[1]});
      positions.set(keyOf(x,y,from),{c,at});
      taken.add(keyOf(at.x,at.y,to));
      plan.summary.survivingCells++;
    }
  }
  for (const c of put.values()) {
    if (c.width===1) continue;
    const head=c.width===2?c:cells.get(cellKey(c.leadX,c.y));
    if (head?.width!==2) return;
    const tail=cells.get(cellKey(wrap(head.x+1,to.width),c.y));
    if (tail?.width!==0 || tail.leadX!==head.x || tail.version!==head.version || tail.author!==head.author) return;
  }
  for (const {c,old} of empty) {
    const at=old || point(c.x,c.y);
    const key=cellKey(at.x,at.y);
    if (!occupied(cells.get(key)) && (cells.get(key)?.version??-1)<c.version) place(c,at);
  }
  return {removals,put};
}
