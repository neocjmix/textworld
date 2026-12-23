// A larvacean inside a moving refractive film. All distances use paper units.
// A single inverse displacement samples both the printed grid and the text.
import * as T from 'three';

const fragmentShader=`
varying vec2 page;
uniform float clock, reveal, flight, reach, pull, gulp, shock, echo;
uniform vec2 center, axis, food[4];
uniform sampler2D type, neighbors;
uniform int count;
uniform vec3 paper;
const vec3 indigo=vec3(.066,.112,.225), pool=vec3(.04,.43,.53), amber=vec3(.88,.52,.19);
float sat(float x){return clamp(x,0.,1.);}
float gauss(float x){return exp(-x*x);}
float line(float x,float w){return 1.-smoothstep(w*.3,w+max(.54,fwidth(x)*.55),abs(x));}
float grid(vec2 p,float pitch,float radius){
  vec2 d=mod(p+pitch*.5,pitch)-pitch*.5;
  float aa=clamp(.58*length(fwidth(p)),.36,1.45);
  return 1.-smoothstep(radius-aa,radius+aa,length(d));
}
float glyph(int i,vec2 point){
  vec2 uv=point/64.+.5;
  if(max(abs(uv.x-.5),abs(uv.y-.5))>.499)return 0.;
  return texture2D(type,vec2((float(i)+uv.x)*.25,1.-uv.y)).a;
}
void main(){
  vec2 p=page, d=p-center;
  float t=clock;
  mat2 basis=mat2(axis,vec2(-axis.y,axis.x));
  vec2 v=d*basis;
  float phase=2.48*t;
  float size=max(.001,reveal)*(1.+.046*sin(phase)+.095*gulp-.21*shock);
  float r=length(v), a=atan(v.y,v.x+.0001);
  vec2 n=v/max(.001,r);
  float range=length(food[0]-center);
  float nose=pow(max(0.,n.x),3.)*reach;
  float radius=(127.+8.*sin(a*3.+phase)+5.*cos(a*4.-1.73*t)+9.*n.x
    -19.*n.y*n.y+flight*12.*cos(2.*a)+nose*(range-131.))*size;
  float edge=r-radius;
  float inside=(1.-smoothstep(-4.,4.,edge))*reveal;
  float band=gauss(edge/17.)*reveal;
  float film=gauss(edge/34.)*reveal;
  float back=r-radius*(.73+.077*cos(a*2.-phase*.61)) - 9.*sin(a*2.+t)*size;
  float inner=gauss(back/12.)*reveal;
  float wave=gauss((r-echo*244.)/19.)*(1.-echo)*smoothstep(0.,.12,echo);
  // Back-trace the paper through a wide, continuous current. Magnification
  // peaks inside the sac, while the twist carries the ends of a line around
  // the swimmer. Keep the angular falloff smooth across the membrane.
  float extent=max(1.,size*(130.+.46*nose*(range-130.)+flight*10.));
  float u=r/extent;
  float bulge=exp(-.86*u*u)*reveal;
  float current=exp(-.47*u*u)*reveal;
  float turn=current*(1.07+.36*sin(t*1.84)+.37*flight+.43*reach-.93*shock);
  float radial=1.-(.61+.06*sin(phase))*bulge;
  float ring=gauss((r-echo*244.)/46.)*echo*(1.-echo);
  float theta=turn-1.94*ring;
  vec2 ray=mat2(cos(theta),sin(theta),-sin(theta),cos(theta))*d;
  vec2 bent=center+ray*(radial+.57*ring);
  vec2 drift=bent-p;
  float right=dot(n,vec2(.58,-.81));
  float grazing=pow(abs(right),3.);
  float glitter=pow(sat(.5+.5*sin(a*7.-phase+1.6*sin(a*3.+t))),4.);
  vec3 color=paper;
  float alpha=0.;
  float fade=smoothstep(0.,60.,min(min(p.x,800.-p.x),min(p.y,600.-p.y)));
  // The sparse grid gets a second, displaced image only at grazing angles.
  float dotInk=grid(bent-vec2(12.,6.),24.,1.4+.21*inside);
  float printLayer=dotInk*(.24+inside*.15+film*.18+.20*current);
  float hull=sat(film*.94+inside+wave);
  color=mix(color,vec3(.51,.80,.84),inside*(.10+.16*(1.-grazing)));
  color=mix(color,vec3(.06,.25,.43),film*(.045+.22*grazing)+inner*.16);
  color=mix(color,vec3(.96,.76,.50),band*sat(-right)*.59);
  color=mix(color,vec3(1.),wave*.83+inner*.34);
  color=mix(color,mix(vec3(.42,.41,.38),indigo,hull),sat(printLayer/max(.001,hull)));
  alpha=max(hull,printLayer*fade);
  color=mix(color,pool,wave*(.19+.48*line(r-echo*244.,1.4)));
  float image=grid(bent+vec2(5.,-3.)*sin(phase+a),24.,1.83);
  color=mix(color,pool,image*film*.52);
  // Broken seams on the outside and a second pair of undulating folds.
  float arc=smoothstep(-.18,.82,cos(a*2.-phase*.65)+.37*cos(a*5.+t));
  float seam=(line(edge,1.23)*(.15+.85*arc)+line(edge+5.,.7)*glitter)*reveal;
  color=mix(color,mix(pool,indigo,grazing),sat(seam));
  color=mix(color,vec3(1.),line(edge+2.6,1.41)*arc*reveal);
  color=mix(color,amber,line(edge-3.,.85)*glitter*reveal);
  float crease=line(back,1.2)*sat(.33+.71*sin(3.*a+phase*.6))*reveal;
  color=mix(color,pool,crease*.83);
  color=mix(color,vec3(1.),line(back-2.,1.)*crease);
  float bead=gauss(edge/3.6)*pow(sat(cos(35.*a+.7*phase)),7.)*glitter*reveal;
  color=mix(color,vec3(1.,.97,.75),bead);
  // Refract the strokes before painting the swimmer. The background paper
  // and text share a path, but only the selected glyph follows the intake.
  vec2 uv=(bent-vec2(128.,160.))/vec2(512.,256.);
  vec4 words=texture2D(neighbors,vec2(uv.x,1.-uv.y));
  color=mix(color,words.rgb,words.a);
  alpha=max(alpha,words.a);
  // Skip the detailed swimmer outside the membrane.
  if(edge<8. && reveal>0.){
    vec2 q=v/max(.01,.56*size);
    q.y-=19.*sin(phase*.73)+.08*q.x*sin(phase);
    q.x-=23.*sin(t*1.5)+25.*pull*(1.-smoothstep(.82,1.,pull));
    // Two pleated fins open on different beats. Their attachment barely moves
    // while a delayed wave travels all the way out to each tip.
    float wing=abs(q.y), side=sign(q.y);
    float span=35.+15.*sin(phase*1.56+side*.6+wing*.041)-shock*13.;
    float spanU=sat(wing/span);
    float bend=-35.*spanU*spanU+15.*spanU*cos(phase*1.6-wing*.08);
    float width=4.+23.*sin(3.14159*pow(spanU,.68));
    float finEdge=max(wing-span,abs(q.x-bend)-width);
    float fin=(1.-smoothstep(-1.,1.,finEdge))*inside;
    float rays=pow(.5+.5*cos((q.x-bend)/width*14.+spanU*4.),6.);
    color=mix(color,mix(pool,indigo,spanU*.58+rays*.31),fin*(.33+.29*rays+.33*spanU));
    color=mix(color,vec3(.95,.99,.89),line(finEdge+2.,.66)*fin*.78);
    color=mix(color,indigo,line(finEdge,.84)*inside*.76);
    float f=sat((9.-q.x)/97.);
    float spine=q.y-32.*f*sin(7.*f-5.*t)-12.*f*f;
    float tail=smoothstep(-96.,-70.,q.x)*(1.-smoothstep(2.,10.,q.x));
    float organ=length(vec2((q.x-9.)*.71,q.y+1.))-(15.+gulp*7.);
    float body=max((1.-smoothstep(-.9,1.,organ)),tail*line(spine,1.+10.*(1.-f)*(1.-f)));
    float fringe=0.;
    for(int j=1;j<=6;j++){
      float k=float(j);
      float rib=spine-(8.+k*3.8)*sin(f*3.14)*sin(k*1.34+f*4.3+phase);
      fringe+=line(rib,1.)*tail*.35;
    }
    color=mix(color,pool,sat(fringe)*inside);
    color=mix(color,indigo,body*inside);
    color=mix(color,vec3(.56,.9,.88),line(spine+3.,.85)*tail*inside*.84);
    float pearl=length(q-vec2(16.,-2.));
    color=mix(color,vec3(1.,.68,.26),inside*(1.-smoothstep(5.,6.5,pearl)));
    color=mix(color,vec3(1.),inside*(1.-smoothstep(1.,2.8,length(q-vec2(18.,-4.)))));
  }
  // Leave adjacent graphemes legible. Only the touched stroke catches light.
  for(int i=0;i<4;i++){
    if(i>=count)break;
    vec2 delta=p-food[i];
    if(i==0){
      vec2 drawn=mix(food[0],center, pull*pull);
      delta=p-drawn;
      vec2 local=delta*basis;
      float bend=reach*sin(3.14159*pull);
      local.x+=bend*local.y*local.y*.018;
      local.x/=max(.01,(1.+1.6*bend)*(1.-pow(pull,6.)));
      local.y/=max(.01,1.-pull*pull);
      delta=basis*local+drift*(.23-.21*reach);
    }else delta+=drift*.23;
    float stroke=glyph(i,delta);
    float touch=i==0?gauss(edge/12.)*reach:0.;
    if(i==0&&pull>=.999)stroke=0.;
    vec3 pigment=mix(vec3(.28,.26,.24),vec3(1.,.49,.03),sat(touch*1.6));
    if(i==0) pigment=mix(pigment,vec3(1.,.96,.78),sat(gauss(edge/3.)*reach+pull*pull));
    color=mix(color,pigment,stroke);
    alpha=max(alpha,stroke);
  }
  gl_FragColor=vec4(color*alpha,alpha);
}`;

