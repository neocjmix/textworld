import { wrap } from '../shared/world.js';

const hangul=/^[가-힣]$/u;

// Only infer a repeated syllable from intact adjacent, one-word rows.
// This is not a dictionary or a score. Bind it to the same surviving ink
// as the other margin marks. All caches are discarded after one horizon.
export function wordChainReader(world,eligible) {
  const words=new Map();
  const ink=c=>c && (c.width===0 || c.text?.trim());
  function word(head) {
    if (!head || head.width!==2 || !hangul.test(head.text) || !eligible(head)) return;
    const at=i=>world.getCell(head.x+i,head.y);
    if (ink(at(-1)) || ink(at(-2))) return;
    let text='',last,newest=0;
    for (let dx=0;dx<=16;dx+=2) {
      const g=at(dx);
      if (!ink(g)) {
        if (!ink(at(dx+1)) && last!==head && last) return {head,last,text,newest};
        return;
      }
      const tail=at(dx+1);
      if (g.width!==2 || !hangul.test(g.text) || g.author!==head.author || !eligible(g) ||
          tail?.width!==0 || tail.leadX!==g.x || tail.version!==g.version) return;
      text+=g.text;
      newest=Math.max(newest,g.version);
      last=g;
    }
  }
  const read=head=>{
    if (!words.has(head)) words.set(head,word(head));
    return words.get(head);
  };
  function connect(a,b) {
    if (!a || !b || a.head.author===b.head.author || a.newest>=b.head.version ||
        a.last.text!==b.head.text || a.text===b.text ||
        wrap(b.head.y-a.head.y,world.height)!==1) return;
    return [a.last,b.head,b.last];
  }
  const before=c=>{
    const prev=world.getCell(c.x-1,c.y);
    return prev?.width===0 ? world.getCell(prev.leadX,c.y) : prev;
  };
  return {
    adjacent:(a,b)=>connect(read(a),read(b)),
    invitation(end,answer) {
      const last=before(end), arrow=last && before(last);
      if (!last || !hangul.test(last.text) || last.version!==end.version ||
          arrow?.text!=='→' || arrow.version!==end.version) return;
      return connect({head:last,last,newest:last.version},read(answer));
    },
  };
}
