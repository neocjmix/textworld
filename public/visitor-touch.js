// Touch volumes are in the displayed frame, never in the overscanned
// texture. Test at pointerdown before the next hop changes the silhouette.
export function containsBody(body,x,y) {
  return body.some(b=>((x-b.x)/b.rx)**2+((y-b.y)/b.ry)**2<=1);
}
export function projectBody(mouth,x,y,k) {
  return (mouth.body||[]).map(p=>({x:x+k*p.x,y:y+k*p.y,rx:k*p.rx+7,ry:k*p.ry+7}));
}

// An arriving heart breaks into short strokes, never more hearts.
export function impactRays(ctx,x,y,age,reduced) {
  if (age<0 || age>=.33) return;
  const u=age/.33,e=u*u*(3-2*u),r=8+e*(reduced?5:22);
  ctx.save();ctx.translate(x,y);
  ctx.strokeStyle='#da2342';ctx.globalAlpha=1-e;ctx.lineWidth=2.5;ctx.lineCap='round';
  for(let i=0;i<7;i++) {
    ctx.rotate(Math.PI*2/7);
    ctx.beginPath();ctx.moveTo(r,0);ctx.lineTo(r+9*(1-e),0);ctx.stroke();
  }
  ctx.restore();
}
