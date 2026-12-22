import { cellKey, wrap } from '../shared/world.js';
import { isolatedEnd, LINE_LIFE } from '../shared/short-line.js';
import { touchedLine } from '../shared/ink-address.js';

// Only versions of a few openings, one last quiet line and joined lines,
// and the last head it saw. Never store the words, a peer id or a location.
// This ring is local; it is not part of a handshake, observation or request.
export const REPLIES_KEY = 'literally-replies-v1';
const day = 86400000, max = 8, lone = -1;
const version = n=>Number.isSafeInteger(n) && n>0;
export function createReplyMemory(storage,clock=Date.now) {
  let saved=[];
  const recent=new Map();
  function refresh() {
    try {
      const raw=storage?.getItem(REPLIES_KEY);
      if (raw && raw.length<2048) {
        const rows=JSON.parse(raw);
        if (Array.isArray(rows)) saved=rows.filter(row=>Array.isArray(row) && row.length===3 &&
          version(row[0]) && Number.isSafeInteger(row[1]) && (row[2]===lone || row[2]===0 || version(row[2]))).slice(-max);
      }
    } catch { /* Private storage is optional. */ }
    saved=saved.filter(([,t])=>clock()>=t && clock()-t<day);
  }
  function save() {
    try {
      if (saved.length) storage?.setItem(REPLIES_KEY,JSON.stringify(saved));
      else storage?.removeItem(REPLIES_KEY);
    } catch { /* Keep this view's memory until it closes. */ }
  }
  refresh();
  save();
  function keep(n,at) {
    refresh();
    if (saved.some(([id])=>id===n)) return;
    if (saved.length>=max) saved=saved.filter(row=>row[2]!==lone);
    saved=[...saved.slice(1-max),[n,at,0]];
    save();
  }
  return {
    remember(n,opening=true) {
      if (!version(n)) return;
      if (opening) { keep(n,clock()); return; }
      // Typing alone puts no record in storage.
      recent.set(n,clock());
      if (recent.size>128) recent.delete(recent.keys().next().value);
    },
    rested(n,cursor,world,cells) {
      if (!recent.has(n)) return;
      const row=touchedLine(cursor,world,cells,true);
      if (!row?.after || (row.space||row.touched).version!==n || row.touched.version>n) return;
      const {head}=row, now=clock();
      const mine=c=>recent.has(c.version) && now>=recent.get(c.version) && now-recent.get(c.version)<LINE_LIFE;
      const getCell=(x,y)=>cells.get(cellKey(wrap(x,world.width),wrap(y,world.height)));
      const end=isolatedEnd({width:world.width,getCell},head,mine);
      if (!end || end.version!==row.touched.version || wrap(end.x+end.width+row.after-1,world.width)!==cursor.x) return;
      // Two rows from one paste would share a receipt. Never guess.
      for (const c of cells.values()) if (c.version===head.version && c.y!==head.y && c.width && c.text.trim()) return;
      refresh();
      if (this.own(head.version)) return;
      const kept=saved.filter(row=>row[2]!==lone);
      if (kept.length>=max) return;
      saved=[...kept,[head.version,recent.get(head.version),lone]];
      save();
    },
    together(ids) {
      if (ids.length>1 && saved.some(([n,,s])=>s===lone && ids.includes(n))) {
        refresh();
        const row=saved.find(([n,,s])=>s===lone && ids.includes(n));
        if (row) {row[2]=0; save();}
      }
      for (const n of ids) if (recent.has(n)) {
        const at=recent.get(n);
        recent.delete(n);
        if (clock()>=at && clock()-at<day) keep(n,at);
      }
      // The upper answer can have arrived last when hands shared a dot.
      // The stamp follows time, even when the flower follows the paper.
      const own=Math.max(0,...ids.filter(n=>this.own(n)));
      if (!own) return;
      const last=Math.max(...ids);
      return {mine:true,note:this.waiting(own,last)?[own,last]:null};
    },
    writtenHere(n) {return recent.has(n) || this.own(n);},
    own(n) {return saved.some(([id,t])=>id===n && clock()-t<day);},
    waiting(n,b) {return version(b) && saved.some(([id,t,seen])=>id===n && clock()-t<day && seen<b && b>id);},
    read(n,b) {
      if (!version(b)) return;
      refresh();
      const row=saved.find(([id])=>id===n);
      if (!row || b<=n || row[2]>=b) return;
      row[2]=b;
      save();
    },
  };
}
