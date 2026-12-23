// Touch volumes are in the displayed frame, never in the overscanned
// texture. Test at pointerdown before the next hop changes the silhouette.
export function containsBody(body,x,y) {
  return body.some(b=>((x-b.x)/b.rx)**2+((y-b.y)/b.ry)**2<=1);
}
export function projectBody(mouth,x,y,k) {
  return (mouth.body||[]).map(p=>({x:x+k*p.x,y:y+k*p.y,rx:k*p.rx+7,ry:k*p.ry+7}));
}
const {sin,PI}=Math;
const ease=(u,a,b)=>{const f=Math.max(0,Math.min(1,(u-a)/(b-a)));return f*f*(3-2*f);};
const bell=(u,a,b)=>u>=a && u<b?sin(PI*(u-a)/(b-a))**2:0;
const heart=new Path2D('M0 9C-18 -4 -6 -13 0 -6C6 -13 18 -4 0 9Z');
// Unlike the action-button burst, this is one legible heart springing out
// from underneath a fingertip. Keep it clear of the face during the recoil.
export function popHeart(ctx,x,y,age,width,reduced) {
  const dir=x>width/2?-1:1;
  const u=Math.min(1,age/1.16),jump=ease(u,0,.34),fade=ease(u,.64,1);
  const r=reduced ? .35 : 1;
  const dx=dir*(12*jump+11*u)*r;
  const lift=(y<86?-1:1)*(16+38*jump*r+24*u*r);
  ctx.save();
  ctx.translate(x+dx,y-lift);ctx.rotate(dir*r*(.24-.4*jump+.08*sin(9*u)));
  ctx.globalAlpha=1-fade;
  const size=1.17+.5*bell(u,0,.29)*r-.24*fade;
  ctx.scale(size,size);
  ctx.lineJoin='round';
  ctx.lineWidth=3;ctx.strokeStyle='white';ctx.stroke(heart);
  ctx.fillStyle='#ef3453';ctx.fill(heart);
  ctx.lineWidth=1.25;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(-6,-3);ctx.quadraticCurveTo(-6,-5,-4,-5);
  ctx.stroke();ctx.restore();
}
