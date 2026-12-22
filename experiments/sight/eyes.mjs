// Runs on a separate blank page with an image, never in the map context.
// Measure the paper spacing and the rectangular caret. For navigation, look
// for a row of dark dots in a margin. No CSS, glyph atlas or participant data.
export async function look({png,w,h,close=false}) {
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
  const result={w,h,pitch,caret,marks:parts(dots).filter(b=>b.n<=55)};
  if(!close || !pitch)return result;
  // A second reading strategy. Estimate the phase of the dot grid, look
  // for hollow circles printed below ink and read rows in isolation.
  const votes=Array(pitch).fill(0),ink=new Uint8Array(w*h);
  for(let y=0;y<h;y++)votes[y%pitch]+=rows[y];
  const boundary=votes.indexOf(Math.max(...votes));
  for(let i=0;i<w*h;i++)ink[i]=Math.min(bytes[4*i],bytes[4*i+1],bytes[4*i+2])<175?1:0;
  result.rings=parts(ink.slice()).filter(p=>{
    if(p.w<3 || p.w>5 || p.h<3 || p.h>5 || p.n<7 || p.n>19 ||
       p.x<9 || p.y<9 || p.x+9>w || p.y+9>h)return false;
    const sectors=new Set();
    let gap=0;
    for(let y=Math.floor(p.y)-8;y<=p.y+8;y++)for(let x=Math.floor(p.x)-8;x<=p.x+8;x++) {
      const dx=x+.5-p.x,dy=y+.5-p.y,r=Math.hypot(dx,dy);
      const i=4*(y*w+x);
      if(Math.min(bytes[i],bytes[i+1],bytes[i+2])>213)continue;
      if(r>3 && r<5)gap++;
      if(r>=5 && r<=7.9)sectors.add(Math.floor(4*Math.atan2(dy,dx)/Math.PI));
    }
    return gap<3 && sectors.size>=6;
  });
  // Give the same recognizer breathing room between adjacent lines.
  // Do not add characters, change colours or provide a word dictionary.
  const offsets=[];
  for(let y=boundary;y+pitch<h;y+=pitch) {
    let n=0;
    for(let j=y+2;j<y+pitch-2;j++)for(let x=0;x<w;x++)n+=ink[j*w+x];
    if(n>48)offsets.push(y);
  }
  if(offsets.length) {
    const sheet=document.createElement('canvas'),step=pitch*3;
    sheet.width=2*w;sheet.height=2*step*offsets.length;
    const c=sheet.getContext('2d'),scale=img.width/w;
    c.fillStyle='white'; c.fillRect(0,0,sheet.width,sheet.height);
    offsets.forEach((y,i)=>{
      const ring=result.rings.find(r=>r.y>y+pitch && r.y<y+pitch*4);
      const left=ring?Math.max(0,Math.round(ring.x-pitch*.375)):0;
      const gap=Math.round(pitch*.12);
      c.drawImage(img,left*scale,(y+gap)*scale,img.width-left*scale,(pitch-2*gap)*scale,
        left*2,(step*i+pitch+gap)*2,sheet.width-left*2,(pitch-2*gap)*2);
    });
    result.separated={offsets,step,data:sheet.toDataURL().split(',')[1]};
  }
  return result;
}
