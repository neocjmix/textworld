// Runs on a separate blank page with an image, never in the map context.
// Measure the paper spacing and the rectangular caret. For navigation, look
// for a row of dark dots in a margin. No CSS, glyph atlas or participant data.
export async function look({png,w,h}) {
  const img=new Image();img.src='data:image/png;base64,'+png;
  await img.decode();
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0,w,h);
  const bytes=ctx.getImageData(0,0,w,h).data;
  const dots=new Uint8Array(w*h),bars=dots.slice(),rows=new Uint16Array(h);
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++) {
    const i=y*w+x,k=i*4;
    const r=bytes[k],g=bytes[k+1],b=bytes[k+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b);
    if(lo>214 && lo<251 && hi-lo<4) rows[y]++;
    if(lo<174 && Math.min(x,w-x,y,h-y)<109) dots[i]=1;
    if(lo>154 && lo<234 && (hi-lo>19 || hi<228) && x>w*.23 && x<w*.77 && y>h*.23 && y<h*.7) bars[i]=1;
  }
  const diffs=[];
  let base=0;
  for(let y=3;y<h-3;y++) if(rows[y]>=w/34 && rows[y]>rows[y-1] && rows[y]>=rows[y+1]) {
    if(y-base>15 && y-base<41)diffs.push(y-base);
    base=y;
  }
  const pitch=diffs.sort((a,b)=>a-b)[diffs.length>>1];
  function parts(grid) {
    const result=[];
    for(let i=0;i<grid.length;i++) {
      if (!grid[i]) continue;
      const todo=[i];
      grid[i]=0;
      let l=w,r=0,t=h,b=0;
      for(let j=0;j<todo.length;j++) {
        const k=todo[j],x=k%w,y=Math.floor(k/w);
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
        for(let q=-w;q<=w;q+=w) for(let a=-1;a<=1;a++){
          const next=k+q+a;
          if(grid[next]) {todo.push(next);grid[next]=0;}
        }
      }
      const n=todo.length;
      if(n>1) result.push({x:(l+r+1)/2,y:(t+b+1)/2,w:r-l+1,h:b-t+1,n});
    }
    return result;
  }
  const caret=parts(bars).find(c=>c.w>5 && c.w<15 && c.h>=18 && c.h<=31 && c.n/(c.w*c.h)>.70);
  return {w,h,pitch,caret,marks:parts(dots).filter(b=>b.n<=55)};
}
