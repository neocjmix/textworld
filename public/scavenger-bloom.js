// A cut-paper automaton. The flower opens along a hidden horizontal hinge.
// Its two halves are clipped from the same moving print, never scaled images.
import { printSheets } from './bloom/print.js';
import { Vector3 } from 'three';

const {sin,cos,PI,min,max}=Math;
const TAU=2*PI;
const clamp=x=>max(0,min(1,x));
const ease=(t,a,b)=>{const f=clamp((t-a)/(b-a));return f*f*(3-2*f);};
const pulse=(t,a,b)=>sin(PI*clamp((t-a)/(b-a)))**2;
const ink='#1e0d28',paper='#fff6d8',red='#f51e4b',pink='#ff70b4',gold='#ffe42b',blue='#3854fa',mint='#27e9c4';
const colors=[red,'#ff8928',gold,'#a5ee30',mint,'#36bdf9',blue,'#9551ed',pink,'#fd248c'];
const diamond=new Path2D('M0 -1Q.12 -.18 .82 0Q.1 .19 0 1Q-.08 .16 -.82 0Q-.11 -.16 0 -1');
const dress=new Path2D('M-15 -85 Q-16 -57 -48 -43 Q0 -21 48 -43 Q17 -53 15 -85Z');
const collar=new Path2D('M-40 -83Q-42 -59 -26 -69Q-23 -49 -11 -66Q0 -43 11 -66Q24 -50 26 -69Q41 -59 40 -83Z');
const shoe=new Path2D('M-8 -9L7 -11C10 -20 27 -19 29 -9Q33 3 -8 0Z');
const eye=new Path2D('M-41 0Q-5 -48 41 0Q4 48 -41 0Z');
const heart=new Path2D('M0 6C-18 -6 -4 -11 0 -5C4 -11 18 -6 0 6Z');

