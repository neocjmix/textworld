import { cellKey, wrap } from '../shared/world.js';
import { project } from './paper-projection.js';

// A few strokes appear only in the spare paper beside aligned, alternating
// lines. No stored plants, words to learn, buttons or write operations.
export function sharedMargin(state, heads, holes) {
  const {world,camera,cell,size,cursor,cells,peers}=state;
  const page=head=>project(head,world,camera,cell,size);
  const points=heads.map(page);
  if (points.some((p,i)=>!p.inside || Math.abs(p.y-points[0].y-i*cell.height)>1)) return;
  const left=points.reduce((k,p,i)=>p.x<points[k].x?i:k,0);
  const scale=Math.min(1.25,cell.width/9);
  const x=points[left].x-2.35*cell.width, y=points[0].y;
  const h=(heads.length-1)*cell.height;
  const box={left:x-14*scale,right:x+13*scale,top:y-23*scale,bottom:y+h+8*scale};
  if (box.left<3 || box.top<3 || box.bottom>size.height-3 ||
      holes.some(b=>b.left<box.right && b.right>box.left && b.top<box.bottom && b.bottom>box.top)) return;
  for (const peer of peers?.values() || []) {
    const p=page(peer);
    if(p.x+7>box.left && p.x-7<box.right && p.y-28<box.bottom && p.y+14>box.top) return;
  }
  for (let i=1;i<=4;i++) for(let j=-1;j<heads.length;j++) {
    const X=wrap(heads[left].x-i,world.width), Y=wrap(heads[0].y+j,world.height);
    const c=cells.get(cellKey(X,Y));
    if (cursor.x===X && cursor.y===Y || c && (c.width===0 || c.text?.trim())) return;
  }
  return {x,y,h,scale,box};
}

const ns='http://www.w3.org/2000/svg';
export function drawSprig(svg,{colors,h,scale,flower}) {
  svg.replaceChildren();
  svg.classList.add('sprig');
  const g=document.createElementNS(ns,'g');
  svg.append(g);
  g.setAttribute('transform','scale('+scale+')');
  const stroke=(ink,d,fill=false,angle=0)=>{
    const line=document.createElementNS(ns,'path');
    line.setAttribute('stroke',ink);
    line.setAttribute('d',d);
    if (angle) line.setAttribute('transform','rotate('+angle+' 0 -10)');
    if (fill) {
      line.setAttribute('fill',ink);
      line.setAttribute('fill-opacity','.16');
    }
    g.append(line);
  };
  const height=h/scale, step=height/(colors.length-1);
  for (let i=0; i<colors.length;i++) {
    const top=i===0?-8:step*(i-.5);
    const bottom=i===colors.length-1?height+4:step*(i+.5);
    const mid=i*step;
    const sign=i%2?1:-1;
    stroke(colors[i],`M0 ${bottom} C${-sign*3} ${bottom-6},${sign*4} ${top+4},0 ${top}`);
    stroke(colors[i],`M0 ${mid+3} q${sign*3} -8 ${sign*11} -8 q${-sign*3} 8 ${-sign*11} 8Z`,true);
    stroke(colors[i],`M${sign*3} ${mid+1}l${sign*3} -2`);
  }
  if (flower) {
    for (let i=0; i<5;i++) stroke(colors[i%colors.length],'M-1 -12 C-7 -21 5 -23 1 -12',true,i*72+5);
    stroke(colors.at(-1),'M-1.8 -10a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0',true);
  } else stroke(colors[0],'M0 -9 Q-6 -14 1 -17 Q4 -13 0 -9Z',true);
}
