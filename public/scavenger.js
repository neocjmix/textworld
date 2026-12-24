// Standalone study. All food, reactions and clocks live on this page.
import { makeScavenger } from './scavenger-model.js';
import { containsBody, projectBody, impactRays } from './visitor-touch.js';
import { drawSprig } from './shared-margin.js';

import { makeFold } from './scavenger-fold.js';
import { makeSom } from './scavenger-som.js';
import { makeEclipse } from './scavenger-eclipse.js';

function createStudies({renderer,camera,project,paper,illustration}) {
  let fold,som;
  return new Map([
    ['eclipse',makeEclipse(illustration,project)],
    ['fold',state=>(fold??=makeFold(renderer,camera,project,paper))(state)],
    ['som',state=>(som??=makeSom(renderer,camera,project,paper))(state)]
  ]);
}

const $=id=>document.getElementById(id);
const frame=$('frame'), ink=$('ink').getContext('2d'), air=$('air').getContext('2d');
const word=$('word'), pause=$('pause');
const {sin,cos,PI,max,min}=Math;
const clamp=x=>max(0,min(1,x));
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const mix=(a,b,t)=>a+(b-a)*t;
const ease=(t,start,duration)=>smooth((t-start)/duration);
const bell=(t,start,span)=>sin(PI*clamp((t-start)/span))**2;
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'});
const letters=s=>Array.from(segmenter.segment(s.trim().replace(/\s+/gu,'')),v=>v.segment).slice(0,4);
const heartPath=new Path2D('M0 10C-19 -3 -7 -14 0 -6C7 -14 19 -3 0 10Z');

drawSprig($('stem'),{colors:['#34528e','#246936','#903620','#656614','#8b4718'],h:104,scale:1,flower:true});
const choices=[...document.querySelectorAll('#cast a')];
let model,kind,name;
try { model=makeScavenger($('model'),$('illustration'),createStudies); }
catch(e){ $('failed').hidden=false; document.querySelector('footer').hidden=true; throw e; }
let map=false,rect,scale=1,contact;
function size(){
  const main=document.querySelector('main');
  const width=Math.round(min(map?356:1250,innerWidth,main.clientHeight*1.43));
  const height=Math.round(width*600/800);
  frame.style.width=width+'px';
  const dpr=min(2.6,max(1.4,devicePixelRatio),1690/width);
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  model.resize(w,h);ink.canvas.width=w;ink.canvas.height=h;
  ink.setTransform(w/800,0,0,h/600,0,0);
  air.canvas.width=innerWidth*dpr;air.canvas.height=innerHeight*dpr;
  air.setTransform(dpr,0,0,dpr,0,0);
  rect=frame.getBoundingClientRect();scale=width/800;
}
function setMap(value){
  map=value;
  $('paper').hidden=!map;
  document.body.classList.toggle('map',map);
  $('large').setAttribute('aria-pressed',String(!map));
  $('map').setAttribute('aria-pressed',String(map));
  size();paint();
}
const time=()=>performance.now()/1000;
const home={x:-65,z:-29,yaw:.03};
const stops=[
  {x:100,z:-130,yaw:-.08},{x:-102,z:16,yaw:-1.89},
  {x:83,z:127,yaw:-.27},{x:-156,z:-254,yaw:-1.92}
];
const food=stops.map(({x,z,yaw})=>model.projectFood({
  x:x+(.78*245*cos(yaw)+.78*148*sin(yaw)),
  z:z+(.78*148*cos(yaw)-.78*245*sin(yaw))
}));
let t=0, phase='rise', age=0, flock=[], impacts=[], swallow='', meal=letters(word.value), remaining=[];
let at=home, trip=null, burst=0, first=0;
const destination=()=> (first+meal.length-remaining.length)%stops.length;

