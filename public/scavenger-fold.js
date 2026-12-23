// A continuous mantle folds around the paper. +Z points to the next letter.
import * as T from 'three';
const {PI,sin,cos,exp,min,max,pow}=Math;
const tau=2*PI;
const sat=t=>max(0,min(1,t));
const ease=(t,a,b)=>{const u=sat((t-a)/(b-a));return u*u*(3-2*u);};
const bell=(t,a,b)=>sin(PI*sat((t-a)/(b-a)))**2;

const vertex=`
varying vec3 n,q;
varying vec2 st;
varying float y;
void main(){
  q=position;n=normalMatrix*normal;st=uv;
  vec4 world=modelMatrix*vec4(position,1.);
  y=world.y;
  gl_Position=projectionMatrix*viewMatrix*world;
}`;
function glaze(paint){
  return new T.ShaderMaterial({vertexShader:vertex,side:T.DoubleSide,fragmentShader:`
    varying vec3 n,q;
    varying vec2 st;
    varying float y;
    float hash(vec2 p){
      vec3 h=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
      h+=dot(h,h.yzx+33.33);
      return fract((h.x+h.y)*h.z);
    }
    void main(){
      if(y<0.)discard;
      vec3 N=normalize(n);
      if(!gl_FrontFacing)N=-N;
      float f=pow(1.-abs(N.z),2.);
      float l=clamp(.52+.48*dot(N,normalize(vec3(-.4,.72,.56))),0.,1.);
      float spec=pow(max(0.,dot(N,normalize(vec3(-.32,.59,.95)))),46.);
      float speckle=hash(floor(st*vec2(720.,372.)))-.5;
      vec3 c=mix(vec3(.60,.31,.23),vec3(1.,.868,.682),smoothstep(.0,.62,l));
      c=mix(c,vec3(1.,.993,.91),smoothstep(.53,1.,l));
      c+=spec*.2+f*vec3(.10,.16,.16)+.036*speckle;
      ${paint}
      gl_FragColor=vec4(c*(.57+.43*smoothstep(0.,29.,y)),1.);
    }`});
}
const skin=`
  float a=st.x*6.2831853, v=st.y;
  c-=vec3(.068,.086,.066)*smoothstep(.57,.91,abs(sin(a)))*(1.-smoothstep(.52,.65,v));
  c+=.08*spec+vec3(-.054,.029,.036)*smoothstep(.8,1.,l);
  c*=1.-.14*exp(-(v-.61)*(v-.61)*144.);
  float crease=cos(10.*a+v*5.2);
  float edge=smoothstep(.61,.94,v);
  float face=smoothstep(.72,.92,cos(a));
  float blush=length((vec2(abs(q.x),q.y)-vec2(58.,85.))*vec2(.032,.06));
  c=mix(c,vec3(1.,.39,.27),exp(-blush*blush)*.68*face);
  float band=v+.012*sin(20.*a)+.009*cos(10.*a);
  float ribs=.5+.5*sin(a*110.+v*13.+crease);
  c=mix(c,vec3(.94,.52,.35)*(.57+.46*l),edge*.76);
  c+=edge*(.058*crease+.057*ribs);
  c+=vec3(.06,.13,.09)*f*sin(14.*v+cos(a*4.));
  c=mix(c,vec3(.46,.18,.125),smoothstep(.93,.99,band)*.73);
  float seam=1.-smoothstep(.003,.008,abs(band-.902));
  c=mix(c,vec3(1.,.93,.67),seam*.86);
  // Small constellations in the glaze follow the folds.
  vec2 cell=vec2(st.x*76.,st.y*19.);
  vec2 id=floor(cell);
  float mote=length((fract(cell)-.5)*vec2(.83,1.));
  float fleck=hash(id);
  if(fleck>.61 && (face<.2 || v>.73)){
    c=mix(c,vec3(.70,.36,.18),.57*(1.-smoothstep(.06,.14,mote)));
    c+=vec3(.25,.32,.28)*(1.-smoothstep(.13,.21,mote))*step(.85,fleck);
  }
  if(!gl_FrontFacing)c*=vec3(.70,.44,.46);
`;
const flap=`
  float u=st.y,side=abs(st.x*2.-1.);
  float veins=.5+.5*cos(st.x*81.+u*4.);
  float lip=smoothstep(.79,.98,side);
  c=mix(c,vec3(.81,.35,.22)*(.58+.5*l),(.52+.46*u)*(.69+.16*veins));
  c+=vec3(.09,.1,.086)*(veins*u+lip);
  c*=1.-.24*smoothstep(.965,1.,side);
  if(!gl_FrontFacing)c=mix(c,vec3(.8,.27,.20),.38);
`;
const bead=`
  float r=length(q.xy);
  c=mix(vec3(.045,.022,.036),vec3(.40,.17,.077),smoothstep(.48,.88,r));
  c+=vec3(.13,.27,.22)*smoothstep(.15,.95,-q.y);
  c=mix(c,vec3(.985,.75,.39),smoothstep(.87,.94,r));
  c+=.92*(1.-smoothstep(.16,.20,length(q.xy-vec2(-.25,.38))));
  c+=.55*(1.-smoothstep(.064,.1,length(q.xy-vec2(.39,-.1))));
  c+=spec*.6;
`;

