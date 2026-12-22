import { cellKey, wrap } from '../shared/world.js';
import { project } from './paper-projection.js';

// A few strokes appear only in the spare paper beside aligned, alternating
// lines. No stored plants, words to learn, buttons or write operations.
export function sharedMargin(state, heads, holes, verse=false) {
  const {world,camera,cell,size,cursor,cells,peers}=state;
  const page=head=>project(head,world,camera,cell,size);
  const points=heads.map(page);
  const gap=wrap(heads[1].y-heads[0].y,world.height)===2 ? 1 : 0;
  if (points.some((p,i)=>!p.inside || Math.abs(p.y-points[0].y-(i?i+gap:0)*cell.height)>1)) return;
  const left=points.reduce((k,p,i)=>p.x<points[k].x?i:k,0);
  const pair=heads.length===2;
  // The kite has a narrower silhouette. Fit it beside the longest
  // writer's line without moving that writer's camera or covering ink.
  const edge=points[left].x-cell.width/2;
  const scale=Math.min(1.25,cell.width/9,verse?(edge-4)/21:Infinity);
  if (verse && scale<.58) return;
  const x=verse ? edge-10*scale : points[left].x-(pair?1.6:2.35)*cell.width, y=points[0].y;
  const h=(heads.length-1+gap)*cell.height;
  const box=verse ? {left:x-11*scale,right:x+8*scale,top:y-22*scale,bottom:y+h+6*scale} :
    pair ? {left:x-8*scale,right:x+7*scale,top:y-4*scale,bottom:y+h+5*scale} :
    {left:x-14*scale,right:x+13*scale,top:y-23*scale,bottom:y+h+8*scale};
  if (box.left<3 || box.top<3 || box.bottom>size.height-3 ||
      holes.some(b=>b.left<box.right && b.right>box.left && b.top<box.bottom && b.bottom>box.top)) return;
  // Use the painted labels, including names that had to move under a line.
  for (const peer of peers?.values() || []) {
    const p=page(peer);
    if (p.x+cell.width/2>box.left && p.x-cell.width/2<box.right &&
        p.y-cell.height/2<box.bottom && p.y+cell.height/2>box.top) return;
  }
  for (let i=1;i<=(pair?3:4);i++) for(let j=pair?0:-1;j<heads.length+gap;j++) {
    const X=wrap(heads[left].x-i,world.width), Y=wrap(heads[0].y+j,world.height);
    const c=cells.get(cellKey(X,Y));
    if (cursor.x===X && cursor.y===Y || c && (c.width===0 || c.text?.trim())) return;
  }
  return {x,y,h,scale,box,gap};
}

const ns='http://www.w3.org/2000/svg';
export function drawSprig(svg,{colors,h,scale,flower,gap=0}) {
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
  const height=h/scale, step=height/(colors.length-1+gap);
  if (colors.length===2) {
    // A small two-tone stem with two leaves. It shares the drawing language
    // of a longer exchange but carries neither bud nor blossom.
    const m=height/2;
    stroke(colors[0],`M0 ${m} Q-2 5 1 2 M1 2 Q-5 1 -6 -3 Q0 -3 1 2Z`,true);
    stroke(colors[1],`M0 ${m} Q2 ${height-5} 0 ${height} M0 ${height} q1 -6 6 -5 q-1 4 -6 5`,true);
    return;
  }
  for (let i=0; i<colors.length;i++) {
    const mid=i?(i+gap)*step:0;
    const top=i===0?-8:i===1?(gap+1)*step/2:mid-step/2;
    const bottom=i===colors.length-1?height+4:i===0?(gap+1)*step/2:mid+step/2;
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