// Anticipate the turn, then conserve horizontal velocity until touchdown.
// A shorter second arc and a damped wobble absorb the impact.
function launch(){
  const to=stops[destination()];
  const distance=Math.hypot(to.x-at.x,to.z-at.z);
  trip={to,elapsed:0,flight:min(.625,.41+distance*.00071)};
  setPhase('jump');
}
function movement(){
  if(!trip)return {...at,lift:0,squash:0,lean:0};
  const {elapsed:s,flight,to}=trip;
  const u=clamp((s-.19)/flight),after=s-.19-flight;
  const anticip=bell(s,0,.19), land=bell(after,-.025,.14);
  const bounce=clamp((after-.08)/.19);
  if(kind==='lens'){
    // The patch coasts past the midpoint differently on each crossing.
    // A fixed launch instant keeps its course stable when paused or resized.
    const departure=t-s;
    const glide=ease(s,.015,flight+.49);
    const swell=4*glide*(1-glide);
    const bow=29*sin(departure*1.25)+16*sin(departure*.61);
    const lift=swell*(16+31*sin(departure*.84)+22*(glide-.5));
    return {x:mix(at.x,to.x,glide)+swell*bow,z:mix(at.z,to.z,glide),lift};
  }
  if(kind==='fold'){
    const glide=ease(s,.04,flight+.30);
    const ripple=sin(PI*glide);
    return {x:mix(at.x,to.x,glide),z:mix(at.z,to.z,glide),yaw:mix(at.yaw,to.yaw,ease(s,0,.53)),
      lift:16*ripple,squash:.11*anticip-.086*ripple+.12*bell(after,.04,.30),lean:ripple};
  }
  if(kind==='bloom'){
    const step=ease(s,.08,flight+.32);
    const beat=sin(step*PI*3);
    return {x:mix(at.x,to.x,step),z:mix(at.z,to.z,step),yaw:mix(at.yaw,to.yaw,step),
      lift:beat**2*39,squash:.14*cos(step*PI*6)*sin(step*PI),lean:beat};
  }
  if(kind==='eclipse'){
    const drift=ease(s,.05,flight+.3);
    return {x:mix(at.x,to.x,drift),z:mix(at.z,to.z,drift),yaw:mix(at.yaw,to.yaw,drift),
      lift:34*sin(PI*drift),lean:sin(PI*drift)*Math.sign(to.x-at.x),squash:0};
  }
  if(kind==='som'){
    // One short skip and a longer pounce, each with its own contact.
    const span=flight+.28, first=clamp((s-.12)/(span*.41));
    const second=clamp((s-.12-span*.41-.065)/(span*.59));
    const slide=.37*first+.63*second;
    const contact=bell(s,.06+span*.41,.17);
    return {x:mix(at.x,to.x,slide),z:mix(at.z,to.z,slide),yaw:mix(at.yaw,to.yaw,smooth(slide)),
      lift:4*first*(1-first)*42+4*second*(1-second)*89,
      squash:.18*bell(s,0,.13)+.18*contact+.21*bell(s,.14+span,.125)-.1*sin(PI*second),
      lean:.23*sin(2*PI*first)+.31*sin(2*PI*second)};
  }
  const slide=u+.035*bell(after,0,.29);
  const turn=ease(s,.03,flight+.08)+.04*bell(after,-.09,.33);
  return {
    x:mix(at.x,to.x,slide),z:mix(at.z,to.z,slide),yaw:mix(at.yaw,to.yaw,turn),
    lift:4*u*(1-u)*flight**2*327+4*bounce*(1-bounce)*13,
    squash:.23*anticip-.123*sin(PI*u)+.275*land-.052*sin(PI*bounce)+.067*bell(after,.24,.12),
    lean:.22*sin(2*PI*u)-.11*anticip-.14*land+.061*sin(PI*bounce)
  };
}
function travel(dt){
  if(!trip)return;
  const contact=.19+trip.flight;
  const prev=trip.elapsed;
  trip.elapsed+=dt;
  if(prev<.19 && trip.elapsed>=.19)burst=14;
  if(prev<contact && trip.elapsed>=contact)burst=22;
  if(trip.elapsed>=contact+.36){
    at=trip.to;trip=null;
    if(phase==='jump')setPhase('eat');
  }
}
let paused=matchMedia('(prefers-reduced-motion: reduce)').matches, last=time();
let exitStart=0, lastImpact=-10, stress=0, held=0, glint=0, mouth, drawAgain=false;
function setPhase(name){
  phase=name; age=0;
  if (['rise','hide','escape'].includes(name)) $('heart').removeAttribute('data-heart-cue');
  frame.dataset.phase=name;
}
function status(text){ if($('state').textContent!==text)$('state').textContent=text; }
function setPause(value){
  paused=value;
  pause.setAttribute('aria-pressed',String(value));
  pause.title=value?'계속 재생':'일시 정지';
  pause.setAttribute('aria-label',pause.title);
  last=time();paint();
}
function start(instant=false){
  const input=letters(word.value);
  if(input.length)meal=input;
  word.value=meal.join('');
  remaining=meal.slice();swallow='';glint=0;
  impacts=[];flock=[];stress=0;held=0;lastImpact=-10;contact=null;
  at=home;trip=null;first=0;burst=0;
  drawAgain=instant;setPhase('rise');size();
}
function feed(){
  if(!letters(word.value).length){word.focus();return;}
  meal=letters(word.value);word.value=meal.join('');word.blur();
  if(['under','hide','escape'].includes(phase))start(true);
  else{
    remaining=meal.slice();swallow='';drawAgain=true;
    first=(trip?.to??at)===stops[0]?1:0;
    held=0;if(phase!=='rise')setPhase('watch');
  }
  size();setPause(false);
}
function heart(){
  if(['under','hide','escape'].includes(phase))return;
  word.blur();
  const b=$('heart').getBoundingClientRect();
  if(flock.filter(h=>!h.hit).length>=3)return;
  const when=max(phase==='rise'?max(0,1.18-age):0, (flock.at(-1)?.launch??-1)+.19-t);
  flock.push({launch:t+when,at:t+when+.48,x:b.left+b.width*.36,y:b.top+16,hit:false});
  setPause(false);
}
function react(){
  if(phase==='escape'||phase==='hide'||phase==='under')return;
  impacts=impacts.filter(u=>t-u<4);
  impacts.push(t);
  lastImpact=t;
  held=1.04;burst=11;
  if(impacts.length>=3){
    exitStart=stress;
    setPhase('escape');
  }
}
function advance(dt){
  t+=dt;travel(dt);
  impacts=impacts.filter(u=>t-u<4);
  for(const h of flock)if(!h.hit && t>=h.at){
    h.hit=true;h.tx=rect.left+mouth.x*scale;h.ty=rect.top+mouth.y*scale;
    react();
  }
  flock=flock.filter(h=>t-h.at<.33);
  const heartWaiting=flock.some(h=>!h.hit);
  const fleeing=phase==='escape';
  stress=mix(stress,fleeing?1:impacts.length*.18,1-Math.exp(-dt*6));
  held=max(0,held-dt);
  const canEat=held===0&&!heartWaiting;
  // A heart interrupts the current inhale. Let the glyph fall back before
  // the next attempt, even when the glyph was nearly swallowed.
  if(phase==='eat' && held>0)age=max(0,age-dt*3);
  if(!trip && (!['watch','eat','rest'].includes(phase)||canEat))age+=dt;
  glint=max(0,glint-dt);
  switch(phase){
    case 'under':
      if(age>1.35){remaining=meal.slice();at=home;first=0;drawAgain=false;setPhase('rise');}
      break;
    case 'rise': if(age>=1.65)setPhase('watch');break;
    case 'watch': if(age>(drawAgain ? .26 : 1.26)&&canEat)launch();break;
    case 'eat':
      if(age>=1.13&&canEat){
        swallow=remaining.shift();glint=1;burst=9;drawAgain=true;
        setPhase(remaining.length?'watch':'rest');
      }
      break;
    case 'rest': if(age>2.9&&canEat)setPhase('hide');break;
    case 'hide':
    case 'escape':
      if(age>(fleeing?2.35:2.1)){
        impacts=[];swallow='';held=0;stress=0;lastImpact=-10;setPhase('under');
      }
      break;
  }
}
function paintHearts(){
  if(!flock.length&&!air.canvas.hasAttribute('data-active'))return;
  air.canvas.toggleAttribute('data-active',flock.length>0);
  air.clearRect(0,0,innerWidth,innerHeight);
  for(const h of flock){
    if(t<h.launch)continue;
    if(h.hit){
      impactRays(air,h.tx,h.ty,t-h.at,matchMedia('(prefers-reduced-motion: reduce)').matches);
      continue;
    }
    const u=clamp((t-h.launch)/.48),r=1.3+.5*sin(PI*u);
    const x=mix(h.x,rect.left+mouth.x*scale,u);
    const y=mix(h.y,rect.top+mouth.y*scale,u)-sin(u*PI)*min(72,innerHeight*.07);
    air.save();air.translate(x,y);air.rotate(.16*sin(u*8));air.scale(r,r);
    air.fillStyle='#ed3d53';air.fill(heartPath);air.restore();
  }
}
function lettering(suck,wind){
  ink.clearRect(0,0,800,600);
  if(kind==='lens')return;
  const font=map?40:42;
  ink.textAlign='center';ink.textBaseline='middle';
  ink.font='600 '+font+'px "AppleMyungjo","Nanum Myeongjo",serif';
  for(let i=remaining.length-1;i>=0;i--){
    const glyph=food[(destination()+i)%food.length];
    const force=i===0?wind:0,u=i===0?suck:0;
    if(kind==='fold'||kind==='bloom'){
      // Both creatures physically reach the food. The letter stays put
      // until the hem catches its corner, or the jaws snap shut.
      const pinch=kind==='fold'?u:ease(force,.61,.39);
      ink.save();
      ink.translate(mix(glyph.x,mouth.x,pinch),mix(glyph.y,mouth.y,pinch));
      ink.rotate(.58*pinch);ink.scale(1-.7*u,1-u);
      if(kind==='bloom'&&pinch>.08){
        ink.lineWidth=5;ink.strokeStyle='#1e0d28';ink.strokeText(remaining[i],0,0);
        ink.fillStyle='#fff6d8';
      }else ink.fillStyle='#544d46';
      ink.fillText(remaining[i],0,0);
      ink.restore();continue;
    }
    const vx=mouth.x-glyph.x,vy=mouth.y-glyph.y;
    const angle=Math.atan2(vy,vx);
    const length=Math.hypot(vx,vy);
    ink.save();ink.translate(glyph.x,glyph.y);ink.rotate(angle);
    if(kind==='eclipse' && force>0){
      // Break the glyph into starlight along the curved orbit.
      const curve=56*sin(PI*u);
      for(let j=0;j<39;j++){
        const f=clamp(1.65*u-j/60);
        ink.fillStyle=j%3?'#bb8434':'#516385';
        ink.globalAlpha=sin(f*PI);
        ink.beginPath();ink.arc(f*length,sin(f*PI)*(56+sin(j*111+t*5)*22),.8+j%4*.45,0,2*PI);ink.fill();
      }
      ink.translate(u*length,curve);ink.rotate(-angle+u*PI*.64);
      ink.scale(1-u*u,1-u*u);ink.globalAlpha=1-u**3;
      ink.fillStyle=u>.34?'#eecc7d':'#353548';ink.fillText(remaining[i],0,0);
      ink.restore();continue;
    }
    if(force>0 && kind==='silk'){
      // Loose flecks lift off the paper first. The vortex narrows toward
      // the bell, then pulls the stretched glyph through in one snap.
      ink.lineCap='round';
      for(let j=0;j<19;j++){
        const q=(t*(2.31+j%4*.42)+j*.618)%1;
        const y=(1-q)*(26+j%6*6)*sin(j*23+q*3.6);
        const x=mix(-26,length,q*q);
        ink.beginPath();ink.moveTo(x,y);ink.quadraticCurveTo(x+6,y,x+4+q*14,y*(1-q*.41));
        ink.lineWidth=.7+(j%4)*.64;
        ink.strokeStyle='rgba(66,49,38,'+force*sin(q*PI)*.83+')';
        ink.stroke();
      }
    }
    if(kind==='som'){
      ink.translate(u*length,34*sin(PI*u));ink.rotate(-angle-.57*sin(PI*u));
      const k=(1-u**4)*(1+.13*sin(PI*u));ink.scale(k,k);
      ink.fillStyle='#634339';ink.fillText(remaining[i],0,0);ink.restore();continue;
    }
    ink.translate(u*length+force*(sin(t*63)*3-7)*(1-u),sin(PI*u)*7+force*3*cos(t*51));
    ink.scale((1+.84*sin(PI*u))*(1-u**5),1-u**1.45);
    ink.rotate(-angle+force*.095*sin(t*44)+.67*u);
    ink.globalAlpha=1-u**6;
    ink.fillStyle='#544d46';ink.fillText(remaining[i],0,0,font*1.13);ink.restore();
  }
}
function paint(dt=0){
  const rising=phase==='rise',eat=phase==='eat',escaping=phase==='escape',leaving=escaping||phase==='hide';
  const up=phase==='under'?0:rising?ease(age,.18,1.12):1;
  const dive=leaving?ease(age,escaping ? .52 : .15,escaping ? 1.38 : 1.54):0;
  const open=phase==='under'?0:rising?ease(age,0,.5)*(1-ease(age,1.03,.61)):
    leaving&&!trip?ease(age,0,.4)*(1-ease(age,1.31,.69)):0;
  const delay=t-lastImpact;
  const flinch=impacts.length?(bell(delay,0,.39)+bell(delay,.32,.58)*.47)*.91:0;
  const alarm=escaping?mix(exitStart,1,ease(age,0,.3))*(1-dive):stress;
  const sniff=(.25+.22*sin(t*2.6))*(1-alarm)+(eat ? .47*bell(age,0,1.11) : 0);
  const bite=eat?ease(age,.31,.42)*(1-ease(age,1,.13)):0;
  const sucking=!eat?0:kind==='fold'?ease(age,.64,.39):kind==='bloom'?ease(age,.77,.115):kind==='eclipse'?ease(age,.16,.94):
    kind==='som'?ease(age,.52,.57):clamp((age-.77)/.34)**2;
  mouth=model.render({kind,dt,t,mealTime:eat?age:0,target:food[destination()],up,dive,open,alarm,flinch,sniff,bite,impacts,leaving,
    field:kind==='lens'?{food,remaining,first:destination(),map}:null,
    swallow:glint*glint,glyph:swallow,motion:movement(),burst});
  burst=0;
  lettering(sucking,bite);paintHearts();
  if(frame.dataset.swallowed!==swallow)frame.dataset.swallowed=swallow;
  const mood=actions[kind]??actions.silk;
  status(paused?'일시 정지':escaping?mood.escape:phase==='under'?'잠시 숨은 '+name:
    held>0?'하트에 깜짝 놀란 '+name:rising?mood.rise:trip?mood.jump:eat?mood.eat:
    phase==='rest'?mood.rest:leaving?mood.hide:'글자를 살피는 중');
  const away=leaving||phase==='under';
  if($('heart').disabled!==away)$('heart').disabled=away;
}
function run(){
  const now=time();
  if(!paused&&!document.hidden){
    const dt=min(.08,now-last);advance(dt);paint(dt);
  }
  last=now;requestAnimationFrame(run);
}
$('large').onclick=()=>setMap(false);
$('map').onclick=()=>setMap(true);
$('heart').onclick=heart;
const floor=document.querySelector('main');
floor.addEventListener('pointerdown',e=>{
  contact=null;
  if(!e.isPrimary || e.button!==0 || !mouth || (phase==='rise' && age<.8))return;
  if(containsBody(projectBody(mouth,rect.left,rect.top,scale),e.clientX,e.clientY)){
    contact={id:e.pointerId,x:e.clientX,y:e.clientY};
  }
});
floor.addEventListener('pointercancel',()=>{contact=null;});
floor.addEventListener('pointerup',e=>{
  const hit=contact;contact=null;
  if(!hit || hit.id!==e.pointerId || Math.hypot(e.clientX-hit.x,e.clientY-hit.y)>6 ||
     ['under','escape','hide'].includes(phase))return;
  $('heart').setAttribute('data-heart-cue','');
});
$('meal').onsubmit=e=>{e.preventDefault();feed();};
word.onfocus=()=>word.select();
word.oninput=e=>{if(!e.isComposing && letters(word.value).length===4)word.value=letters(word.value).join('');};
pause.onclick=()=>setPause(!paused);
$('restart').onclick=()=>{word.blur();start();setPause(false);};
window.onresize=()=>{size();paint();};
document.addEventListener('visibilitychange',()=>{last=time();});
const base={escape:'깜짝 놀라 도망가는 중',rise:'땅을 뚫고 나오는 중',jump:'글자를 향해 폴짝',
  eat:'글자를 먹는 중',rest:'오물오물',hide:'땅속으로 돌아가는 중'};
