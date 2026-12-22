import { nextDot, hitDot, confirmDot, freeRow } from './reply-dot.js';
import { stanzaAt, verseMark, drawVerse } from './acrostic.js';
import { threadMarks, drawThread } from './word-thread.js';
import { sharedMargin, drawSprig } from './shared-margin.js';
import { createReplyMemory } from './reply-memory.js';
import { cellKey, wrap } from '../shared/world.js';
import { REGION, chunkColumns } from '../shared/regions.js';
import { profileColor } from '../shared/profile-colors.js';
import { project, inkPoint, edgePosition, clearBearing, clearPaper } from './paper-projection.js';

const ns = 'http://www.w3.org/2000/svg';
const hue = index => profileColor(index)?.ink || '#535e65';
const closeTo = (p, q) => Math.abs(p.x - q.x) < 42 && Math.abs(p.y - q.y) < 26;
const traceKey = c => c.x + ',' + c.y + '/' + c.version;
const find = (s, p) => {
  const c = p && s.cells.get(cellKey(p[0], p[1]));
  return c && c.version === p[2] && c.width && c.text?.trim() ? c : null;
};
const occupied = (state,x,y) => {
  const c = state.cells.get(cellKey(wrap(x,state.world.width),wrap(y,state.world.height)));
  return c && (c.width === 0 || c.text?.trim());
};

// A reply may hold a little more of its margin on screen. The hint is
// local to this input run. It never changes a writing or movement address.
export function openingAt(state, data) {
  const {world,cursor} = state;
  if (!data) return;
  const dx = point => wrap(cursor.x-point.x+world.width/2,world.width)-world.width/2;
  // The vertical initial is part of this line. Leaving a margin from
  // the first typed cell can crop the thread off a narrow display.
  if (data[6]) {
    const poem=stanzaAt(state,data[6],find);
    const initial=poem?.heads.find((c,i)=>!poem.rows[i] && c.y===cursor.y && dx(c)===c.width);
    if (initial) return {x:initial.x,y:cursor.y};
  }
  for (const [start,end,reply] of data[0]) {
    if (reply) continue;
    const a=find(state,start), e=find(state,end);
    if (!a || !e) continue;
    const down=wrap(cursor.y-a.y,world.height);
    if ((down===1 || down===2) && dx(a)>=-3 && dx(a)<=10 ||
        !down && dx(e)>=e.width && dx(e)<=e.width+5) {
      return {x:dx(a)<0 ? cursor.x : a.x,y:cursor.y};
    }
  }
}
export const readingRoom = cols => Math.min(12, .24*cols);
export function answerShift(opening,cursor,width,cols,inset=2.7) {
  if (!opening || opening.y!==cursor.y) return 0;
  const n=wrap(cursor.x-opening.x+width/2,width)-width/2;
  return Math.max(0,Math.min(readingRoom(cols),n+Math.min(.27*cols,inset)-cols/2));
}

