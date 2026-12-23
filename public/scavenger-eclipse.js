// An ink engraving. Everything is drawn in paper space except for the
// shared ground and the tilted orbits, split at the plane of the moon.
import { Vector3 } from 'three';
const {sin,cos,PI,abs,min,max,pow}=Math;
const tau=PI*2;
const clamp=x=>min(1,max(0,x));
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const gilt='#c79547', pale='#fff0b2', navy='#101327';
const feather=new Path2D('M0 0 C-5 -40 9 -87 1 -130 Q31 -93 19 -45 Q15 -16 0 0Z');
const vane=new Path2D('M3 -10 Q21 -71 2 -126');
const shard=new Path2D('M0 -1 L.19 -.21 1 0 .19 .21 0 1 -.19 .21 -1 0 -.19 -.21Z');
const kite=new Path2D('M0 -1 L.43 0 0 1 -.43 0Z');
export function makeEclipse(canvas,project){
  const c=canvas.getContext('2d');
  const p=new Vector3();
  const point=(x,y,r,col)=>{
    c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=col;c.fill();
  };
  const arc=(x,y,w,h,color,line=1,from=0,to=tau)=>{
    c.beginPath();c.ellipse(x,y,w,h,0,from,to);
    c.strokeStyle=color;c.lineWidth=line;c.stroke();
  };
  const line=(x,y,u,v,color,width)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  const star=(x,y,r,color,shape=shard)=>{
    c.save();c.translate(x,y);c.scale(r*.76,r);
    c.fillStyle=color;c.fill(shape);c.restore();
  };
  function glow(x,y,r,col){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');point(x,y,r,g);
  }
  // One seeded sky; no screen-space flicker while the body drifts.
  let seed=997;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  const stars=Array.from({length:132},()=>({
    a:rand()*tau,r:rand(),speed:rand()*.41+.23,phase:rand()*tau,size:rand()**3
  }));
  const plumage=['#101326','#182641','#1c4457','#417679','#7bb0a2','#e8c678'];
  const quills=plumage.slice(0,4).map((color,i)=>{
    const g=c.createLinearGradient(0,0,10,-132);
    g.addColorStop(0,navy);g.addColorStop(.42,color);g.addColorStop(.83,plumage[i+1]);
    g.addColorStop(1,plumage[i+2]);return g;
  });
  const sky=c.createRadialGradient(11,-20,2,0,0,66);
  sky.addColorStop(0,'#29395b');sky.addColorStop(.6,'#151d35');sky.addColorStop(.91,'#090e21');sky.addColorStop(1,'#304862');
  function orbit(r,tilt,angle,time,front){
    const h=abs(sin(tilt))*r;
    const a=front?0:PI;
    c.save();c.rotate(angle);
    arc(0,0,r,h,front?'#f9d887':'#ac7739ce',1.1,a,a+PI);
    arc(0,0,r+3,h+1,'#bc954756',.72,a,a+PI);
    for(let j=0;j<7;j++){
      const u=time+j*tau/7;
      if((sin(u)>=0)!==front)continue;
      const x=r*cos(u),y=h*sin(u);
      point(x,y,j?1.7:5.1,navy);
      point(x-.36,y-.61,j?1:3.4,j?gilt:pale);
      if(!j)arc(x,y,8.4,8.4,gilt,.73);
    }
    c.restore();
  }
  function wing(side,t,fly,shock,spread,fold){
    c.save();c.scale(side,1);
    // Two interleaved fans. Each quill turns a little later than its neighbour.
    for(let layer=0;layer<2;layer++){
      for(let j=12;j>=0;j--){
        const u=j/12,lag=t-u*.48+side*.06;
        const fan=(.65+spread*.32+.13*sin(lag*2.9)+fly*.14)*(1-fold);
        const angle=PI-u*1.96*fan+.065*sin(4.4*lag+j*.19)+layer*.045;
        const len=(1.11-.5*sin(PI*u)+.078*cos(j*4)+.06*sin(3*lag))*(1-.31*layer);
        const drift=shock*(13+39*abs(cos(j*65)))*(1.2-.4*layer);
        c.save();
        c.translate(10+u*30+drift*sin(angle),20-u*13-drift*cos(angle));
        c.rotate(angle+shock*.31*cos(j*27));
        c.scale(1.09-.29*layer,len);
        c.fillStyle=quills[(j+layer*2)%4];c.fill(feather);
        c.lineWidth=.62;c.strokeStyle='#121833ba';c.stroke(feather);
        c.lineWidth=j%4===0?1.05:.58;c.strokeStyle=j%4===0?'#ebc586c9':'#abd3ca86';c.stroke(vane);
        if(!layer){
          if(j%3===0)star(8,-103,5.3,pale,kite);
          for(let k=0;k<9;k++){
            const y=-40-k*7;
            line(10,y,18-k*.45,y-11,'#b6e4dd55',.68);
          }
        }
        c.restore();
      }
    }
    c.restore();
  }
  function disk(t,bite,glyph,swallow,shock){
    c.save();
    point(0,0,62,'#100f21');
    arc(0,0,60,60,'#ead89d',1.35);
    c.beginPath();c.arc(0,0,57,0,tau);c.clip();
    point(0,0,58,sky);
    // A moving occulting disc cuts a crescent out of the luminous one.
    c.save();c.rotate(-.34+.24*sin(t*.91)+shock*1.15);
    const sun=c.createLinearGradient(-50,11,10,-60);
    sun.addColorStop(0,'#fffbca');sun.addColorStop(.4,'#f2bc60');sun.addColorStop(1,'#c07237');
    point(0,0,56,sun);
    const offset=10+5*sin(.91*t)+27*bite+6*swallow;
    point(offset,-4,55,sky);
    arc(offset,-4,54,54,'#fff6b575',.85);
    c.restore();
    for(const s of stars){
      const u=s.a+t*s.speed*.35,r=s.r*56;
      point(r*cos(u),r*sin(u),.3+s.size*.98,s.size>.65?'#fff4cd':'#9cc8d790');
    }
    if(glyph && bite<.45){
      c.font='500 '+(26+7*swallow)+'px "AppleMyungjo",serif';
      c.fillStyle=pale;c.textAlign='center';c.textBaseline='middle';
      c.fillText(glyph,6,2,33);
    }else{
      glow(6,0,28,'#77dadb60');
      star(6,0,10+3*sin(3*t)+17*bite,pale);
    }
    c.restore();
    if(shock>0){
      for(let i=0;i<5;i++){
        const y=-45+18*i;
        line(-44+24*shock*sin(i*42),y,41+22*shock*sin(i*42),y+9,'#ffedb9',shock*(i%3+1));
      }
    }
  }
  return ({t,up,dive,open,bite,flinch,alarm,glyph,swallow,motion,impacts} )=>{
    c.setTransform(canvas.width/800,0,0,canvas.height/600,0,0);
    c.clearRect(0,0,800,600);
    const {x,z,lift,lean}=motion;
    const ground=project(p.set(x,0,z));
    const shock=clamp(flinch+.13*alarm);
    const fold=clamp((1-up)+dive);
    const reveal=1-fold;
    const base=project(p.set(x,183+lift+10*sin(2.16*t)-110*fold,z));
    const size=.87+z*.00038;
    const spread=clamp(.16+lift/58+shock+bite*.64);
    const roll=.068*sin(t*1.49)+lean*.16+shock*.23;
    c.save();
    c.translate(ground.x,ground.y);
    c.scale(1,.21);
    if(reveal>0)glow(0,0,137*size+1,'#1a2d434b');
    for(let j=0;j<4;j++){
      const f=(.5*t+.25*j)%1;
      c.globalAlpha=sin(f*PI)*reveal;
      arc(0,0,25+f*117,25+f*117,'#406470a0',1.2);
    }
    c.globalAlpha=1;
    if(open>0){
      point(0,0,93*open,navy);
      arc(0,0,95*open,95*open,gilt,2.3);
    }
    c.restore();
    if(reveal<=0)return base;
    c.save();c.translate(base.x,base.y);
    // The entire figure slips through a vertical hairline when it flees.
    c.scale(size*(.01+.99*smooth(reveal*1.15)),size*(.42+.58*reveal));
    c.globalAlpha=smooth(reveal*5);
    c.rotate(roll);
    glow(0,2,169,'#486c8a43');
    const halo=108+5*sin(1.94*t)+19*bite+27*shock;
    arc(0,0,halo,halo,'#ab8642be',1.1);
    arc(0,0,halo-6,halo-6,'#bca77485',.72);
    c.save();c.rotate(t*.146-shock*.5);
    for(let i=0;i<72;i++){
      const a=i*tau/72;
      const r=halo-(i%6?5:14);
      line(r*cos(a),r*sin(a),halo*cos(a),halo*sin(a),i%6?'#bb995b96':gilt,i%6 ? .87 : 1.38);
      if(i%18===0)star(halo*cos(a),halo*sin(a),7,navy,kite);
    }
    c.restore();
    for(let i=0;i<56;i++){
      const s=stars[i],a=s.a+t*s.speed*.55;
      const r=halo+s.r*50+shock*13;
      const X=r*cos(a),Y=r*sin(a);
      if(i%8===0)star(X,Y,3+5*s.size+2*sin(t*3+s.phase),gilt);
      else point(X,Y,.76+1.36*s.size,i%2?gilt:'#264157a0');
    }
    // A needle remains suspended between the wings.
    for(const side of [-1,1])wing(side,t,lift/35,shock,spread,fold);
    c.save();c.rotate(.063*sin(t*2.7));
    line(0,-halo-17,0,162,gilt,1);
    star(0,-halo-17,15,gilt,kite);star(0,-halo-17,6,navy,kite);
    star(0,96,65,'#b88f53',kite);star(0,96,62,navy,kite);
    star(0,96,23,'#f3d994');point(0,135,2,gilt);
    c.restore();
    const rings=front=>{
      orbit(134,.24+.11*sin(t*.8),-.37+.16*sin(t*.9)+shock*.48,t*1.3,front);
      orbit(78,.43+.19*sin(t*.7),1.07+.14*cos(t*.69)-shock*.55,-t*.83,front);
    };
    rings(false);
    disk(t,bite,glyph,swallow,shock);
    rings(true);
    for(const hit of impacts){
      const f=(t-hit)/.68;
      if(f>=1)continue;
      c.globalAlpha=(1-f)*reveal;
      arc(0,0,58+f*121,58+f*121,gilt,1.5);
    }
    c.restore();
    return base;
  };
}