export function makeBloom(canvas,project){
  const c=canvas.getContext('2d'),p=new Vector3();
  const at=(x,y,rotation=0)=>{c.save();c.translate(x,y);c.rotate(rotation);};
  // Canvas shadows use backing pixels. Keep the light above the puppet
  // as the pieces turn, and cast just once per cutout, before its print.
  let pixelScale=1;
  function shadow(height,draw){
    const offset=height*pixelScale;
    c.save();
    c.shadowColor='rgba(38,19,32,.43)';
    c.shadowOffsetX=offset*.48;
    c.shadowOffsetY=offset;
    c.shadowBlur=offset*1.25;
    draw();
    c.restore();
  }
  function paint(path,color,width=0,stroke=ink,height=0){
    if(color){
      c.fillStyle=color;
      if(height)shadow(height,()=>c.fill(path));else c.fill(path);
    }
    if(width){c.lineWidth=width;c.strokeStyle=stroke;c.stroke(path);}
  }
  function disk(x,y,r,color,w=0,outline=ink,height=0){
    c.beginPath();c.arc(x,y,r,0,TAU);
    if(color){
      c.fillStyle=color;
      if(height)shadow(height,()=>c.fill());else c.fill();
    }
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
  const sheets=printSheets();

  // Use filled silhouettes for the limbs and skirt. A stroke alone can
  // leave almost no shadow below the paper edge on WebKit.
  function limb(x,y,dx,dy,width){
    at(x,y,Math.atan2(dy,dx));
    const r=width/2;
    c.beginPath();
    c.roundRect(-r,-r,Math.hypot(dx,dy)+width,width,r);
    c.fillStyle=ink;
    shadow(5.5,()=>c.fill());
    c.restore();
  }
  function puppet(time,facing,run,shock,open,glyph){
    for(const side of [-1,1]){
      at(side*14,-41,side*(.18+run*.63));
      limb(0,0,0,34,13);line(0,0,0,34,paper,8);
      for(let i=0;i<4;i++)line(-4,i*9,4,i*9,red,4);
      at(0,36,-side*.31);c.scale(side,1);
      paint(shoe,red,3.3,ink,7);oval(19,-13,4,1.7,paper);
      c.restore();c.restore();

      at(side*17,-79,side*(.05+.35*sin(4*time+side)-shock*.9-open*.57));
      limb(0,0,side*25,29,7);
      disk(0,0,14,side>0?blue:pink,3,ink,5);
      disk(side*25,30,7,gold,2,ink,4.5);
      limb(side*25,30,side*14,12,6);
      disk(side*39,42,10,paper,3,ink,7);disk(side*32,46,5,paper,1.7);
      c.restore();
    }
    paint(dress,paper,9,paper,9);paint(dress,red,3);
    c.save();c.clip(dress);
    for(let i=-3;i<=3;i++){
      at(0,-89,-i*.228);
      c.fillStyle=i%2===0?pink:ink;
      c.fillRect(-3,0,6,76);c.restore();
    }
    c.fillStyle=checks;c.fillRect(-53,-46,106,18);c.restore();
    paint(collar,paper,3,ink,5.5);
    disk(0,-55,13,gold,2.5,ink,4.5);
    if(glyph){
      c.fillStyle=ink;c.font='bold 17px serif';c.textAlign='center';c.textBaseline='middle';
      c.fillText(glyph,0,-54,20);
    }else star(0,-55,9,ink,facing*.4);
  }

  const smile=new Path2D('M-12 23 Q-2 27 12 22 Q10 35 1 35 Q-9 35 -12 23Z');
  const lid=new Path2D('M-22 0 Q-3 -19 22 0');
  function expression(time,blink,facing,shock){
    shadow(6,()=>c.drawImage(sheets.face,-64,-64,128,128));
    for(const s of [-1,1])line(s*28,12,s*25,18,paper,1.8);
    at(0,-7);
    if(blink>.8){
      paint(lid,null,5);
    }else{
      c.scale(1,1-blink);
      disk(0,0,27,paper,3.5,ink,3);
      for(let j=-1;j<=1;j++)line(j*13,-27+j*j*4,j*17,-33+j*j*4,ink,3.7);
      at(facing*4+sin(time*3.1)*1.8,1+shock*3);
      disk(0,0,21,'#45d3d9',2.7);
      disk(0,-2,18,ink);
      oval(-6,-9,7,6,'#fffef6');disk(-12,0,2.3,paper);
      star(8,6,7,paper,.16*sin(time*4));
      c.restore();
    }
    c.restore();
    at(0,24);c.scale(1,.84+.12*sin(time*4)+.6*shock);c.translate(0,-24);
    paint(smile,'#872034',2.6);oval(1,31,6,3.1,'#ff8997');c.restore();
  }
  function flower(time,twist,spread,shock,blink,facing){
    at(0,0,twist);
    for(let i=0;i<10;i++){
      const angle=(i+.5)*TAU/10;
      at(0,0,angle+.039*sin(time*4.7+i*1.7));
      const pop=1+.049*sin(time*4+i*2.1)+shock*.16*cos(i*23);
      c.scale(.99,pop*(1+.055*spread));
      shadow(4.5,()=>c.drawImage(sheets.petals[i],-38,-106,76,84));
      at(0,-73,-angle-twist);
      const awake=ease(spread,.12+.07*(i%4),.68+.08*(i%4));
      if(awake>.01){
        c.scale(.36,.39*awake);
        paint(eye,paper,5,ink,2.5);
        disk(6*sin(time*8+i*7),0,14,ink);disk(-3,-5,3,paper);
      }else if(i===1||i===7||i===4)star(0,0,10,paper,.44);
      c.restore();c.restore();
    }
    c.restore();
    expression(time,blink,facing,shock);
  }
  function throat(time,gape){
    // Nested torn ellipses move inward. The shadows pass under the next layer.
    const pigment=['#40102e','#f84b56','#871442','#f49470','#3c1134','#100919'];
    at(0,0);c.scale(1,.29+.71*gape);
    for(let ring=0;ring<6;ring++){
      const radius=77-ring*9+2.5*sin(time*21-ring*1.6);
      c.beginPath();
      for(let i=0;i<84;i++){
        const a=i*TAU/84;
        const r=radius+(i%2)*3+sin(a*6+ring+time*6)*2;
        c.lineTo(r*cos(a)+sin(time*12+ring)*2,r*.92*sin(a));
      }
      c.closePath();c.fillStyle=pigment[ring];shadow(3,()=>c.fill());
      c.lineWidth=1.6;c.strokeStyle=ink;c.stroke();
    }
    for(let i=0;i<16;i++){
      at(0,0,TAU*i/16+time*1.7);
      const r=44+3*sin(time*17+i*3);
      line(0,r,1,r+6,'#f9e6c3',2.4);c.restore();
    }
    c.restore();
  }
  function jaws(time,twist,gape,shock,blink,facing){
    if(gape<.01){flower(time,twist,0,shock,blink,facing);return;}
    const gap=gape*55;
    throat(time,gape);
    for(const s of [-1,1]){
      // Independently hinged halves. Cut teeth vary in length and lag the snap.
      at(4*s*gape,s*gap,s*gape*(.1*facing+.035*sin(time*17)));
      c.save();
      c.beginPath();c.rect(-155,s===1?0:-155,310,155);c.clip();
      flower(time,twist,gape,shock,blink,facing);
      c.restore();
      shadow(4,()=>line(-58,0,58,0,ink,7));line(-54,0,54,0,red,4);
      c.scale(1,-s);
      for(let i=-5;i<=5;i++){
        const x=i*10, h=(13+5*sin(i*11+s)+3*cos(time*22+i)) *gape;
        at(x,1,-x*.005+.14*sin(time*16+i));
        c.beginPath();c.moveTo(-5,0);c.lineTo(5,0);
        c.lineTo(2,h);c.lineTo(-3,h*.88);c.closePath();
        c.fillStyle=i===s*4?gold:paper;shadow(2.5*gape,()=>c.fill());
        c.strokeStyle=ink;c.lineWidth=1.65;c.stroke();
        line(-3,1,-1,h*.73,'#caa883',1.35);
        c.restore();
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
      c.fillStyle=i%2?ink:i%4===0?mint:pink;shadow(3,()=>c.fill());
      if(i%2===0){
        c.save();c.clip();
        c.drawImage(sheets.petals[i%4===0?7:0],u,-45+v,a-u,84);
        c.restore();
      }
      c.strokeStyle=ink;c.lineWidth=1.75;c.stroke();
      if(i%2)line(u,v-12,a,b+12,paper,1.8);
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
    const lunge=ease(e,.36,.59)*(1-ease(e,.88,1.13));
    const gape=ease(e,.32,.51)*(1-ease(e,.755,.885));
    const contact=pulse(e,.86,1.02);
    const step=sin(t*5.1)*5+lean*6;
    const X=ground.x,Y=ground.y-lift+274*(1-revealed);
    const size=scale*shrink;
    pixelScale=canvas.width/800*size;
    oval(ground.x,ground.y,144*open,25*open,ink);
    if(!revealed)return ground;
    at(ground.x,ground.y);c.scale(1,.21);
    const grad=c.createRadialGradient(0,0,0,0,0,134*scale);
    grad.addColorStop(0,'#39073354');grad.addColorStop(1,'#39073300');
    c.globalAlpha=revealed/(1+lift*.03);disk(0,0,134*scale,grad);c.restore();
    const headX=X+size*(step+facing*(7-32*tension-22*shock));
    const headY=Y-size*(163+5*cos(t*5)+lean*8-29*tension-33*shock-65*squash);
    // Leave space for the outermost petal when both hinges are tilted.
    const margin=160*size;
    const tx=max(margin,min(800-margin,target.x)),ty=min(600-179*size,target.y-20);
    const hx=headX+(tx-headX)*lunge,hy=headY+(ty-headY)*lunge;
    c.save();
    if(revealed<1){c.beginPath();c.rect(0,0,800,ground.y+7);c.clip();}
    at(X,Y);c.scale(size,size);
    puppet(t,facing,lean,shock,lunge,glyph);c.restore();
    bellows(X,Y-81*size,hx-X,hy-Y+81*size,-46*facing*lunge);
    const since=t-(impacts.at(-1)??-10);
    const spin=impacts.reduce((sum,hit)=>sum+ease(t-hit,0,.73)*TAU,0);
    const twist=.14*sin(t*2.9)+.07*sin(t*4.31)+spin+TAU*dive;
    const blink=max(pulse(t%3.78,2.48,2.69),pulse(e,.09,.32),flinch);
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
    // The accordion and puppet remain behind when the jaws dart forward.
    const body=[{x:hx,y:hy,rx:size*(110+15*gape),ry:size*(109+55*gape)},
      {x:X,y:Y-49*size,rx:74*size,ry:65*size}];
    const dx=hx-X,dy=hy-Y+81*size;
    const len=Math.hypot(dx,dy);
    for(let i=1,n=Math.ceil(len/35);i<n;i++){
      const f=i/n,bow=-46*facing*lunge*sin(PI*f)/len;
      body.push({x:X+dx*f-dy*bow,y:Y-81*size+dy*f+dx*bow,rx:29,ry:29});
    }
    return {x:hx,y:hy,body};
  };
}
