// Reproduce just the forward projection used at 1cd7104, for comparison
// on the evidence page. Both panels start with exactly the same districts.
import { geography, CHART } from '../shared/geography.js';
import { coastlines } from './field-coasts.js';

function earlier({width,height,geography:areas}) {
  const delta=(x,n)=>x-n*Math.floor(x/n+.5);
  function axis(x,y,n,extent,circumference,parts) {
    let result=x*extent/n;
    for(const [centre,cross,amount,half] of parts) {
      const distance=Math.abs(delta(y-cross,circumference));
      if (distance>=4*half) continue;
      const t=Math.max(0,(distance-half)/(3*half));
      const d=delta(x-centre,n),r=Math.abs(d)/32;
      const m=r<=.5?r*.5:r>=1.5?.5:.5-.25*(1.5-r)**2;
      result+=amount*(1-t)**2*(1+2*t)*(Math.sign(d)*m-d/n);
    }
    return result;
  }
  const horizontal=areas.map(([x,y,w])=>[x,y,w,32]);
  const east=(x,y)=>axis(x,y,4096,width,2048,horizontal);
  const vertical=areas.map(([x,y,,h])=>{
    const u=east(x,y);
    return [y,u,h,Math.max(east(x+32,y)-u,u-east(x-32,y))];
  });
  return {forward(x,y) {
    const u=east(x,y);
    return {x:u,y:axis(y,u,2048,height,width,vertical)};
  }};
}

export function comparison(n) {
  const w={width:CHART.width+110*n,height:CHART.height+110*n,
    geography:Array.from({length:n},(_,i)=>[3296-64*i,352,110,110])};
  return [earlier(w),geography(w)].map(chart=>{
    const project=(lat,lon)=>chart.forward((lon+180)/360*4096,(1-Math.sin(lat*Math.PI/180))*1024);
    const a=project(37.5665,126.978), b=project(35.1796,129.0756);
    return {chart,a,b,delta:Math.floor(b.x)-Math.floor(a.x)};
  });
}

export function showComparison() {
  const boards=[...document.querySelectorAll('#bend canvas')];
  const steps=[...document.querySelectorAll('[data-districts]')];
  let n=5;
  const paint=()=>{
    const models=comparison(n);
    // Shared scale and centre the same two endpoints in each panel.
    const spanX=Math.max(202,Math.abs(models[0].a.x-models[0].b.x)+123);
    const spanY=Math.max(165,Math.abs(models[0].a.y-models[0].b.y)+95);
    const scale=Math.min(boards[0].clientWidth/spanX,boards[0].clientHeight/spanY);
    const ratio=Math.min(devicePixelRatio||1,3);
    if (!scale) return;
    for (const [i,canvas] of boards.entries()) {
      const {chart,a,b,delta}=models[i];
      const w=canvas.clientWidth,h=canvas.clientHeight;
      const hue=i?'#086858':'#a8435d';
      const x0=(a.x+b.x)/2, y0=(a.y+b.y)/2;
      const x=p=>w/2+scale*(p.x-x0),y=p=>h/2+scale*(p.y-y0);
      canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
      const g=canvas.getContext('2d');
      g.setTransform(ratio,0,0,ratio,0,0);
      const outline=new Path2D();
      for(const ring of coastlines[0]) {
        for(let k=0;k<ring.length;k+=2) {
          const p=chart.forward(ring[k]*.1,ring[k+1]*.1);
          if(k) outline.lineTo(x(p),y(p)); else outline.moveTo(x(p),y(p));
        }
        outline.closePath();
      }
      g.fillStyle=i?'#d5e9db':'#f2dcda';
      g.fill(outline,'evenodd');
      g.lineWidth=.85;g.strokeStyle=hue+'ad';g.lineJoin='round';g.stroke(outline);
      g.lineWidth=.5;g.strokeStyle='#21585440';
      const step=20*scale;
      g.beginPath();
      for(let v=x(a)%step;v<w;v+=step) {g.moveTo(v,0);g.lineTo(v,h);}
      for(let v=y(a)%step;v<h;v+=step) {g.moveTo(0,v);g.lineTo(w,v);}
      g.stroke();
      g.strokeStyle='#374d4b';g.lineWidth=.9;g.setLineDash([2,4]);
      g.beginPath();g.moveTo(x(a),0);g.lineTo(x(a),h);g.stroke();g.setLineDash([]);
      g.beginPath();g.moveTo(x(a),y(a));g.lineTo(x(b),y(b));g.strokeStyle=hue;g.lineWidth=2;g.stroke();
      g.textAlign='center';g.textBaseline='middle';
      g.font='bold '+(w<230?11:14)+'px -apple-system,system-ui,sans-serif';
      for(const [p,name,dir] of [[a,'서울',-1],[b,'부산',1]]) {
        g.beginPath();g.arc(x(p),y(p),w<230?3.6:5,0,Math.PI*2);
        g.strokeStyle='white';g.lineWidth=3;g.stroke();g.fillStyle=hue;g.fill();
        const at=Math.max(11,Math.min(h-11,y(p)+dir*16));
        g.strokeText(name,x(p),at);g.fillStyle='#203331';g.fillText(name,x(p),at);
      }
      canvas.nextElementSibling.textContent=(delta?delta>0?'동쪽 ':'서쪽 ':'같은 열')+(delta?Math.abs(delta)+'칸':'');
    }
  };
  for(const btn of steps) btn.onclick=()=>{
    n=Number(btn.dataset.districts);
    for(const option of steps) option.setAttribute('aria-pressed',String(option===btn));
    paint();
  };
  const observer=new ResizeObserver(paint);
  observer.observe(boards[0]);
  paint();
}
