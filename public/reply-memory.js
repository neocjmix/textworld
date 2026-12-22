// Only versions of a few of this browser's questions or joined line starts,
// and the last head it saw. Never store the words, a peer id or a location.
// This ring is local; it is not part of a handshake, observation or request.
export const REPLIES_KEY = 'literally-replies-v1';
const day = 86400000, max = 8;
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
          version(row[0]) && Number.isSafeInteger(row[1]) && (row[2]===0 || version(row[2]))).slice(-max);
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
    saved=[...saved.slice(1-max),[n,at,0]];
    save();
  }
  return {
    remember(n,question=true) {
      if (!version(n)) return;
      if (question) { keep(n,clock()); return; }
      // A lone word is ephemeral. Promote its receipt only when a second
      // hand has actually joined it while this page is still open.
      recent.set(n,clock());
      if (recent.size>128) recent.delete(recent.keys().next().value);
    },
    together(ids) {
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
