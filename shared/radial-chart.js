// A strictly convex lift of the torus. In each axis of length L, use
// u = d(1-|d|/L), for signed distance d to the nearest copy of a centre.
// Both u*u and its first two derivatives meet at the opposite meridian.
// The gradient of a softened radial distance on (u,v) pushes outwards.
// See docs/REGIONAL_CHART.md for the positive-definiteness argument.
const inner=21, outer=35, radius=(inner+outer)/2;
// Round both principal axes equally. This narrows the angle over which
// a distant district on the same meridian can borrow the central stretch.
const e=1/12, E=e*e, trim=1/15, norm=1-trim*(1+e), pad=16;
// The full extra amount goes into the circumference. At the centre we
// approach a screen-scale limit; its derivative converts requested space
// back into a number of columns for the slow density controller.
const mass=budget=>1+(budget/100)**16;
export const coreSpan=budget=>budget/mass(budget)**(1/16);
export const coreSlope=budget=>mass(budget)**(-17/16);

const signed=(x,n)=>x-n*Math.floor(x/n+.5);

export function radialChart({width,height,geography:areas},chart) {
  const W=chart.width, H=chart.height;
  const sx=width/W,sy=height/H;
  let baseX=width,baseY=height;
  const parts=areas.map(([x,y,cols,rows])=>{
    const budget=Math.min(cols,rows);
    // k and both surpluses grow monotonically. A crowded core must not
    // keep stretching every other town along a parallel or meridian.
    const k=.5*coreSpan(budget);
    baseX-=cols; baseY-=rows;
    return {x,y,k,bx:(cols-2*k)/W,by:(rows-2*k)/H};
  });
  if(!(baseX>0 && baseY>0))throw new RangeError('Geographic allocation exceeds world');

  // Reuse the scalar scratch space for a whole shoreline. No coordinates
  // are retained by the map's public API. Calls are synchronous.
  let X,Y,xx,xy,yy;
  function evaluate(x,y,derivatives) {
    let fx=x*sx,fy=y*sy,xx0=sx,yy0=sy,xy0=0;
    for(const p of parts) {
      const dx=signed(x-p.x,W),dy=signed(y-p.y,H);
      const ax=Math.abs(dx)/W,ay=Math.abs(dy)/H;
      const u=dx*(1-ax),v=dy*(1-ay),a=1-2*ax,b=1-2*ay;
      const u2=u*u,v2=v*v;
      const p0=Math.sqrt(u2+v2+pad), px=Math.sqrt(u2+E*v2+pad),py=Math.sqrt(E*u2+v2+pad);
      const r=(p0-trim*(px+py))/norm;
      const g=1/p0,h=trim/px,k=trim/py;
      const gx=u*(g-h-E*k)/norm,gy=v*(g-k-E*h)/norm;
      // s = k f'(r), t = k f''(r). f' rises linearly in the core,
      // joins the constant 1 with a quadratic shoulder, and never falls.
      let s,t;
      if(r<=inner){t=p.k/radius;s=t*r;}
      else if(r>=outer){s=p.k;t=0;}
      else {
        const q=(outer-r)/(outer-inner);
        s=p.k*(1-.25*q*q);
        t=p.k*q/radius;
      }
      fx+=(s*gx-p.bx*u)*a;
      fy+=(s*gy-p.by*v)*b;
      if(derivatives) {
        const c0=g*g*g, cx=h/(px*px), cy=k/(py*py);
        const hxx=((v2+pad)*(c0-E*cy)-(v2*E+pad)*cx)/norm;
        const hyy=((u2+pad)*(c0-E*cx)-(u2*E+pad)*cy)/norm;
        const hxy=-u*v*(c0-E*(cx+cy))/norm;
        xx0+=(t*gx*gx+s*hxx-p.bx)*a*a-2*(s*Math.abs(gx)-p.bx*Math.abs(u))/W;
        yy0+=(t*gy*gy+s*hyy-p.by)*b*b-2*(s*Math.abs(gy)-p.by*Math.abs(v))/H;
        xy0+=(t*gx*gy+s*hxy)*a*b;
      }
    }
    X=fx;Y=fy;xx=xx0;yy=yy0;xy=xy0;
  }

  // Monotone fallback independent of the numerical Newton path. At fixed
  // y, X grows strictly with x. At fixed X, dY/dy = det(J)/Jxx > 0.
  function bracket(U,V) {
    let a=V/sy-H,b=a+2*H,x,y;
    for(let j=0;j<52;j++) {
      y=(a+b)/2;
      let lo=U/sx-W,hi=lo+2*W;
      for(let i=0;i<52;i++) {
        x=(lo+hi)/2;
        evaluate(x,y,false);
        if(X>U)hi=x;else lo=x;
      }
      if(Y>V)b=y;else a=y;
    }
    return {x,y};
  }
  function inverse(U,V) {
    let x=U/sx,y=V/sy;
    evaluate(x,y,true);
    for(let i=0;i<32;i++) {
      const fx=X-U,fy=Y-V,error=fx*fx+fy*fy;
      if(error<1e-18)return {x,y};
      const det=xx*yy-xy*xy;
      const dx=(yy*fx-xy*fy)/det,dy=(xx*fy-xy*fx)/det;
      // Only accept a step that reduces the forward error. The full step
      // is usually sufficient, including on either side of a paper seam.
      let step=1;
      for(;;) {
        const u=x-step*dx,v=y-step*dy;
        evaluate(u,v,true);
        if((X-U)**2+(Y-V)**2<error*(1-step/8)) {x=u;y=v;break;}
        if(step<1/1024)return bracket(U,V);
        step*=.5;
      }
    }
    return bracket(U,V);
  }
  return {width,height,areas,
    forward(x,y){evaluate(x,y,false);return {x:X,y:Y};},
    inverse,
    area(x,y){evaluate(x,y,true);return xx*yy-xy*xy;},
  };
}