const actions={
  silk:{...base,label:'검은 실로 뒤엉킨 먹실이 글자 사이를 뛰며 글자를 먹습니다'},
  fold:{...base,label:'접힌 옷자락을 펼쳐 글자를 감싸는 자락',jump:'살금살금',rise:'주름을 펴는 중',eat:'한 글자씩 쏙',escape:'잔뜩 웅크린 자락'},
  bloom:{...base,label:'꽃잎을 벌려 글자를 덥석 무는 와작',jump:'깡충깡충',rise:'꽃봉오리가 열리는 중',eat:'한입에 와작',escape:'팽그르르',rest:'꼭꼭 씹는 중'},
  lens:{label:'주변 점과 글자의 획을 굴절시키는 아른',rise:'점 사이로 스미는 중',jump:'일렁이는 중',eat:'한 획씩 접히는 중',rest:'잔물결',escape:'흩어지는 중',hide:'여백 속으로'},
  som:{...base,label:'귀를 펄럭이는 보송이 눈을 하나 더 뜨고 글자를 먹습니다',escape:'눈을 가리고 숨는 중'},
  eclipse:{label:'궤도를 펼친 그믐이 글자를 별빛으로 바꿉니다',escape:'어둠 속으로',rise:'어둠이 열리는 중',jump:'글자 곁으로',eat:'별빛을 모으는 중',rest:'고요한 그믐',hide:'어둠 속으로'}
};
function select(){
  const choice=choices.find(a=>a.hash===location.hash)??choices[0];
  for(const a of choices)a.setAttribute('aria-current',a===choice?'true':'false');
  kind=choice.hash.slice(1);name=choice.textContent.trim();
  document.title=name+' · 스캐빈저 관찰실';
  const flat=kind==='eclipse'||kind==='bloom';
  $('model').hidden=flat;$('illustration').hidden=!flat;
  $(flat?'illustration':'model').setAttribute('aria-label',actions[kind].label);
  frame.dataset.kind=kind;
  document.body.classList.toggle('lens',kind==='lens');
  start();
  if(paused)setPhase('watch');
  setPause(paused);
}
window.addEventListener('hashchange',select);
select();requestAnimationFrame(run);
