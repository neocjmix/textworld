const {sin,PI,hypot}=Math;
const unit=t=>Math.max(0,Math.min(t,1));
const ease=(x,a,b)=>{const t=unit((x-a)/(b-a));return t*t*(3-2*t);};

// The first part follows the bent paper. Lift the type free of it, hold its
// width long enough to read, then squeeze the leading stroke into the fold.
// A whole mouthful shares the same receipt, but each glyph arrives in turn.
export function intakePose(letter,center,index,count,time,close,reduced=false) {
  const dx=center.x-letter.x,dy=center.y-letter.y;
  const d=Math.max(1,hypot(dx,dy));
  const begin=.03+.135*index;
  const end=1.12-.115*(count-1-index);
  const f=unit((time-begin)/(end-begin));
  const freed=ease(f,0,.26);
  const tuck=ease(f,.69,1);
  const collapse=1-ease(close,.04,.92);
  const pull=(.12*ease(f,.04,.4)+.84*ease(f,.31,1))*collapse+(1-collapse);
  const surge=sin(PI*f),bend=surge*(reduced ? .25 : 1);
  const sweep=bend*(count===1?24:9);
  const fan=(index-(count-1)*.5)*surge*(reduced?20:43);
  return {
    x:letter.x+dx*pull-dy/d*sweep+fan, y:letter.y+dy*pull+dx/d*sweep,
    along:(1+(.58*freed+1.44*ease(f,.3,.74))*(reduced ? .6 : 1))*(1-.69*tuck)*collapse,
    across:(1+.56*freed)*(1-.84*ease(f,.39,.98))*collapse,
    freed,bend,opacity:(letter.opacity*(1-freed)+freed)*collapse
  };
}
