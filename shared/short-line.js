import { keywordOf } from './thing-words.js';

// A recent, isolated line can be a destination in an otherwise empty
// neighbourhood. Read what remains on the paper. No excerpt, name,
// location history, separate expiry process or language model.
export const LINE_LIFE=15*60000;
const filled=c=>c && (!c.width || !!c.text?.trim());
export function shortLine(world,start,eligible,paired=false) {
  const age=world.now()-start.updatedAt;
  if (age<0 || age>=LINE_LIFE) return;
  return isolatedEnd(world,start,eligible,paired);
}

// A local draft has no author field on the wire. In that case the caller
// must verify ownership of every glyph by its own acknowledgments.
export function isolatedEnd(world,start,eligible,paired=false) {
  if (!start.width || !eligible(start)) return;
  const at=(x,y=0)=>world.getCell(start.x+x,start.y+y);
  if (at(0)?.version!==start.version || filled(at(-1)) || filled(at(-2))) return;
  // Don't draw attention away from an exchange or towards a vertical list.
  if (!paired) for (let i=-3;i<=3;i++) if (filled(at(i,-1)) || filled(at(i,1))) return;
  const limit=Math.min(26,world.width-2);
  let letters=0,text='',end;
  for(let i=0;i<=limit;) {
    const c=at(i);
    if (!filled(c)) {
      if (!filled(at(i+1))) {
        if (letters<2 || !end || text.trim().split(/\s+/u).every(keywordOf)) return;
        return end;
      }
      text+=' ';
      i++;
      continue;
    }
    if (!c.width || c.author!==start.author || !eligible(c) ||
        c.version<start.version || /[?？…]/u.test(c.text)) return;
    if (c.width===2) {
      const tail=at(i+1);
      if (tail?.width!==0 || tail.leadX!==c.x || tail.version!==c.version) return;
    }
    if (/\p{L}/u.test(c.text)) letters++;
    if (c.text==='.' && text.endsWith('..')) return;
    text+=c.text;
    end=c;
    i+=c.width;
  }
}
