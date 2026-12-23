// A cut-paper automaton. The flower opens along a hidden horizontal hinge.
// Its two halves are clipped from the same moving print, never scaled images.
import { Vector3 } from 'three';

const {sin,cos,PI,min,max}=Math;
const TAU=2*PI;
const clamp=x=>max(0,min(1,x));
const ease=(t,a,b)=>{const f=clamp((t-a)/(b-a));return f*f*(3-2*f);};
const pulse=(t,a,b)=>sin(PI*clamp((t-a)/(b-a)))**2;
const ink='#1e0d28',paper='#fff6d8',red='#f51e4b',pink='#ff70b4',gold='#ffe42b',blue='#3854fa',mint='#27e9c4';
const colors=[red,'#ff8928',gold,'#a5ee30',mint,'#36bdf9',blue,'#9551ed',pink,'#fd248c'];
const diamond=new Path2D('M0 -1Q.12 -.18 .82 0Q.1 .19 0 1Q-.08 .16 -.82 0Q-.11 -.16 0 -1');
const petal=new Path2D('M-2 -34 Q-33 -57 -22 -78 C-13 -96 -1 -86 0 -82 C7 -91 21 -93 25 -75 Q31 -55 0 -34Z');
const dress=new Path2D('M-15 -85 Q-16 -57 -48 -43 Q0 -21 48 -43 Q17 -53 15 -85Z');
const collar=new Path2D('M-40 -83Q-42 -59 -26 -69Q-23 -49 -11 -66Q0 -43 11 -66Q24 -50 26 -69Q41 -59 40 -83Z');
const shoe=new Path2D('M-8 -9L7 -11C10 -20 27 -19 29 -9Q33 3 -8 0Z');
const eye=new Path2D('M-41 0Q-5 -48 41 0Q4 48 -41 0Z');
const heart=new Path2D('M0 6C-18 -6 -4 -11 0 -5C4 -11 18 -6 0 6Z');

