// Local miniature, world-space footsteps. The same three rigs are used on
// the observation page. Only the glass underneath them is sampled here.
import { containsBody, projectBody, impactRays } from './visitor-touch.js';
import { makeScavenger } from './scavenger-model.js';
import { cellKey } from '../shared/world.js';

const {sin,cos,PI,min,max}=Math;
const clamp=x=>max(0,min(1,x));
const mix=(a,b,t)=>a+(b-a)*t;
const ease=(x,a,b)=>{const u=clamp((x-a)/(b-a));return u*u*(3-2*u);};
const bell=(x,a,b)=>sin(PI*clamp((x-a)/(b-a)))**2;
function place(s,c) {
  const {x,y}=s.project(c.x,c.y);
  return {x:x+(c.width-1)*s.cell.width/2,y};
}
const glyph=(c,s)=>c.sample || s.cells.get(cellKey(c.x,c.y))?.text;

// A small texture, in the same local coordinates as the refraction shader.
// No screenshots, pixel reads or full-screen map uploads.
function paperPatch(paper,s,x,y,w,h,samples) {
  const dpr=devicePixelRatio||1,ctx=paper.getContext('2d');
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle='white';ctx.fillRect(0,0,paper.width,paper.height);
  ctx.setTransform(paper.width/w,0,0,paper.height/h,-x*paper.width/w,-y*paper.height/h);
  ctx.drawImage(s.canvas,0,0,s.canvas.width/dpr,s.canvas.height/dpr);
  for (const c of samples) mapInk(ctx,s,c,0,place(s,c),null,0);
  const things=document.getElementById('things');
  if (things.width && things.style.width) {
    const matrix=new DOMMatrix(things.style.transform || undefined);
    ctx.globalCompositeOperation='multiply';
    ctx.globalAlpha=s.writing ? .36 : 1;
    ctx.drawImage(things,parseFloat(things.style.left)+matrix.e,parseFloat(things.style.top)+matrix.f,
      parseFloat(things.style.width),parseFloat(things.style.height));
    ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  }
}