const ease=(t,a,b)=>{
  const x=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return x*x*(3-2*x);
};

export function makeLens(renderer,project){
  const scene=new T.Scene(),camera=new T.Camera();
  const atlas=document.createElement('canvas');
  atlas.width=512;atlas.height=128;
  const pen=atlas.getContext('2d'),texture=new T.CanvasTexture(atlas);
  texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
  const margin=document.createElement('canvas');
  margin.width=1024; margin.height=512;
  const lines=margin.getContext('2d');
  // The two lines occupy only the middle of the page. Keep the rest out of VRAM.
  lines.scale(2,2);lines.translate(-128,-160);
  lines.font='36px "Apple SD Gothic Neo",sans-serif';
  lines.fillStyle='#306b80';lines.fillText('저기 봐, 뭔가 지나가',146,225);
  lines.fillStyle='#956142';lines.fillText('어디? 안 보이는데',323,391);
  const neighbors=new T.CanvasTexture(margin);
  neighbors.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const positions=Array.from({length:4},()=>new T.Vector2());
  const u={};
  for(const key of ['clock','reveal','flight','reach','pull','gulp','shock','echo','count'])u[key]={value:0};
  u.neighbors={value:neighbors};
  u.center={value:new T.Vector2()};u.axis={value:new T.Vector2()};
  u.paper={value:new T.Vector3()};u.food={value:positions};u.type={value:texture};
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u,depthWrite:false,depthTest:false,
    vertexShader:`varying vec2 page;
    void main(){page=vec2(uv.x,1.-uv.y)*vec2(800.,600.);gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader
  }));
  mesh.frustumCulled=false;scene.add(mesh);
  const point=new T.Vector3();
  let last;
  return ({t,up,dive,mealTime:e,swallow,motion,flinch,impacts,field})=>{
    const {food,remaining,first,map}=field;
    const key=JSON.stringify([map,first,remaining]);
    if(key!==last){
      pen.clearRect(0,0,512,128);pen.textAlign='center';pen.textBaseline='middle';
      pen.font='600 '+(map?80:84)+'px "AppleMyungjo","Nanum Myeongjo",serif';
      for(let i=0;i<4;i++){
        const g=food[(first+i)%4];
        positions[i].set(g.x,g.y);
        if(i<remaining.length)pen.fillText(remaining[i],64+i*128,64,100);
      }
      texture.needsUpdate=true;last=key;
    }
    const {x,z,yaw,lift,lean}=motion;
    const anchor=project(point.set(x,57+lift,z));
    const pull=ease(e,.54,1.04);
    const reach=ease(e,.03,.52)*(1-ease(e,.68,1.08));
    const cx=anchor.x+7*Math.sin(1.88*t),cy=anchor.y-35+8*Math.sin(2.2*t);
    const angle=-.34-yaw*.95+.17*Math.sin(1.74*t);
    const dir=Math.atan2(positions[0].y-cy,positions[0].x-cx);
    const turn=angle+reach*Math.atan2(Math.sin(dir-angle),Math.cos(dir-angle));
    u.axis.value.set(Math.cos(turn),Math.sin(turn));
    u.center.value.set(cx,cy);
    u.clock.value=t;u.reveal.value=up*(1-dive);u.flight.value=lean;
    u.shock.value=flinch;u.echo.value=Math.min(1,t-(impacts.at(-1)??-10));
    u.gulp.value=swallow*ease(1-Math.sqrt(swallow),0,.14);u.reach.value=reach;u.pull.value=pull;
    u.count.value=remaining.length;
    if(map)u.paper.value.setScalar(1);else u.paper.value.set(251/255,250/255,247/255);
    renderer.render(scene,camera);
    return {x:cx,y:cy};
  };
}