export function makeBloom(canvas,project){
  const c=canvas.getContext('2d'),p=new Vector3();
  const at=(x,y,rotation=0)=>{c.save();c.translate(x,y);c.rotate(rotation);};
  function paint(path,color,width=0,stroke=ink){
    if(color){c.fillStyle=color;c.fill(path);}
    if(width){c.lineWidth=width;c.strokeStyle=stroke;c.stroke(path);}
  }
  function disk(x,y,r,color,w=0,outline=ink){
    c.beginPath();c.arc(x,y,r,0,TAU);
    if(color){c.fillStyle=color;c.fill();}
    if(w){c.lineWidth=w;c.strokeStyle=outline;c.stroke();}
  }
  function oval(x,y,rx,ry,color){
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=color;c.fill();
  }
  function line(x,y,u,v,color,w){
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);
    c.lineWidth=w;c.strokeStyle=color;c.stroke();
  }
  function star(x,y,r,color,a=0){
    at(x,y,a);c.scale(r,r);paint(diamond,color);c.restore();
  }
  const swatch=document.createElement('canvas');swatch.width=swatch.height=14;
  const pen=swatch.getContext('2d');
  pen.fillStyle=ink;pen.fillRect(0,0,14,14);pen.fillStyle=paper;pen.fillRect(0,0,7,7);pen.fillRect(7,7,7,7);
  const checks=c.createPattern(swatch,'repeat');
  const dotTile=document.createElement('canvas');dotTile.width=dotTile.height=7;
  const g=dotTile.getContext('2d');g.fillStyle='#45133860';
  g.beginPath();g.arc(2,2,1.17,0,TAU);g.fill();
  const dots=c.createPattern(dotTile,'repeat');

  function puppet(time,facing,run,shock,open,glyph){
    for(const side of [-1,1]){
      at(side*14,-41,side*(.18+run*.63));
      line(0,0,0,34,ink,13);line(0,0,0,34,paper,8);
      for(let i=0;i<4;i++)line(-4,i*9,4,i*9,red,4);
      at(0,36,-side*.31);c.scale(side,1);
      paint(shoe,red,3.3);oval(19,-13,4,1.7,paper);
      c.restore();c.restore();

      at(side*17,-79,side*(.54+.42*sin(4*time+side)+shock*1.77+open*.65));
      line(0,0,side*25,29,ink,7);
      disk(0,0,14,side>0?blue:pink,3);
      disk(side*25,30,7,gold,2);
      line(side*25,30,side*39,42,ink,6);
      disk(side*39,42,10,paper,3);disk(side*32,46,5,paper,1.7);
      c.restore();
    }
    paint(dress,red,4);
    c.save();c.clip(dress);
    for(let i=-3;i<=3;i++){
      at(0,-89,-i*.228);
      c.fillStyle=i%2===0?pink:ink;
      c.fillRect(-3,0,6,76);c.restore();
    }
    c.fillStyle=checks;c.fillRect(-53,-46,106,18);c.restore();
    paint(collar,paper,3);
    disk(0,-55,13,gold,2.5);
    if(glyph){
      c.fillStyle=ink;c.font='bold 17px serif';c.textAlign='center';c.textBaseline='middle';
      c.fillText(glyph,0,-54,20);
    }else star(0,-55,9,ink,facing*.4);
  }

  function iris(x,y,r,time,shock,blink,facing){
    at(x,y);c.scale(r/41,max(.045,1-blink)*r/41);
    paint(eye,paper,3.7);
    c.save();c.clip(eye);
    at(facing*8+sin(time*3.1)*3,2+shock*8);
    disk(0,0,21,mint,3);
    for(let i=0;i<12;i++){
      const a=i*TAU/12+time*.32;
      line(13*cos(a),13*sin(a),18*cos(a),18*sin(a),blue,2.3);
    }
    disk(0,0,13+shock*4,ink);star(-4,-4,8,paper);disk(7,4,2.6,paper);
    c.restore();c.restore();
    for(let j=-2;j<=2;j++)line(j*12,-23+j*j*2.4,j*15,-31+j*j*2.4,ink,3);
    c.restore();
  }
  function flower(time,twist,spread,shock,blink,facing){
    // Offset colored plates and halftone shadows give the petals a printed edge.
    at(0,0,twist);
    for(let i=0;i<10;i++){
      const angle=(i+.5)*TAU/10;
      at(0,0,angle+.039*sin(time*4.7+i*1.7));
      const pop=1+.049*sin(time*4+i*2.1)+shock*.16*cos(i*23);
      c.scale(.99,pop*(1+.09*spread));
      c.save();c.translate(2,3);paint(petal,ink);c.restore();
      paint(petal,colors[i],3.3);
      c.save();c.clip(petal);
      c.fillStyle=dots;c.fillRect(-25,-64,60,30);
      if(i%3===0){
        for(let j=-2;j<3;j++)line(-30,-63+j*13,30,-99+j*13,paper,5);
      }else if(i%3===1){
        for(let j=-2;j<3;j++)disk(j*9,-71+4*sin(j*4),3.3,paper);
      }
      c.restore();
      if(i%2===0){
        at(0,-65,-angle-twist);
        disk(0,0,9,paper,2.3);disk(sin(time*3+i)*3,0,4.8,ink);disk(0,-1.7,1.8,paper);
        c.restore();
      }else star(0,-66,11,ink,.4);
      c.restore();
    }
    c.restore();
    disk(0,0,56,checks,4);disk(0,0,49,gold,3);
    disk(0,0,44,null,1.2,'#fa7a14');
    iris(0,0,37,time,shock,blink,facing);
    for(const s of [-1,1])oval(s*27,23,7,3,red);
    star(0,33,6,red);
  }
  function jaws(time,twist,gape,shock,blink,facing){
    if(gape<.01){flower(time,twist,0,shock,blink,facing);return;}
    const gap=gape*49;
    // The eye itself splits, with an impossible second stage behind it.
    oval(0,0,67,51+gap,ink);
    for(let j=0;j<7;j++){
      const f=(j/7+time*1.66)%1;
      c.save();c.scale(1,.75+gape*.35);
      disk(0,0,9+f*51,null,.6+3*f,j%2?'#6b245c':'#e01b55');
      c.restore();
    }
    disk(0,0,27,ink);
    for(const s of [-1,1]){
      at(0,s*gap);
      c.save();
      c.beginPath();c.rect(-155,s===1?0:-155,310,155);c.clip();
      flower(time,twist,gape,shock,blink,facing);
      c.restore();
      line(-58,0,58,0,ink,6);line(-54,0,54,0,red,3);
      c.scale(1,-s);
      for(let i=-4;i<=4;i++){
        const x=i*12;
        c.beginPath();c.moveTo(x-6,0);c.lineTo(x+6,0);c.lineTo(x+2,(i%2?13:8)*gape);c.closePath();
        c.fillStyle=i%3?paper:gold;c.fill();c.strokeStyle=ink;c.lineWidth=2;c.stroke();
      }
      c.restore();
    }
  }
  // Hinges follow a bowed spine. Each valley is the next panel's root.
  function bellows(x,y,dx,dy,bow){
    const len=Math.hypot(dx,dy);
    at(x,y,Math.atan2(dy,dx));c.lineJoin='round';
    const section=i=>[len*i/16,bow*sin(PI*i/16)+(i%2?4:-4)];
    for(let i=0;i<16;i++){
      const [u,v]=section(i),[a,b]=section(i+1);
      const h=17+i*.54,w=i%2?5:-5;
      c.beginPath();c.moveTo(u,v-h-w);c.lineTo(a,b-h+w);c.lineTo(a,b+h-w);c.lineTo(u,v+h+w);c.closePath();
      c.fillStyle=i%2?ink:i%4===0?mint:pink;c.fill();
      c.strokeStyle=ink;c.lineWidth=1.75;c.stroke();
      if(i%2)line(u,v-12,a,b+12,paper,1);
    }
    c.restore();
  }

  return ({t,up,open,dive,alarm,flinch,mealTime:e,swallow,motion,target,impacts,glyph})=>{
    c.setTransform(canvas.width/800,0,0,canvas.height/600,0,0);
    c.clearRect(0,0,800,600);c.lineCap='round';c.lineJoin='round';
    const {x,z,lift,squash,lean,yaw}=motion;
    const ground=project(p.set(x,0,z)),facing=clamp((yaw+1)/.8+0.5)*2-1;
    const scale=.98+z*.00042;
    const shock=clamp(flinch+.30*alarm);
    const revealed=up*(1-dive),shrink=1-.76*dive;
    const tension=pulse(e,.04,.41);
    const lunge=ease(e,.32,.63)*(1-ease(e,.88,1.13));
    const gape=ease(e,.30,.55)*(1-ease(e,.755,.885));
    const contact=pulse(e,.86,1.02);
    const step=sin(t*5.1)*5+lean*6;
    const X=ground.x,Y=ground.y-lift+274*(1-revealed);
    const size=scale*shrink;
    oval(ground.x,ground.y,144*open,25*open,ink);
    if(!revealed)return ground;
    at(ground.x,ground.y);c.scale(1,.21);
    const grad=c.createRadialGradient(0,0,0,0,0,134*scale);
    grad.addColorStop(0,'#39073354');grad.addColorStop(1,'#39073300');
    c.globalAlpha=revealed/(1+lift*.03);disk(0,0,134*scale,grad);c.restore();
    const headX=X+size*(step+facing*(7-32*tension-22*shock));
    const headY=Y-size*(156+5*cos(t*5)+lean*8-29*tension-33*shock-65*squash);
    const tx=max(135,min(665,target.x)),ty=min(417,target.y-20);
    const hx=headX+(tx-headX)*lunge,hy=headY+(ty-headY)*lunge;
    c.save();
    if(revealed<1){c.beginPath();c.rect(0,0,800,ground.y+7);c.clip();}
    at(X,Y);c.scale(size,size);
    puppet(t,facing,lean,shock,lunge,glyph);c.restore();
    bellows(X,Y-81*size,hx-X,hy-Y+81*size,-46*facing*lunge);
    const since=t-(impacts.at(-1)??-10);
    const spin=impacts.reduce((sum,hit)=>sum+ease(t-hit,0,.73)*TAU,0);
    const twist=.14*sin(t*2.9)+.07*sin(t*4.31)+spin+TAU*dive;
    const blink=max(pulse(t%3.78,2.48,2.65),flinch);
    const snap=contact+.36*swallow;
    at(hx,hy,.13*sin(t*3)+.19*lean+facing*(.22*tension-.27*gape)+.21*shock);
    c.scale(size*(1+.16*gape+.25*snap),size*(1-.24*snap-.12*shock));
    jaws(t,twist,gape,shock,blink,facing);c.restore();
    c.restore();
    const burst=impacts.length&&since<.84?since:(1-Math.sqrt(swallow));
    if(burst<.84){
      const f=burst/.84;
      for(let i=0;i<21;i++){
        const a=i*2.4,r=78+(83+i%4*16)*Math.sqrt(f);
        at(hx+r*cos(a),hy+r*sin(a)+62*f*f,a+f*6);
        const k=sin(PI*f);c.scale(k,k);
        if(i%4===0)paint(heart,colors[i%10],1.6);
        else if(i%3===0)star(0,0,11,colors[i%10]);
        else{c.fillStyle=colors[i%10];c.fillRect(-3,-8,6,16);}
        c.restore();
      }
    }
    return {x:hx,y:hy};
  };
}
