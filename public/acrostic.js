import {cellKey,wrap} from '../shared/world.js';
import {sharedMargin} from './shared-margin.js';

export function stanzaAt(state,packet,find,memory) {
  if (!packet) return;
  const [starts,tails,hands,,label]=packet;
  const heads=starts.map(p=>find(state,p));
  const intact=head=>{
    if (!head || head.width!==2) return false;
    const half=state.cells.get(cellKey(wrap(head.x+1,state.world.width),head.y));
    return half?.width===0 && half.version===head.version && half.leadX===head.x;
  };
  const rows=tails.map(pair=>pair && pair.map(p=>find(state,p)));
  if (!heads.every(intact) || rows.some(pair=>pair && !pair.every(Boolean))) return;
  if (label) {
    for (let dx=0;dx<label[2];dx++) {
      const c=state.cells.get(cellKey(wrap(label[0]+dx,state.world.width),label[1]));
      if (c?.version!==heads[0].version || !dx && c.text!=='봇') return;
    }
  }
  // The third initial was the receipt, even when Enter separated three
  // different commits. A partial word can never count as an opening.
  const versions=[heads[2].version,...rows.filter(Boolean).map(row=>row[0].version)];
  const note=versions.length>1 ? memory?.together?.(versions)?.note : null;
  return {heads,rows,hands,label,versions,note};
}

// In the spare margin a thread picks up the ink on each verse. Only a
// completed word with three distinct hands lifts a little paper kite.
export function verseMark(state,poem,holes,onPage,color) {
  if (!poem) return;
  const {heads,rows,hands,versions,note}=poem;
  const full=rows.every(Boolean), joined=rows.some(Boolean);
  if (!heads.every(h=>onPage(h).inside)) return;
  const room=sharedMargin(state,heads,holes,true);
  if (!room) return;
  const ink=heads.map((h,i)=>color(rows[i]?.[0] || h));
  const mask=rows.map(row=>row ? '1':'0').join('');
  const key='verse/'+heads.map(h=>[h.x,h.y,h.version].join(',')).join('/')+'/'+versions.join('/');
  return {...room,key,verse:mask,kite:full && hands>=3,colors:ink,first:color(heads[0]),
    resident:!!poem.label,paired:joined,...(note && rows.every(r=>!r || r.every(c=>onPage(c).inside)) ? {unseen:true,note} : {})};
}

const ns='http://www.w3.org/2000/svg';
export function drawVerse(svg,{colors,h,scale,kite,first,verse}) {
  svg.replaceChildren();
  svg.classList.add('sprig');
  const g=document.createElementNS(ns,'g');
  svg.append(g);
  g.setAttribute('transform','scale('+scale+')');
  const stroke=(color,d,opacity=0)=>{
    const path=document.createElementNS(ns,'path');
    path.setAttribute('stroke',color);
    path.setAttribute('d',d);
    path.setAttribute('fill',opacity ? color : 'none');
    if (opacity) path.setAttribute('fill-opacity',opacity);
    g.append(path);
  };
  const step=h/(2*scale);
  for (let i=0;i<2;i++) {
    const dx=i===0 ? -4:4;
    stroke(colors[i],'M0 '+(i*step)+' q'+dx+' '+(step/2)+' 0 '+step);
  }
  for (let i=0;i<3;i++) {
    const p='M0 '+(step*i);
    stroke(colors[i],p+'h6');
    if (verse[i]==='1') stroke(colors[i],p+'l-6 -4 1 7 5 -3 5 4 1 -7Z',.28);
    else stroke(first,p+'m7 0h.4');
  }
  if (!kite) return;
  stroke(first,'M0 0 Q-5 -2 -2 -7');
  stroke(colors[0],'M-2 -6 L-10 -15 -1 -21 7 -14Z',.09);
  stroke(colors[1],'M-10 -15 -1 -21 -2 -14Z',.32);
  stroke(colors[2],'M-2 -14 7 -14 -2 -6Z',.4);
}
