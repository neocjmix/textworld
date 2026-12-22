import { cellKey, wrap } from '../shared/world.js';
import { clearPaper } from './paper-projection.js';

const closeTo = (p, q) => Math.abs(p.x - q.x) < 42 && Math.abs(p.y - q.y) < 26;

// The wire has the first cell of the reply, not its words. Follow the
// locally loaded ink up to the same two-space break as on the server.
function lineEnd({world,cells},head,visit) {
  let last=head, gap=0;
  for (let i=0; i<Math.min(44,world.width);) {
    const c=cells.get(cellKey(wrap(head.x+i,world.width),head.y));
    if (!c?.width || !c.text.trim()) {
      if (++gap>1) break;
      i++;
      continue;
    }
    visit?.(c,i);
    gap=0;
    last=c;
    i+=c.width;
  }
  return last;
}

// The visibility of a decoration is a poor test for reading. The cue may
// have no room among people. Check every printed cell, including holes in
// the middle. For a row wider than the glass, require a readable opening.
export function replyInView(state,head,onPage) {
  const {size,cell}=state;
  let firstMiss=Infinity,cols=0;
  lineEnd(state,head,(c,i)=>{
    if (firstMiss===Infinity && !onPage(c).inside) firstMiss=i;
    cols=i+c.width;
  });
  if (firstMiss===Infinity) return true;
  const capacity=(size.width-12)/cell.width;
  return cols>capacity && firstMiss>=Math.max(2,Math.min(12,Math.floor(capacity/2)));
}

// When only a fragment has reached the glass, keep a short tail in the
// margin of that row. Keep it level even near a corner. Do not cue a line
// too long for this zoom, since both ends could send the reader back and forth.
export function clippedLine(p,q,end,state,holes,avoid) {
  const {size,cell}=state;
  if (p.inside===q.inside || q.x<p.x || q.x-p.x+cell.width*end.width>size.width-12) return;
  const left=q.inside, edge=left?13:size.width-13;
  for (const dir of [1,-1]) {
    const y=p.y+dir*Math.max(15,.83*cell.height);
    if (y<10 || y>size.height-10) continue;
    const blocked=x=>holes.find(r=>x+11>r.left && x-11<r.right && y+7>r.top && y-7<r.bottom);
    const bar=blocked(edge);
    let x=edge;
    // When a line slips behind the stack of round controls, its tail
    // can still sit just inside them on that same line of paper.
    if(bar) {
      if(bar.bottom-bar.top>size.height*.6)continue;
      x=left?bar.right+14:bar.left-14;
      if(Math.abs(x-edge)>76 || blocked(x))continue;
    }
    const at={x,y};
    if (avoid.some(a=>closeTo(at,a)))continue;
    if (clearPaper(at,10,6,state)) return {...at,angle:left?Math.PI:0};
  }
}

// When the top or bottom sweeps *through* a line, a ray from the centre
// often lands in the previous row of ink. Look only in the margin of the
// arriving line. A short turn in the corner also brings the end into view.
export function acrossRim(p,q,end,state,holes,avoid) {
  const {cell,size}=state;
  const {width:w,height:h}=size, margin=Math.min(p.y,h-p.y);
  if (margin>=.38*cell.height || margin< -1.8*cell.height || p.x<0 || p.x>=w ||
      q.x<p.x || h<75) return;
  const y=p.y<h/2?13:h-13;
  const endX=q.x+(end.width-.5)*cell.width;
  // A straight vertical pull from the corner can tuck the last word
  // directly behind the toolbar. Let that first pull clear both.
  const nearDock=b=>p.y<h/2 ? b.top<90 : b.bottom>h-90;
  const right=endX>w || holes.some(b=>b.left>w/2 && endX>b.left && nearDock(b));
  const left=holes.some(b=>b.right<w/2 && p.x<b.right && nearDock(b));
  const angle=Math.atan2(p.y<h/2?-1:1,right ? .85 : left ? -.85 : 0);
  for(const dx of [0,-18,18,-34,34,-49,49,-65,65,-80,80,-98,98,-114,114]) {
    const x=p.x+dx;
    if(x<14 || x>w-14 || holes.some(b=>x+11>b.left && x-11<b.right &&
        y+11>b.top && y-11<b.bottom)) continue;
    const at={x,y};
    if (!avoid.some(a=>closeTo(at,a)) && clearPaper(at,10,10,state))
      return {...at,angle};
  }
}

// A pair or a verse only carries the beginnings of its rows. Read a few
// already-subscribed cells from each start so a clipped second line still
// gets the same short sideways cue as a question.
export function groupCut(state,heads,onPage,obstacles,avoid) {
  const {size,cell}=state;
  for(const head of heads.slice().reverse()) {
    const p=onPage(head);
    const vertical=Math.min(p.y,size.height-p.y)<.38*cell.height;
    if(!vertical && (!p.inside || p.x+cell.width*44<size.width)) continue;
    const last=lineEnd(state,head);
    const q=onPage(last);
    if (vertical) {
      const turn=acrossRim(p,q,last,state,obstacles,avoid);
      if (turn) return turn;
      continue;
    }
    if(q.x+(last.width-.5)*cell.width<=size.width)continue;
    const cut=clippedLine(p,{...q,inside:false},last,state,obstacles,avoid);
    if(cut)return cut;
  }
}
