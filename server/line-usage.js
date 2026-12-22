import { wrap } from '../shared/world.js';
import { chunkOf } from '../shared/regions.js';
import { browserInk, residentInk } from './traces.js';

// Count an accepted choice only if the very next input put ink at that
// caret and the chosen start still exists. Never use arrival or proximity
// to infer a tap. Keep the two sources separate even in a mixed passage.
export function notePick(world,version,at,id,cells,flags) {
  if(!cells?.some(c=>c.x===at.x && c.y===at.y && c.width && c.text?.trim() && c.author===id))return;
  const above=world.getCell(at.x,at.y-1);
  if(!above || above.version!==version || !above.width || !above.text?.trim() || above.author===id)return;
  if(browserInk(above))flags.visitor=true;
  if(residentInk(above))flags.resident=true;
}

// Reduce a local packet that was already sent, never the whole map. Only
// flags reach the usage counter. Nothing ties a participant to a later visit.
export function noteLines(world,lines,id,active,visible,flags) {
  const [questions,,groups=[]]=lines;
  function cell(p) {
    const c=p && world.getCell(p[0],p[1]);
    return c?.width && c.version===p[2] ? c : undefined;
  }
  const adjacent=(a,b)=>a && b && a.author!==b.author &&
    wrap(b.y-a.y,world.height)===1 &&
    Math.abs(wrap(a.x-b.x+world.width/2,world.width)-world.width/2)<=3;
  function followed(prev) {
    flags.joined=true;
    const other=active.get(prev.author)?.peer;
    if(other && visible.has(chunkOf(other.x,other.y,world.width)))flags.live=true;
  }
  for(const [p,,q,bot] of questions) {
    const answer=cell(q);
    if(answer?.author!==id)continue;
    if(bot)flags.resident=true;
    else {
      const first=cell(p);
      if(adjacent(first,answer))followed(first);
    }
  }
  for(const [rows] of groups) {
    const heads=rows.map(cell);
    let from=0;
    for(let i=1;i<heads.length;i++) {
      const a=heads[i-1],b=heads[i];
      // E.g. a resident in the middle. Never turn this gap into a
      // human reply. A real pair can still form on the far side of it.
      if(!adjacent(a,b)) {from=i;continue;}
      if(b.author!==id)continue;
      followed(a);
      if(i-from<2)continue;
      if(heads[i-2].author===id)flags.again=true;
      const earlier=new Set(heads.slice(from,i).map(c=>c.author));
      if(earlier.size===2 && !earlier.has(id))flags.third=true;
    }
  }
}
