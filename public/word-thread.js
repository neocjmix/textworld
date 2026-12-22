// A hairline runs in the typeset gap between two equal syllables.
// Use the actual columns so seams, zoom and a shift of a few cells work.
// A retracted version immediately erases its thread, even between packets.
export function threadMarks(state,links,find,project,color,obstacles) {
  const {cell,size}=state;
  if (!links?.length || cell.height<17) return [];
  const mid=c=>{
    const p=project(c);
    return {x:p.x+.5*cell.width,y:p.y};
  };
  const out=[];
  const follows=new Set(links.map(([p])=>p.join('/')));
  const clear=box=>box.left>0 && box.right<size.width && box.top>0 && box.bottom<size.height &&
    !obstacles.some(r=>box.left<r.right && box.right>r.left && box.top<r.bottom && box.bottom>r.top);
  for (const points of links) {
    const [a,b,c]=points.map(p=>find(state,p));
    if (!a || !b || !c || a.text!==b.text || a.width!==2 || b.width!==2 || c.width!==2) continue;
    const from=mid(a), to=mid(b), last=mid(c), w=cell.width;
    const dx=to.x-from.x, dy=to.y-from.y;
    if (Math.abs(dy-cell.height)>1 || Math.abs(dx)>20*w || Math.abs(to.y-last.y)>1) continue;
    const x=from.x,y=from.y+cell.height*.53;
    // Names have their own one-pixel clearance. Reserve the line's actual
    // cap plus half its stroke, short of a neighbour's end caret.
    const pad=w*.64+.61;
    const box={left:Math.min(from.x,to.x)-pad,right:Math.max(from.x,to.x)+pad,top:y-3,bottom:y+3};
    if (!clear(box)) continue;
    const tail=!follows.has(points[2].join('/')) && clear({left:last.x-pad,right:last.x+pad,top:y+dy-4,bottom:y+dy+3});
    out.push({x,y,box,next:b,key:'stitch/'+points.flat().join('/'),first:color(a),second:color(b),paired:true,
      thread:[dx,tail?last.x-x:null,dy,w]});
  }
  return out;
}

export function drawThread(svg,{first,second,thread:[dx,end,dy,w]}) {
  const [a,b]=svg.children;
  svg.classList.add('thread');
  a.setAttribute('stroke',first);
  b.setAttribute('stroke',second);
  const h=Math.max(1,Math.min(2.6,dy*.07));
  const d=dx*.5;
  // The first stroke cups the foot of the first letter, the second caps
  // the next. Three tiny dashes under the last letter leave its end open.
  a.setAttribute('d',`M${-w*.64} ${-h}q${w*.64} ${h} ${w*1.28} 0M0 ${-h/2} Q${d*.5} ${-h} ${d} 0`);
  let path=`M${d} 0 Q${d*1.5} ${h} ${dx} ${h/2} M${dx-w*.64} ${h}q${w*.64} ${-h} ${w*1.28} 0`;
  if (end!==null) for(const k of [-.5,0,.5])path+='M'+(end+k*w-.55)+' '+(dy-h)+'h1.1';
  b.setAttribute('d',path);
}