// When only a fragment has reached the glass, keep a short tail in the
// margin of that row. Keep it level even near a corner. Do not cue a line
// too long for this zoom, since both ends could send the reader back and forth.
function clippedLine(p,q,end,state,holes,avoid) {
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

// A subscription may arrive between two horizon samples. Keep the coarse
// direction until the next sample only while the incoming ink is still off
// the glass. The first readable matching glyph or an empty frame cancels it.
function approaching(chunk,state,onPage,palette,other) {
  if(!chunk?.cells)return false;
  if(chunk.seq<0)return true;
  let matches=false;
  for(const key of chunk.cells) {
    const c=state.cells.get(key);
    if(!c?.width || !c.text.trim())continue;
    const ink=state.regions.versions.get(c.version)?.palette;
    if(ink!==palette && (other==null || ink!==other))continue;
    if(onPage(c).inside)return false;
    matches=true;
  }
  return matches;
}

// A pair or a verse only carries the beginnings of its rows. Read a few
// already-subscribed cells from each start so a clipped second line still
// gets the same short sideways cue as a question.
function groupCut(state,heads,onPage,obstacles,avoid) {
  const {size,world,cell,cells}=state;
  for(const head of heads.slice().reverse()) {
    const p=onPage(head);
    if(!p.inside || p.x+cell.width*44<size.width)continue;
    let gap=0,last=head;
    for(let i=0;i<44;) {
      const c=cells.get(cellKey(wrap(head.x+i,world.width),head.y));
      if(!c?.width || !c.text.trim()) {
        if(++gap>1)break;
        i++;continue;
      }
      gap=0;last=c;i+=c.width;
    }
    const q=onPage(last);
    if(q.x+(last.width-.5)*cell.width<=size.width)continue;
    const cut=clippedLine(p,{...q,inside:false},last,state,obstacles,avoid);
    if(cut)return cut;
  }
}

export function traceMarks(state, data, people, holes, memory, offered) {
  const { world, camera, size, cell, regions, cursor } = state;
  const [visible, distant, groups=[], links=[], leftBehind] = data;
  const marks = [], bearings = [];
  const obstacles=state.labels?.length ? [...holes,...state.labels] : holes;
  const onPage = c => inkPoint(c,state,holes);
  const centre = c => project(c,world,camera,cell,size);
  const color = c => hue(regions.versions.get(c.version)?.palette);
  const linked=new Map();
  const threads=threadMarks(state,links,find,onPage,color,obstacles);
  const page=stanzaAt(state,data[6],find,memory);
  const poem=verseMark(state,page,obstacles,onPage,color);
  if (poem) marks.push(poem);
  // A returning writer may be several rows away, or see the word while
  // the end of the answer is still off the glass. Only the visible thread
  // carries a read receipt. Its edge can glow without starting the clock.
  if (page?.note && !poem?.note && people.length<3) {
    const joined=page.rows.filter(Boolean);
    const first=color(page.heads[0]), second=color(joined.at(-1)[0]);
    const out=[...page.heads,...joined.flat()].map(onPage).find(p=>!p.inside);
    const cut=out && !offered && groupCut(state,page.heads,centre,obstacles,people);
    if (cut) marks.push({...cut,key:'verse-back/'+traceKey(page.heads[0]),first,second,
      edge:true,cut:true,paired:true,unseen:true});
    else if (out) bearings.push({...out,color:first,second,unseen:true});
  }
  if (page && !page.note && !offered && data[6][3] && !people.length && !distant.length && !visible.length && !groups.length) {
    const out=page.heads.map(onPage).find(p=>!p.inside);
    const next=page.rows.find(Boolean);
    let cut;
    // Right beside the toolbar the word can be visible but every open
    // continuation is covered. Point along the row, without offering a
    // tap on the initial itself or panning on somebody else's behalf.
    if (state.readyForReply && cell.height>=20 && page.heads.every(h=>centre(h).inside)) {
      // A sentence can end on the last subscribed cell. Give a reader
      // the rest of that sentence, even when we cannot yet verify the
      // next twelve cells for typing. This mark never accepts a tap.
      if (next && !out) {
        const joined=page.heads.filter((_,i)=>page.rows[i]);
        cut=groupCut(state,joined,centre,obstacles,people);
        if (cut) marks.push({...cut,key:'verse-tail/'+traceKey(joined[0]),
          first:color(next[0]),edge:true,cut:true});
      }
      for (const [i,h] of page.heads.entries()) {
        if (cut || page.rows[i]) continue;
        const p=centre(h), x=p.x+2.5*cell.width;
        if (x+22<=size.width && !holes.some(b=>x+22>b.left && x-22<b.right &&
            p.y+13>b.top && p.y-13<b.bottom)) continue;
        if (!freeRow(state,{x:wrap(h.x+2,world.width),y:h.y},h)) continue;
        // Stop before the glyph. A chevron one row higher can look
        // like a pointer to the share button.
        const hint={x:(poem?.box.left ?? p.x-cell.width/2)-12,y:p.y,angle:0};
        const clear=hint.x>13 && !obstacles.some(b=>hint.x+10>b.left && hint.x-10<b.right &&
          hint.y+7>b.top && hint.y-7<b.bottom) && clearPaper(hint,10,6,state);
        if (clear && !marks.some(m=>m.box && hint.x+10>m.box.left && hint.x-10<m.box.right &&
          hint.y+7>m.box.top && hint.y-7<m.box.bottom)) {
          cut=hint;
          marks.push({...cut,key:'verse-cut/'+traceKey(h),first:color(h),edge:true,cut:true});
          break;
        }
      }
    }
    if (!cut && out) bearings.push({...out,color:color(page.heads[0]),second:next && color(next[0])});
  }
  for (const [rows,flower,invite] of groups) {
    const heads=rows.map(p=>find(state,p));
    if (heads.some(c=>!c)) continue;
    // A reader remembers the punctuation they sent. A verse on the wire
    // starts with the first glyph, often a different input operation. Only
    // use the ending of the same still-visible question and its exact reply.
    const versions=heads.map((head,i)=>{
      if (heads[i+1]) for(const [start,end,reply,resident] of visible) {
        if (resident || find(state,start)!==head || find(state,reply)!==heads[i+1]) continue;
        const e=find(state,end);
        if (e && memory.own(e.version)) return e.version;
      }
      return head.version;
    });
    const contact=memory?.together?.(versions);
    const note=contact?.note;
    // A short screen can lose the oldest rows under the top controls.
    // Keep the visible end alive without ever acknowledging an unseen row.
    const glass=heads.map(onPage);
    const hidden=glass.findLastIndex(p=>!p.inside);
    let shown=heads, room;
    for(let i=0;i<heads.length-1;i++) {
      if(i && glass[i-1].y>3*cell.height)break;
      if(i<=hidden)continue;
      const tail=i?heads.slice(i):heads;
      room=sharedMargin(state,tail,obstacles);
      if(room) {shown=tail;break;}
    }
    const knows=!note || shown===heads || note.every(id=>versions.indexOf(id)>=heads.length-shown.length);
    const off=room && knows ? null : glass.find(p=>!p.inside);
    let cut;
    if (note || invite && !contact) {
      if (people.length<3 && !marks.length && (!off || heads.every(c=>centre(c).inside)))
        cut=groupCut(state,shown,centre,obstacles,people);
      if(cut)marks.push({...cut,key:'row-cut/'+traceKey(heads.at(-1)),first:color(heads.at(-2)),
        second:color(heads.at(-1)),paired:true,edge:true,cut:true,unseen:!!note});
      else if (off) bearings.push({...off,color:color(heads.at(-2)),second:color(heads.at(-1)),unseen:!!note});
    }
    if (!room || marks.some(m=>Math.abs(m.x-room.x)<34 && m.y<room.y+room.h+28 && room.y<m.y+m.h+28)) continue;
    const colors=shown.map(color);
    const mark={...room,key:'leaf/'+shown.map(traceKey).join('/'),colors,flower:!!flower && shown.length>=3,first:colors[0],second:colors[1],paired:true};
    if (contact) mark.mine=true;
    if (note && knows && !cut) Object.assign(mark,{note,unseen:true});
    marks.push(mark);
    for (const c of shown) linked.set(traceKey(c),mark);
  }
  for (const [start, end, answer, resident, origin] of visible) {
    const a = find(state,start), e = find(state,end), b = find(state,answer);
    if (!a || !e || answer && !b) continue;
    const opener=origin && find(state,origin);
    if (opener) memory?.together?.([opener.version]);
    // A punctuated pair has a brace, not a shared margin yet. Its second
    // writer can still come back after another hand adds a third line.
    if (b && !resident) memory?.together?.([b.version]);
    if (resident && b && threads.some(t=>t.next===b)) continue;
    const p = onPage(a), q = onPage(e);
    const own=memory?.own(e.version);
    const unseen=!!b && memory?.waiting(e.version,b.version);
    const group=linked.get(traceKey(opener||a));
    // A question can itself be the reply. Its open position survives
    // below the pair without a second mark in the same margin.
    if (group && !b) continue;
    if (group && b && group===linked.get(traceKey(b))) {
      if (unseen && !group.mine) Object.assign(group,{unseen:true,note:[e.version,b.version]});
      continue;
    }
    const guide=!b && !own || b && !resident && (unseen || !own && !memory?.own(b.version));
    if (guide && !marks.length && people.length<3 && p.inside!==q.inside) {
      const cut=clippedLine(p,q,e,state,obstacles,people);
      if (cut) {
        marks.push({...cut,edge:true,cut:true,key:'cut/'+traceKey(e),first:color(e),second:b?color(b):null,paired:!!b,unseen});
        continue;
      }
    }
    if (!p.inside && !q.inside && guide) {
      bearings.push({ ...p, color:color(e), second:b?color(b):null, unseen });
    }
    if (!p.inside || marks.length >= 3) continue;
    // The narrow margin on the outside of a line belongs to its neighbours.
    // Never put a joining stroke over an occupied column or the local caret.
    const r = b && onPage(b);
    if (r && (!r.inside || Math.abs(r.y - p.y) > cell.height * 2.1)) {
      if (guide && !r.inside) bearings.push({...r,color:color(e),second:color(b),unseen});
      continue;
    }
    const lateral = b && a.y === b.y;
    const margin = !lateral && r && r.x < p.x ? b : a;
    const offset = onPage(margin).x;
    const x = Math.max(5.8, offset - cell.width * 1.18);
    const h = lateral ? 0 : r ? r.y - p.y : cell.height;
    if (offset - cell.width / 2 < 9 || p.y < 8 || p.y + h >= size.height - 7) continue;
    let busy=obstacles.some(rect=>x+5>rect.left && x-6<rect.right &&
      p.y-5<rect.bottom && p.y+Math.max(5,h)>rect.top);
    for (let i = 0; i <= Math.round(h / cell.height); i++) {
      const mx = wrap(margin.x - 1, world.width), my = wrap(a.y + i,world.height);
      if (occupied(state, mx, my) || (cursor.x === mx && cursor.y === my)) busy = true;
    }
    if (busy || marks.some(m => closeTo(m, { x, y:p.y }))) continue;
    marks.push({ key: traceKey(a) + (b ? '+' + traceKey(b) : ''), x, y:p.y, h, first:color(a),
      second:b ? color(b) : null, resident:!!resident, paired:!!b,
      ...(unseen ? {unseen:true, note:[e.version,b.version]} : {}) });
  }
  // A fresh line in a deserted neighbourhood can lead someone to the
  // paper. Once readable, let the words stand without a badge or brace.
  if (leftBehind && !leftBehind[2] && !marks.length && !threads.length && !people.length) {
    const [a,e]=leftBehind.map(c=>find(state,c));
    if (a && e) {
      const p=onPage(a),q=onPage(e);
      if (!p.inside && !q.inside) bearings.push({...p,color:color(a)});
      else if (p.inside!==q.inside) {
        const cut=clippedLine(p,q,e,state,obstacles,people);
        if (cut) marks.push({...cut,edge:true,cut:true,key:'cut/'+traceKey(e),first:color(a)});
      }
    }
  }
  const cols = chunkColumns(world.width);
  if (!marks.length && people.length < 3) for (const [index,palette,other] of distant) {
    if (regions.chunks.has(index) && !approaching(regions.chunks.get?.(index),state,onPage,palette,other)) continue;
    const x = index % cols * REGION.cols, y = Math.floor(index / cols) * REGION.rows;
    const p = onPage({ x:x + (Math.min(REGION.cols,world.width-x)-1)/2, y:y + (Math.min(REGION.rows,world.height-y)-1)/2 });
    if (!p.inside) bearings.push({ ...p, color:hue(palette), second:other!=null?hue(other):null });
  }
  const weight=p=>p.unseen ? -1 : p.second ? 1 : 0;
  if (people.length < 3) for (const p of bearings.sort((a,b) => weight(a)-weight(b) || Math.hypot(a.dx,a.dy)-Math.hypot(b.dx,b.dy))) {
    if (marks.length && !p.unseen) break;
    const rim = edgePosition(p,size,holes,22,18);
    if (!rim) continue;
    const pos = clearBearing(rim,state,holes,22,18,[...people,...marks]);
    if (!pos.crowded && !people.some(q => closeTo(pos,q)) && !marks.some(q=>closeTo(pos,q))) {
      marks.push({ ...pos, key:'rim', first:p.color, edge:true, second:p.second, unseen:!!p.unseen, paired:!!p.second });
      break;
    }
  }
  for (const {next,...thread} of threads) marks.push(thread);
  return marks;
}

function createMark() {
  const svg = document.createElementNS(ns,'svg');
  svg.classList.add('trace-mark');
  for (let i = 0; i < 2; i++) svg.append(document.createElementNS(ns, 'path'));
  return svg;
}

export function createTraceLayer(host, repaint) {
  let storage;
  try {storage=localStorage;} catch {}
  const memory=createReplyMemory(storage);
  const reading=new Map();
  const overlays=['intro','profile-panel'].map(id=>document.getElementById(id)).filter(Boolean);
  const canSee=()=>!document.hidden && !host.hidden && overlays.every(el=>el.hidden);
  function pause(node) {
    clearTimeout(reading.get(node)?.timeout);
    reading.delete(node);
  }
  function changed() {
    for(const node of reading.keys()) pause(node);
    if (canSee()) repaint();
  }
  const visibility=new MutationObserver(changed);
  for(const el of [host,...overlays]) visibility.observe(el,{attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',changed);
  function forget(node) {
    pause(node);
    node.remove();
  }
  function dwell(node,note) {
    const pending=reading.get(node);
    if (!note || !canSee()) { if (pending) pause(node); return; }
    if (pending?.id===note[0] && pending.reply===note[1]) return;
    if (pending) pause(node);
    const timeout=setTimeout(()=>{
      reading.delete(node);
      if (canSee() && node.isConnected && !host.closest('[hidden]')) {
        memory.read(...note);
        repaint();
      }
    },2800);
    reading.set(node,{timeout,id:note[0],reply:note[1]});
  }
  let data, last = [], dot;
  const hollow=document.createElement('span');
  hollow.className='reply-dot';
  hollow.hidden=true;
  host.append(hollow);
  const active = new Map();
  function clear() { data = null; last = []; dot=undefined; hollow.hidden=true; for (const node of active.values()) forget(node); active.clear(); }
  return {
    clear,
    remember:memory.remember,
    rested:(...args)=>memory.rested(...args),
    touch: event=>hitDot(dot,host,event),
    confirm: (held,event,state)=>confirmDot(held,hitDot(dot,host,event),state),
    openingAt: state => openingAt(state,data),
    receive(value) { if (!value) clear(); else data = value; },
    draw(state, people, holes) {
      if (!data) return last;
      const color=c=>hue(state.regions.versions.get(c.version)?.palette);
      dot=nextDot(state,data,memory,[...holes,...(state.labels||[])],find,color,dot);
      last = traceMarks(state, data, people, holes, memory, dot);
      if(dot) {
        hollow.style.transform='translate('+dot.x.toFixed(1)+'px,'+dot.y.toFixed(1)+'px)';
        hollow.style.color=dot.ink;
      }
      hollow.hidden=!dot;
      const used = new Set();
      for (const p of last) {
        const { key, x, y, h, first, second } = p;
        used.add(key);
        let svg = active.get(key);
        if (!svg) { svg = createMark(); host.append(svg); active.set(key,svg); }
        svg.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        dwell(svg,p.note);
        // Keep the same strokes when a returning reader finishes reading.
        // Recreating the SVG would play the opening a second time.
        svg.classList.toggle('fresh-reply',!!p.unseen);
        const sig = [first,second,h,p.angle,p.cut,p.scale,p.gap,p.colors,p.flower,p.thread,p.verse,p.kite].join(':');
        if (svg.dataset.signature === sig) continue;
        svg.dataset.signature = sig;
        svg.classList.toggle('edge', !!p.edge);
        svg.classList.toggle('paired',p.paired === true);
        if (p.thread) { drawThread(svg,p); continue; }
        if (p.verse) { drawVerse(svg,p); continue; }
        if (p.colors) { drawSprig(svg,p); continue; }
        const [a,b] = svg.children;
        a.setAttribute('stroke',first); b.setAttribute('stroke',second || first);
        if (p.edge) {
          a.setAttribute('d',p.cut?'M-5 0h.3M0 0h.3':second?'M-6 -2h.3M-1 -2h.3M4 -2h.3':'M-6 0h.3M-1 0h.3M4 0h.3');
          b.setAttribute('d',p.cut?'M4 -3l3 3-3 3':second?'M-6 3h.3M-1 3h.3M4 3h.3M9 -3l3 3-3 3':'M9 -3l3 3-3 3');
          a.setAttribute('transform','rotate(' + p.angle * 180 / Math.PI + ')');
          b.setAttribute('transform','rotate(' + p.angle * 180 / Math.PI + ')');
        } else if (h < 1) {
          a.setAttribute('d','M4 -5q-5 0-5 5'); b.setAttribute('d','M-1 0q0 5 5 5');
        } else {
          const mid = h / 2;
          a.setAttribute('d', 'M3 0 Q-2 0 -2 5 V' + (mid-4) + ' q0 4 -3 4');
          b.setAttribute('d', 'M-5 ' + mid + ' q3 0 3 4 V' + (h-5) + ' q0 5 5 5');
          if (!second) b.setAttribute('stroke-dasharray','1 4');
        }
      }
      for (const [k,n] of active) if (!used.has(k)) { forget(n); active.delete(k); }
      return dot ? [...last,dot] : last;
    },
    inspect: () => last.map(({edge,cut,paired,resident,unseen,colors,flower,thread,gap,verse,kite}) => ({edge:!!edge,...(cut?{cut:true}:{}),paired:!!paired,resident:!!resident,unseen:!!unseen,
      ...(verse ? {verse,kite} : colors ? {lines:colors.length,flower,...(gap?{bridge:true}:{})} : {}), ...(thread ? {thread:true} : {})})),
  };
}
