import { occupiedCell, writePlan } from '../shared/world.js';
import { browserInk } from './traces.js';

// A small explicit vocabulary for one local response. These are calls into
// empty space, not synonyms searched inside arbitrary sentences. Never quote
// a visitor, address them by name or turn the line into another data source.
const call=/^(?:안녕(?:하세요|하세여|하십니까)?|ㅎㅇ|하이|여보세요|반가워(?:요)?|(?:여기 *)?(?:아무|누구|사람|다들) *(?:있(?:어|어요|나|나요|냐|니|습니까)|없(?:어|어요|나|나요|냐|니|습니까)|계세요)|계세요|hello|hi)[!?！？~. …]{0,3}$/iu;
export const greetings=Object.freeze([
  '봇·안녕, 다음 역은…','봇·안녕. 저 별은…',
  '봇·반가워, 여기는…','봇·안녕! 파도→도…',
]);

// Let a single drawing open onto a story when the paper has gone quiet.
// Only exact, standalone nouns. Never inspect arbitrary sentence contents,
// repeat a visitor's text, or turn a list of drawings into a chain of clues.
const stories=new Map([
  ['나무',['봇·그늘에 남은 건…','봇·가지에 걸린 건…']],
  ['집',['봇·문을 열었더니…','봇·빈방에서 난 소리…']],
  ['꽃',['봇·향기를 따라가니…','봇·새 꽃말은 뭘까?']],
  ['물',['봇·물 위로 떠온 건…','봇·병 속의 쪽지엔…']],
  ['길',['봇·모퉁이를 도니…','봇·발자국의 끝엔…']],
]);

// Scan only the paper immediately behind the waiting cursor. Even a
// half-erased CJK pair, a neighbouring word or an older draft cancels it.
export function loneCall(w,visitor,now) {
  const {peer:p,lastInkAt:at}=visitor;
  if (!p.id || at==null || now-at<10000 || now-at>30000 || visitor.settledAt!==at) return;
  if (occupiedCell(w.getCell(p.x,p.y)) || occupiedCell(w.getCell(p.x+1,p.y))) return;
  let text='',x=p.x,latest=-Infinity,version=0;
  while (x>0 && x>p.x-21) {
    const c=w.getCell(x-1,p.y);
    if (!occupiedCell(c)) break;
    const glyph=c.width===0?w.getCell(c.leadX,p.y):c;
    if (!glyph || glyph.x+glyph.width!==x || glyph.version!==c.version ||
      glyph.author!==p.id || !browserInk(glyph) || at-glyph.updatedAt>30000 ||
      (glyph.width===2 && c.width!==0)) return;
    latest=Math.max(latest,glyph.updatedAt);
    version=Math.max(version,glyph.version);
    text=glyph.text+text;
    x=glyph.x;
  }
  // Change clocks are shared for up to five seconds. Confirm the actual
  // committed sequence instead of relying on clock equality.
  if (visitor.lastInkSequence!=null ? version!==visitor.lastInkSequence : Math.abs(latest-at)>5000) return;
  if (x===p.x || occupiedCell(w.getCell(x-1,p.y)) || occupiedCell(w.getCell(x-2,p.y))) return;
  if (call.test(text)) return {x,y:p.y};
  const story=stories.get(text);
  if (!story || now-(visitor.sawOtherInkAt??-Infinity)<45000) return;
  // Never finish an existing line, list or verse on someone's behalf.
  for(let i=x-2;i<p.x+2;i++)if(occupiedCell(w.getCell(i,p.y-1)))return;
  return {x,y:p.y,story};
}

export function underneath(w,start,area,inside,random) {
  const choices=start.story || greetings;
  const text=choices[Math.floor(random()*choices.length)];
  const x=start.x,y=start.y+1;
  const width=writePlan(text,0,0,w).cursor.x;
  // Reserve neither row. Decline a space that is not already clear all
  // the way down to the start of the next visitor's line.
  for (const row of [y,y+1]) for (let dx=-2;dx<=(row===y?width:10);dx++) {
    if (occupiedCell(w.getCell(x+dx,row)) || dx>=0 && !inside({x:x+dx,y:row},area)) return;
  }
  return {x,y,text};
}