function mapInk(ctx,s,c,u,mouth,kind,t) {
  const cell=s.cells.get(cellKey(c.x,c.y)),text=glyph(c,s);
  if (!text) return;
  const pos=place(s,c);
  const q=kind==='silk'?u*u:ease(u,.28,1);
  const swing=sin(q*PI),k=s.zoom;
  ctx.save();
  ctx.translate(mix(pos.x,mouth.x,q),mix(pos.y+1,mouth.y,q)-swing*7*k);
  ctx.font=18*k+'px '+s.mapFont;
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle=c.sample?'#6c5645':s.inkColor(cell);
  ctx.globalAlpha=(c.sample?1:s.inkOpacity(cell))*(1-q**5);
  if (kind==='silk' && u>0) {
    const angle=Math.atan2(mouth.y-pos.y,mouth.x-pos.x);
    ctx.rotate(angle);
    const d=Math.hypot(mouth.y-pos.y,mouth.x-pos.x)*(1-q);
    for(let i=0;i<10;i++){
      const f=(t*2.2+i*.618)%1, dy=sin(i*7+t*6)*(1-f)*14*k;
      ctx.beginPath();ctx.moveTo(d*f,dy);ctx.lineTo(d*f+6*k,dy*.61);
      ctx.strokeStyle='rgba(55,41,36,'+swing*.65+')';ctx.lineWidth=.9*k;ctx.stroke();
    }
    ctx.scale((1+.88*swing)*(1-q**5),1-q**1.5);ctx.rotate(-angle+q*.54);
  } else {
    ctx.rotate(.65*q);ctx.scale(1-.6*q,1-q);
    if (kind==='bloom' && q>.03) {
      ctx.lineWidth=1.8*k;ctx.strokeStyle='#1e0d28';ctx.strokeText(text,0,0);
      ctx.fillStyle='#fff6d8';
    }
  }
  ctx.fillText(text,0,0);ctx.restore();
}
const heart=new Path2D('M0 9C-18 -4 -6 -13 0 -6C6 -13 18 -4 0 9Z');
const flight=.30;
// A single projectile travels *into* the visitor, then breaks on impact.
// Little hearts drifting back out made the visitor look delighted.
function pulse(ctx,start,tip,age,reduced) {
  if (age<0) return;
  if (age>=flight) return impactRays(ctx,tip.x,tip.y,age-flight,reduced);
  const f=ease(age,0,flight);
  ctx.save();
  ctx.translate(mix(start.x,tip.x,f),mix(start.y,tip.y,f)-(reduced?0:32)*sin(f*PI));
  const scale=reduced?1:1+.45*sin(f*PI);
  ctx.scale(scale,scale);
  ctx.strokeStyle='#fff';ctx.lineWidth=2.5;ctx.stroke(heart);
  ctx.fillStyle='#ed2346';ctx.fill(heart);
  ctx.restore();
}
function layer(parent,tag='canvas') {
  const el=document.createElement(tag);
  el.style.cssText='position:absolute;left:0;top:0;pointer-events:none';
  parent.append(el);
  return el;
}
export function createStage() {
  const root=document.createElement('div');
  root.id='map-visitor';root.setAttribute('aria-hidden','true');
  root.style.cssText='position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none';
  root.hidden=true;
  document.getElementById('input').before(root);
  const ground=layer(root),box=layer(root,'div'),gl=layer(box),flat=layer(box),air=layer(root);
  const back=ground.getContext('2d'),front=air.getContext('2d'),paper=document.createElement('canvas');
  paper.width=640;paper.height=480;
  const model=makeScavenger(gl,flat);
  const context=gl.getContext('webgl2');
  const nose=yaw=>model.projectFood({x:.78*(245*cos(yaw)+148*sin(yaw)),z:.78*(148*cos(yaw)-245*sin(yaw))});
  const left=nose(-1.94),right=nose(-.03);
  let px,py,last,phase,lastSwallow=-10000,stamp='',burst=0,side=1,oldSide=1;
  let atHit,prevShift,settle,hover=0,plate;
  let body=[],shots=[];
  function pick(x,y) { return containsBody(body,x,y); }
  function fit(s) {
    const dpr=min(2,devicePixelRatio||1);
    const w=Math.round(s.size.width*dpr),h=Math.round(s.size.height*dpr);
    if (px===w && py===h) return;
    px=w;py=h;
    for (const c of [back,front]) {
      c.canvas.width=w;c.canvas.height=h;
      c.canvas.style.width=s.size.width+'px';c.canvas.style.height=s.size.height+'px';
      c.setTransform(dpr,0,0,dpr,0,0);
    }
    // Fixed backing resolution also during pinch zoom. No reallocations
    // on the renderer or the auxiliary render targets in an animation.
    model.resize(Math.round(388*dpr),Math.round(291*dpr));
    for (const c of [gl,flat]) {c.style.width='100%';c.style.height='100%';}
  }
  function hide() {
    root.hidden=true;delete root.dataset.phase;delete root.dataset.kind;
    last=phase=atHit=prevShift=settle=plate=undefined;
    body=[];shots=[];
    stamp='';burst=0;lastSwallow=-10000;
  }
  function prepare(kind,s) {
    hide();fit(s);
    if (context.isContextLost()) throw Error('WebGL context lost');
    gl.hidden=kind==='bloom';flat.hidden=kind!=='bloom';
    // Compile and initialise on the hidden layer, before accepting a visit.
    const target={x:450,y:300};
    model.render({kind,dt:0,t:0,mealTime:0,up:1,dive:0,open:0,sniff:0,alarm:0,flinch:0,
      bite:0,swallow:0,glyph:'',impacts:[],burst:0,leaving:false,target,
      motion:{x:0,z:0,lift:0,yaw:0,lean:0,squash:0},field:{map:true,paper,food:[target],remaining:[],first:0}});
  }
  function shift(kind,sign) {
    if (kind==='lens') return {x:400+sign*70,y:325};
    if (kind==='bloom') return {x:400+sign*130,y:326};
    return sign===1?right:left;
  }
  function paint(m,s,delta,valid) {
    if (context.isContextLost()) throw Error('WebGL context lost');
    fit(s);
    const now=performance.now(),dt=last?clamp((now-last)/1000):0;
    last=now;
    const {kind,travel,chew}=m;
    const age=m.age+delta,t=(m.elapsed+delta)/1000;
    const rising=m.phase==='rise',jump=m.phase==='seek'||m.phase==='roam',escape=m.phase==='escape';
    const retreat=escape?age-flight*1000:age;
    const leaving=(escape && retreat>=0) || m.phase==='leave',struck=escape||m.phase==='shock';
    const flatKind=kind==='bloom',lens=kind==='lens';
    const from=place(s,m.from),to=place(s,m.to);
    if (phase!==m.step) {
      oldSide=side;
      if (jump || phase===undefined) side=to.x<s.size.width/2?-1:1;
      if (phase===undefined) oldSide=side;
      phase=m.step;
      root.dataset.kind=kind;root.dataset.phase=m.phase;
      if (struck) atHit=prevShift;
      if (lens) {
        // Leave a visible stretch of paper between the line and the fold.
        // Pick the open side once, so panning never flips a meal midair.
        hover=m.phase==='seek'?(to.y<s.size.height*.42?1:-1)*(s.reduced?98:156):0;
        settle=jump || m.phase==='rest' || m.phase==='leave'?prevShift:null;
      }
    }
    const k=356/800*max(.73,min(1.36,s.zoom));
    const w=k*800,h=k*600;
    const a=shift(kind,oldSide),b=shift(kind,side);
    const q=jump?clamp(age/travel):1;
    const progress=lens?ease(q,0,1):ease(q,.10,.89);
    const beat=sin(PI*q),arc=sin(PI*progress),amp=s.reduced ? .32 : 1;
    const jumpX=mix(from.x-k*a.x,to.x-k*b.x,progress);
    const jumpY=mix(from.y-k*a.y,to.y-k*b.y,progress);
    const recoil=struck&&atHit?1-ease(age,0,420):0;
    const x=jumpX+(atHit?.x||0)*recoil;
    const driftY=lens?mix(settle?.y||0,hover*k,jump?progress:ease(age,150,1050)):0;
    const y=jumpY+(atHit?.y||0)*recoil+driftY;
    prevShift={x:x-to.x+k*b.x,y:y-to.y+k*b.y};
    const yaw=mix(oldSide===1?-.03:-1.94,side===1?-.03:-1.94,progress);
    const zoomed=flatKind?sin(q*3*PI)**2:arc;
    const motion={x:0,z:0,yaw,lift:amp*zoomed*(lens?24:flatKind?39:94),
      lean:amp*(flatKind?sin(q*3*PI):.2*sin(progress*2*PI)),
      squash:amp*(flatKind ? .14*cos(q*6*PI)*beat:.13*bell(q,0,.2)-.08*arc+.19*bell(q,.81,1))};
    const up=rising?ease(age,180,1300):1;
    // The server vetoes the bite immediately. All three rigs wait for
    // contact before scattering, flinching or opening their escape hole.
    const dive=leaving?ease(retreat,escape?520:150,escape?1900:1690):0;
    const open=rising?ease(age,0,500)*(1-ease(age,1030,1640)):leaving?ease(retreat,0,400)*(1-ease(retreat,1310,2000)):0;
    const impacts=m.hits.map(hit=>t-(hit+delta)/1000+flight).filter(hit=>hit<=t && t-hit<5);
    const since=t-(impacts.at(-1)??-10);
    const flinch=(bell(since,0,.39)+bell(since,.32,.9)*.47)*.91;
    const alarm=escape && leaving?(1-dive):impacts.length*.18;
    for (const shot of shots) if (!shot.landed && t-shot.start>=flight) {
      shot.landed=true;burst=13;
    }
    const eating=m.phase==='seek' && m.targets.length>0 && m.targets.every(valid);
    const e=eating?clamp((age-travel)/chew)*1.13:0;
    const sniff=(.25+.22*sin(t*2.6))*(1-alarm)+.47*bell(e,0,1.11);
    const bite=ease(e,.31,.73)*(1-ease(e,1,1.13));
    const swallow=(1-clamp((now-lastSwallow)/1000))**2;
    const target={x:(to.x-x)/k,y:(to.y-y)/k};
    const u=flatKind?ease(e,.72,.91):clamp((e-.51)/.59);
    const lifted=eating && (lens?e>.025:u>0);
    const samples=(m.samples||[]).filter(c=>valid(c) && !m.missing.some(d=>d.x===c.x&&d.y===c.y) &&
        !(lifted&&m.targets.some(d=>d.x===c.x&&d.y===c.y)));
    let field=null;
    if (lens) {
      paperPatch(paper,s,x,y,w,h,samples);
      // Capture only the validated glyphs under this bite. On a successful
      // commit the cell update can arrive before the final few frames.
      if(lifted && !plate?.closing) {
        const letters=m.targets.map(c=>{
          const pos=place(s,c),cell=s.cells.get(cellKey(c.x,c.y));
          return {x:(pos.x-x)/k,y:(pos.y+1-y)/k,text:glyph(c,s),
            color:c.sample?'#6c5645':s.inkColor(cell),opacity:c.sample?1:s.inkOpacity(cell)};
        });
        // The server chooses its best target first. Fan the letters out in
        // screen order instead, even for a word spanning the torus seam.
        const ordered=letters.slice().sort((a,b)=>a.x-b.x || a.y-b.y);
        for(const letter of letters)letter.order=ordered.indexOf(letter);
        plate={letters,step:m.step,font:s.mapFont,size:18*s.zoom/k};
      } else if(!plate?.closing || now-lastSwallow>=300)plate=null;
      field={food:[target],paper,map:true,remaining:[],first:0,plate,
        close:plate?.closing?clamp((now-lastSwallow)/300):0,reduced:s.reduced};
    }
    const mouth=model.render({kind,dt:min(.08,dt),t,mealTime:e,target,up,dive,open,alarm,flinch,sniff,bite,
      impacts,leaving,field,
      swallow,glyph:stamp,motion,burst});
    burst=0;
    const tip={x:x+k*mouth.x,y:y+k*mouth.y};
    box.style.width=w+'px';box.style.height=h+'px';
    box.style.transform='translate3d('+x+'px,'+y+'px,0)';
    back.clearRect(0,0,s.size.width+1,s.size.height+1);
    front.clearRect(0,0,s.size.width+1,s.size.height+1);
    for (const c of samples) mapInk(back,s,c,0,tip,kind,t);
    if (lifted && !lens) for (const c of m.targets) mapInk(front,s,c,u,tip,kind,t);
    if (shots.length) {
      shots=shots.filter(shot=>t-shot.start<.63);
      const center=mouth.body?.[0];
      const contact=center?{x:x+k*center.x,y:y+k*center.y}:tip;
      for (const shot of shots)
        pulse(front,shot.button || place(s,shot.source),contact,t-shot.start,s.reduced);
    }
    root.hidden=false;
    const visible=up>.15 && dive<.92 && tip.x>0 && tip.y>0 && tip.x<s.size.width && tip.y<s.size.height;
    body=visible && !leaving && !escape && up>.54?projectBody(mouth,x,y,k):[];
    return {visible,lifted,tip,close:jump && e>=.72};
  }
  return {hide,prepare,paint,pick,
    outline:()=>body,
    swallow(c,s,step){
      if(plate?.step===step)plate.closing=true;
      stamp=glyph(c,s)||'';lastSwallow=performance.now();burst=10;
    },
    hit(m,s){
      if (m.age>600) return;
      const shot={start:(m.elapsed-m.age)/1000,source:m.source};
      if (m.fromButton) {
        const button=document.getElementById('action').getBoundingClientRect();
        const origin=s.canvas.getBoundingClientRect();
        shot.button={x:button.left+button.width/2-origin.left,y:button.top+button.height/2-origin.top};
      }
      if (shot.button || shot.source) shots.push(shot);
    }
  };
}
