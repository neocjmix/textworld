import {V2} from './ecology.mjs';
// Candidate frozen after screen/refine. Separate entry signal from continuity and lifetime.
export const candidate=Object.freeze({...V2, countSpan:1,contextSpan:.75});
export const unseen=[70583,117893,339121,450019,579263,802573];
export function suggestion(game,x=0,y=0) {
  const w=game.boxes(x,y)[0];
  for(const width of [16,8,4])
    if(game.slots(w,null,width)>=game.cfg.freePhrases) return width;
  return 0;
}
