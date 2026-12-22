// Only the versions of a few of this browser's question marks and the first
// visible glyph in a reply. Never store the words, a peer id or a location.
// This ring is local; it is not part of a handshake, observation or request.
export const REPLIES_KEY = 'literally-replies-v1';
const day = 86400000, max = 8;
const version = n=>Number.isSafeInteger(n) && n>0;
export function createReplyMemory(storage,clock=Date.now) {
  let saved=[];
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
  return {
    remember(n) {
      if (!version(n)) return;
      refresh();
      if (saved.some(([id])=>id===n)) return;
      saved=[...saved.slice(1-max),[n,clock(),0]];
      save();
    },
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