// Rows run from the crown to the lip. Both leaf-like fins and the mantle
// use the same deformable grid, with a welded lighting seam around the body.
function sheet(parent,w,h,material,loop=false){
  const geo=new T.PlaneGeometry(1,1,w,h);
  const p=geo.attributes.position,uv=geo.attributes.uv,n=geo.attributes.normal;
  for(let j=0;j<=h;j++)for(let i=0;i<=w;i++)uv.setXY(j*(w+1)+i,i/w,j/h);
  const mesh=new T.Mesh(geo,material);mesh.frustumCulled=false;parent.add(mesh);
  const v=new T.Vector3(),last=new T.Vector3();
  return fn=>{
    for(let j=0,k=0;j<=h;j++)for(let i=0;i<=w;i++){
      fn(i/w,j/h,v);
      p.setXYZ(k++,v.x,v.y,v.z);
    }
    p.needsUpdate=true;geo.computeVertexNormals();
    if(loop)for(let j=0;j<=h;j++){
      const k=j*(w+1);
      v.fromBufferAttribute(n,k).add(last.fromBufferAttribute(n,k+w)).normalize();
      n.setXYZ(k,v.x,v.y,v.z);n.setXYZ(k+w,v.x,v.y,v.z);
    }
  };
}
export function makeFold(renderer,camera,project,paper){
  const scene=new T.Scene(),body=new T.Group();scene.add(body);
  const shadow=paper(scene,'shadow'),tipShadow=paper(scene,'shadow'),hole=paper(scene,'hole');
  const mantle=sheet(body,160,56,glaze(skin),true);
  const profile=new T.CatmullRomCurve3([
    [.15,174,26],[46,166,27],[78,143,26],[94,113,23],[99,78,14],
    [97,48,2],[104,30,-4],[132,14,-5],[126,4,-5]
  ].map(p=>new T.Vector3(...p)));
  const rings=Array.from({length:57},(_,i)=>profile.getPoint(i/56));
  const eyeMat=glaze(bead),pearl=glaze('c+=vec3(.15,.085,.065)*l+spec*.4;');
  const ball=new T.SphereGeometry(1,36,24);
  function oval(material,x,y,z,w,h,d){
    const m=new T.Mesh(ball,material);m.position.set(x,y,z);m.scale.set(w,h,d);body.add(m);return m;
  }
  const underside=glaze('c*=vec3(.37,.14,.21);');
  oval(underside,0,12,-4,94,11,88);
  const ears=glaze(flap);
  const sides=[-1,1].map(side=>({
    side,ear:sheet(body,20,48,ears),eye:oval(eyeMat,side*50,112,100.5,14.5,16.5,8),
    studs:[0,1,2].map(j=>oval(pearl,0,0,0,4-j*.6,4-j*.6,4-j*.6))
  }));
  const point=new T.Vector3();
  return ({t,open,up,dive,flinch,alarm,mealTime:e,swallow,motion})=>{
    const {x,z,yaw,lift,squash,lean}=motion;
    const startle=sat(flinch+.65*alarm);
    const stand=.038*sin(t*2.75)+.015*sin(t*4.8);
    const stretch=ease(e,.12,.69)*(1-ease(e,.75,1.11));
    const curl=bell(e,.11,.71);
    const sink=1-up+dive;
    const size=1-.44*dive;
    const height=(1+stand-.44*startle-squash)*size;
    const spread=(1-.23*startle+.12*lean+swallow*.08)*size;
    body.scale.set(spread,height,size*(1-.22*startle));
    const turn=(.53+.083*sin(t*1.89))*(yaw+1);
    body.rotation.y=yaw+1.027-turn;
    body.position.set(x,lift-206*sink,z);
    body.visible=sink<1;
    // The travelling bulge follows the food from the hem into the flank.
    mantle((u,v,out)=>{
      const a=tau*u,ca=cos(a),sa=sin(a);
      const {x:r,y,z}=rings[Math.round(v*56)];
      const edge=ease(v,.54,.98);
      const front=pow(max(0,cos(a-turn)),13);
      const wave=sin(10*a+v*5+1.29*sin(t*2.9+sa*4)+.8*lean);
      const roll=sin(6*a-5*t+v*6);
      const gulp=swallow*exp(-((v-.35-.52*swallow)**2)*66)*max(0,1+ca);
      const rad=r+edge*(16*wave+7*roll+3*sin(20*a+t*4)+lean*13*roll)+22*gulp;
      const reach=ease(v,.53,.91)*front;
      const span=1+edge*.08*stretch;
      out.set(sa*rad*span+reach*(curl*14+sin(turn)*130*stretch),
        y+edge*(8+9*wave+6*roll+3*lean+startle*10)+reach*(43*curl-6*stretch),
        z+rad*ca+reach*130*stretch*cos(turn));
    });
    for(const {side:s,ear,eye,studs} of sides){
      const flap=bell(e,.04,.61)*(s===1 ? .49 : 1);
      const fold=flap+.67*lean+.86*startle;
      // The fins trace the dome at rest. A flap propagates to the loose end.
      ear((u,v,out)=>{
        const w=2*u-1,at=v*PI;
        const span=(.04+sin(at)**.7)*34;
        const angle=.59+v*1.32+w*span/101;
        const r=sin(angle)*(104+13*sin(at)+1.8*cos(18*u));
        const along=sin(at)*.28+.86;
        const sweep=1.06+v*1.72+.12*sin(at);
        const hinge=v*v*(fold*85+10*sin(t*3.65+s+v*4));
        out.set(s*(r*sin(sweep)+hinge*.73),
          78+cos(angle)*101+7*sin(at)+hinge*along,
          18+r*cos(sweep)+hinge*.24);
      });
      eye.rotation.y=s*.55;
      const blink=max(bell(t%5.3,3.62,3.79),bell(1-Math.sqrt(swallow),.23,.44),startle);
      eye.scale.y=1.8+14.7*(1-blink);
      eye.position.y=112+sin(t*2)*1.5;
      studs.forEach((m,j)=>{
        const a=.74+j*.106;
        m.position.set(s*97*sin(a),94-j*2+1.4*sin(2*t),19+97*cos(a));
      });
    }
    shadow.position.set(x,.1,z);shadow.scale.set(511*spread,438*spread,1);
    shadow.material.uniforms.amount.value=(1-sink)*.91;
    const tip=body.localToWorld(point.set(sin(turn)*230,6,cos(turn)*230));
    tipShadow.position.set(tip.x,.1,tip.z);
    tipShadow.scale.set(168,142,1);tipShadow.material.uniforms.amount.value=stretch*.53;
    hole.scale.set(open*332,open*223,1);hole.position.set(x,.12,z);
    renderer.render(scene,camera);
    return project(body.localToWorld(point.set(0,12+80*(1-ease(e,0,.45)),84)));
  };
}
