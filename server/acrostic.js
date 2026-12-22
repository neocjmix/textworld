import { keywordOf } from '../shared/thing-words.js';
import { wrap } from '../shared/world.js';
import { LINE_LIFE } from '../shared/short-line.js';

const syllable = /^[가-힣]$/u;
const ink = c => !!c && (!c.width || !!c.text?.trim());
const complete = (world,c) => {
  if (!c?.width) return false;
  if (c.width===1) return true;
  const tail=world.getCell(c.x+1,c.y);
  return tail?.width===0 && tail.leadX===c.x && tail.version===c.version;
};

// Read only what is still on the paper. The first two columns hold a
// vertical word. Later, separate stretches of ink can grow to its right.
// A broken wide glyph, row older than the word or second writer in the
// same stretch is ambiguous. Leave those cells alone.
function continuation(world,head,after,browserInk) {
  let first, last, gap=0, letters=0;
  for (let dx=2;dx<Math.min(46,world.width-2);) {
    const c=world.getCell(head.x+dx,head.y);
    if (!ink(c)) {
      if (++gap>1) return !first ? null : letters ? {first,last} : undefined;
      dx++; continue;
    }
    if (!complete(world,c) || c.version<=after || !browserInk(c) || first && first.author!==c.author) return;
    first??=c;
    last=c;
    if (/[\p{L}\p{N}]/u.test(c.text)) letters++;
    gap=0;
    dx+=c.width;
  }
}

export const residentInitial=c=>c?.width===2 && !!c.author && c.text!=='봇' &&
  c.group?.startsWith(c.author+':invitation:verse:')===true;
function caption(world,start) {
  const label=world.getCell(start.x,start.y-1);
  if (label?.text!=='봇' || label.version!==start.version || label.group!==start.group) return;
  const cols=Number(/:invitation:verse:(\d{1,2}):/.exec(start.group)?.[1]);
  if (!Number.isInteger(cols) || cols<4 || cols>21) return;
  for (let dx=0;dx<cols;dx++) if (world.getCell(label.x+dx,label.y)?.version!==label.version) return;
  return {x:label.x,y:label.y,cols};
}

// The starter can leave before the first neighbourhood sample. Return
// one bit with the existing commit receipt. Only the current writer's
// own third initial, still isolated, can qualify. Never publish it early.
export function finishedInitials(world,peer,seq,browserInk) {
  const last=world.getCell(peer.x-2,peer.y);
  if (!last || last.version!==seq || last.author!==peer.id || last.width!==2 ||
      !syllable.test(last.text) || !browserInk(last)) return false;
  const head=world.getCell(last.x,last.y-2);
  if (head?.author!==peer.id) return false;
  const poem=readAcrostic(world,head,browserInk,null,true);
  return !!poem && !poem.rows.some(Boolean);
}

export function readAcrostic(world,start,browserInk,active,receipt=false) {
  if (!start || start.width!==2 || !syllable.test(start.text)) return;
  const label=residentInitial(start) && caption(world,start);
  if (!label && !browserInk(start)) return;
  const get=(dx,dy)=>world.getCell(start.x+dx,start.y+dy);
  // Fast path also rules out longer columns and ordinary lines.
  if (get(0,1)?.author!==start.author || get(0,2)?.author!==start.author ||
      !label && ink(get(0,-1)) || ink(get(0,3))) return;
  const heads=[];
  for(let y=0;y<3;y++) {
    const h=get(0,y);
    if (h.width!==2 || !syllable.test(h.text) ||
        (label ? h.version!==start.version || h.group!==start.group : !browserInk(h)) ||
        ink(get(-1,y)) || ink(get(-2,y)) || !complete(world,h) ||
        h.version<(heads.at(-1)?.version ?? start.version)) return;
    heads.push(h);
  }
  const last=heads[2], word=heads.map(h=>h.text).join('');
  if (last.updatedAt-start.updatedAt>120000 || new Set(word).size<2 ||
      '가나다라마바사아자차카타파하'.includes(word) || heads.every(c=>keywordOf(c.text))) return;
  const rows=heads.map(h=>continuation(world,h,last.version,browserInk));
  if (rows.includes(undefined)) return;
  const filled=rows.filter(Boolean);
  const hands=new Set(filled.map(row=>row.first.author));
  if (!label) hands.add(start.author);
  if (!label && filled.length && hands.size<2) return;
  if (!filled.length) {
    const writer=active?.get?.(start.author);
    const written=writer?.lastInkSequence===last.version ? writer.lastInkAt : last.updatedAt;
    const age=world.now()-last.updatedAt;
    if (age>=LINE_LIFE || !receipt && !label && world.now()-written<1300) return;
  }
  const latest=Math.max(last.version,...filled.map(row=>row.last.version));
  const recent=world.now()-Math.max(last.updatedAt,...filled.map(row=>row.last.updatedAt))<LINE_LIFE;
  // A direction lasts only as long as an ordinary lone line. Once all
  // three lines are there, they stay on their street for people to see.
  return {heads,rows,hands:hands.size,latest,label,open:recent && hands.size>0 && filled.length<3};
}

// Only the selected set of visible endpoints, with no names, text or new
// identity handles. Also check both halves of each endpoint at a chunk seam.
export function missingPart(world,page,visible) {
  const absent=h=>{
    if (!visible(h)) return h;
    if (h.width===2) {
      const half={x:wrap(h.x+1,world.width),y:h.y};
      if (!visible(half)) return half;
    }
  };
  if (page.label) for (let i=0;i<page.label.cols;i++) {
    const pos={x:wrap(page.label.x+i,world.width),y:page.label.y};
    if (!visible(pos)) return pos;
  }
  for (const h of page.heads) {
    const part=absent(h);
    if (part) return part;
  }
  for (const row of page.rows) if (row) {
    const part=absent(row.first) || absent(row.last);
    if (part) return part;
  }
}
export const offeredTo=(page,id)=>page.open && page.heads[0].author!==id &&
  !page.rows.some(r=>r?.first.author===id);
export function packAcrostic(world,page,visible) {
  if (missingPart(world,page,visible)) return;
  const point=h=>[h.x,h.y,h.version];
  return [page.heads.map(point),page.rows.map(r=>r && [point(r.first),point(r.last)]),page.hands];
}
