// A moving patch of refraction. All distances use paper units.
// A single inverse displacement samples both the printed grid and the text.
import * as T from 'three';
import { intakePose } from './lens-intake.js';

const fragmentShader=`
varying vec2 page;
uniform float reveal, reach, pull, gulp, shock, echo, dispersion;
uniform vec4 pressure, strand;
uniform vec2 wake, ripple;
uniform vec4 motes[4]; // local position, radius and optical depth
uniform sampler2D veins;
uniform sampler2D chair, tie;
uniform vec4 seat, silkTile; // position, projected diameter and depth
uniform vec2 center, axis, food[4];
uniform vec4 flight[3], stretch[3];
uniform float fold;
uniform sampler2D type, neighbors;
uniform int count;
uniform bool live;
float sat(float x){return clamp(x,0.,1.);}
float gauss(float x){return exp(-x*x);}
float line(float x,float w){return 1.-smoothstep(w*.3,w+max(.54,fwidth(x)*.55),abs(x));}
float grid(vec2 p,float pitch,float radius){
  vec2 d=mod(p+pitch*.5,pitch)-pitch*.5;
  float aa=clamp(.58*length(fwidth(p)),.36,1.45);
  return 1.-smoothstep(radius-aa,radius+aa,length(d));
}
// A white paper background shows a different ink coverage in each channel.
// Recombine into a single transparent layer so bare paper stays transparent.
vec4 disperse(vec3 coverage,vec3 ink){
  float a=max(coverage.r,max(coverage.g,coverage.b));
  return vec4(1.-(1.-ink)*coverage/max(a,.0001),a);
}
void miniature(sampler2D tile,vec4 pose,vec2 d,vec2 drift,float size,float light,
               inout vec3 color,inout float alpha){
  if(pose.z<=0.)return;
  vec2 st=((d+pose.w*drift)/size-pose.xy)/pose.z;
  // Keep mip gradients continuous across the edge of the transparent tile.
  vec4 texel=texture2D(tile,st*vec2(1.,-1.)+.5);
  float mask=1.-smoothstep(.45,.5,max(abs(st.x),abs(st.y)));
  float opacity=texel.a*light*mask*(1.03-.86*pose.w);
  float next=alpha+(1.-alpha)*opacity;
  color=mix(color,texel.rgb/max(.001,texel.a),opacity/max(.0001,next));
  alpha=next;
}
float glyph(int i,vec2 point){
  vec2 uv=point/64.+.5;
  if(max(abs(uv.x-.5),abs(uv.y-.5))>.499)return 0.;
  return texture2D(type,vec2((float(i)+uv.x)*.25,1.-uv.y)).a;
}
vec4 printAt(int i,vec2 point){
  vec2 uv=point/64.+.5;
  if(max(abs(uv.x-.5),abs(uv.y-.5))>.495)return vec4(0.);
  return texture2D(type,vec2((float(i)+uv.x)*.25,1.-uv.y));
}
void main(){
  vec2 p=page, d=p-center;
  float r=length(d);
  vec2 n=d/max(.001,r);
  // The field stays aligned to the paper throughout a change of direction.
  // Pressure leads the filament, then subsides in the wake of its passage.
  float size=max(.001,reveal)*(1.+.085*gulp-.22*shock);
  float range=length(food[0]-center);
  float intake=pow(max(0.,dot(n,axis)),4.)*reach;
  float extent=143.+dot(n,pressure.xy)+pressure.z*(n.x*n.x-n.y*n.y);
  extent+=ripple.x*n.y*(3.-4.*n.y*n.y)+ripple.y*2.*n.x*n.y;
  extent=mix(extent,range,intake);
  float edge=r-size*extent;
  float u=r/max(1.,size*extent);
  float wide=exp(-.62*u*u)*reveal;
  vec2 lag=d-wake;
  float trailing=exp(-dot(lag,lag)/max(1.,24400.*size*size))*reveal;
  float rim=gauss((u-1.02)/.21)*reveal;
  float wave=gauss((r-echo*246.)/45.)*echo*(1.-echo);
  vec2 drift=-d*((.51+pressure.w)*wide+.115*rim-.69*wave)-lag*.22*trailing;
  // Only the patch of paper between the core and the meal is drawn inward.
  vec2 throat=d-axis*(range*(.81-.49*pull));
  float sip=exp(-dot(throat,throat)/5400.)*reach;
  drift+=axis*(sip*45.);
  if(live){
    // A narrow, travelling contraction draws neighbouring lines inward.
    // The wave only rebounds once the server confirms the swallow.
    vec2 side=vec2(-axis.y,axis.x);
    float crosswise=dot(d,side);
    float flow=gauss(crosswise/76.)*gauss((dot(d,axis)-64.)/120.);
    drift+=fold*flow*(axis*18.+side*crosswise*.38);
    drift+=n*gulp*gauss((r-(1.-gulp)*176.)/44.)*39.;
  }
  drift*=1.045;
  vec2 bent=p+drift;
  vec2 split=drift*(.0112+.007*rim)*dispersion;

  // Most of the outline is empty. Only the dots become denser at the fold.
  float fade=smoothstep(0.,60.,min(min(p.x,800.-p.x),min(p.y,600.-p.y)));
  vec2 paper=bent-vec2(12.,6.);
  vec3 dotInk=vec3(grid(paper-.58*split,24.,1.44),grid(paper,24.,1.44),grid(paper+.58*split,24.,1.44));
  float density=sat(.26+.25*wide+.32*rim+.44*wave);
  float sheen=.043*gauss(edge/7.)*reveal*sat(n.y-n.x+pressure.z*.044);
  vec4 dots=disperse(max(vec3(sheen),dotInk*density*fade),mix(vec3(.38,.38,.36),vec3(.17,.22,.27),wide));
  vec3 color=dots.rgb;
  float alpha=live?sheen:dots.a;

  // Sample each inclusion in the same bent coordinates as the paper, at
  // its own depth. This refracts the edges and threads as well as the centre.
  if(u<1.12 && reveal>0.){
    float light=reveal*(1.-smoothstep(.83,1.12,u));
    vec2 suspended=(d+.44*drift)/size;
    float dust=texture2D(veins,suspended/256.+.5).a*light;
    float veil=alpha+(1.-alpha)*dust;
    color=mix(color,vec3(.10,.32,.58),dust/max(veil,.0001));
    alpha=veil;
    miniature(chair,seat,d,drift,size,light,color,alpha);
    miniature(tie,silkTile,d,drift,size,light,color,alpha);
    // Blend the ray offset along each arm. At the joint all three masks
    // must sample exactly the same ray, even during the gulp.
    vec2 joint=(d+motes[3].w*drift)/size-motes[3].xy;
    float fromJoint=length(joint);
    for(int i=0;i<4;i++){
      vec4 m=motes[i];
      vec2 tip=(d+m.w*drift)/size-m.xy;
      float along=fromJoint/max(.001,fromJoint+length(tip));
      vec2 q=mix(joint+motes[3].xy-m.xy,tip,smoothstep(0.,1.,along));
      float range=length(q);
      if(range>=128.)continue;
      float root=0.;
      if(i<3)root=texture2D(veins,q/256.+.5)[i]*(1.-smoothstep(117.,128.,range));
      float focus=1.-smoothstep(.36,.54,m.w);
      vec2 drop=q/m.z;
      float radius=range/m.z;
      float body=1.-smoothstep(.74,1.2,radius);
      float rim=gauss((radius-.78)/mix(.38,.23,focus));
      float spec=gauss(length(drop+vec2(.32,.34))/.31);
      float glint=gauss((radius-.68)/.21)*sat(drop.y+drop.x);
      vec3 dye=i==1||i==3?vec3(.04,.48,.65):vec3(.12,.28,.67);
      vec3 tint=mix(dye,vec3(.38,.92,1.),.35*body+.24*glint);
      tint=mix(tint,vec3(.91,1.,1.),sat(spec*1.7+glint));
      float bead=.25*body+.53*rim+.48*spec+.105*gauss(radius/1.9);
      float opacity=light*sat(bead*mix(.6,1.,focus)+.73*root);
      float next=alpha+(1.-alpha)*opacity;
      color=mix(color,tint,opacity/max(next,.0001));
      alpha=next;
    }
  }

  // Background strokes and dots move together, even at the crest.
  vec2 uv=(bent-vec2(128.,416.))/vec2(512.,-256.);
  vec2 deltaUV=split/vec2(512.,-256.);
  if(live){
    uv=bent/vec2(800.,-600.)+vec2(0.,1.);
    deltaUV=split/vec2(800.,-600.);
  }
  vec4 red=texture2D(neighbors,uv-deltaUV);
  vec4 green=texture2D(neighbors,uv);
  vec4 blue=texture2D(neighbors,uv+deltaUV);
  vec4 words=disperse(vec3(red.a,green.a,blue.a),vec3(red.r,green.g,blue.b));
  // Keep a trace of the original ink where the three images separate.
  if(dispersion>1.)words.rgb=mix(words.rgb,green.rgb,.35*green.a);
  if(live){
    // The real map already contains paper, dots, type and illustrations.
    // Replace that patch rather than laying a second line over the first.
    vec3 paperColor=mix(vec3(red.r,green.g,blue.b),green.rgb,.25);
    color=mix(paperColor,color,alpha);
    alpha=fade*smoothstep(0.,.25,reveal);
  }else{
    color=mix(color,words.rgb,words.a);
    alpha=max(alpha,words.a);
  }

  // One tapered strand. Bends travel along the fibre; its ends never pivot
  // to face the next piece of food.
  if(r<135. && reveal>0.){
    vec2 q=d/max(.01,size);
    float f=sat((q.x+46.-strand.w*.67+pressure.y*.37)/(91.+pressure.z*.57));
    float pulse=sin(3.14159265*f);
    float y=mix(mix(strand.x,strand.y,f),mix(strand.y,strand.z,f),f);
    y+=sin(8.4*f+strand.z*.11)*(9.+strand.w*.32)
      +4.8*sin(15.*f+strand.x*.19)*pulse+pressure.x*.43;
    float taper=sat(pulse+.14*sin(11.*f)*pulse);
    float silk=line(q.y-y,.53+.78*taper)*smoothstep(0.,.38,taper);
    color=mix(color,vec3(.13,.20,.25),silk);
    alpha=max(alpha,silk*.78*reveal);
    float fleck=gauss(length(vec2((f-.68)*51.,q.y-y))/1.8)*reveal;
    color=mix(color,vec3(.19,.72,.94),fleck);
    alpha=max(alpha,fleck);
  }
  if(live && count>0){
    // The fold belongs to the refraction itself, with no permanent outline.
    vec2 along=axis,across=vec2(-axis.y,axis.x);
    float a=dot(d,along),b=dot(d,across);
    float pinch=gauss(b/35.)*fold;
    float seam=a-.007*b*b+2.8*sin(.07*b+pressure.w*9.);
    color=mix(color,vec3(.31,.81,.99),pinch*.62*gauss((seam+5.)/8.));
    color=mix(color,vec3(.035,.10,.19),pinch*gauss(seam/(2.+6.*pinch)));
    for(int i=0;i<3;i++){
      if(i>=count)break;
      vec4 g=flight[i], k=stretch[i];
      vec2 dir=food[i]-center;
      dir/=max(.01,length(dir));
      vec2 tangent=vec2(-dir.y,dir.x);
      vec2 delta=p-g.xy+drift*(1.-g.z);
      vec2 local=vec2(dot(delta,dir),dot(delta,tangent));
      // Bend and narrow the leading end before the rest of the ink.
      local.y+=g.w*.003*local.x*local.x;
      local.x-=g.w*.017*local.y*local.y;
      local/=max(k.xy,vec2(.001));
      local.y/=max(.46,1.+.018*g.w*local.x);
      vec2 pt=dir*local.x+tangent*local.y;
      if(max(abs(pt.x),abs(pt.y))>38.)continue;
      vec2 chroma=mix(split,dir*2.+tangent*2.6,g.z)*(.65+.35*g.w);
      vec4 mainInk=printAt(i,pt);
      float rInk=printAt(i,pt-chroma).a;
      float bInk=printAt(i,pt+chroma).a;
      float width=max(mainInk.a,max(rInk,bInk));
      vec3 tone=mix(mainInk.rgb,vec3(.03,.085,.16),g.z*.8);
      vec3 fringe=mix(vec3(1.,.47,.18),vec3(.04,.8,1.),step(bInk,rInk));
      color=mix(color,fringe,k.z*width*.84);
      color=mix(color,tone,k.z*mainInk.a);
      alpha=max(alpha,k.z*width);
    }
  } else if(!live) for(int i=0;i<4;i++){
    if(i>=count)break;
    vec2 delta=p-food[i];
    if(i==0){
      vec2 drawn=mix(food[0],center, pull*pull);
      delta=p-drawn;
      vec2 across=vec2(-axis.y,axis.x);
      vec2 local=vec2(dot(delta,axis),dot(delta,across));
      float bend=reach*sin(3.14159*pull);
      local.x+=bend*local.y*local.y*.018;
      local.x/=max(.01,(1.+1.6*bend)*(1.-pow(pull,6.)));
      local.y/=max(.01,1.-pull*pull);
      delta=axis*local.x+across*local.y+drift*(.23-.21*reach);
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

// Smooth, repeatable changes in tension. Pausing and resuming never creates
// a new shape. Offsets sample the same motion with different delays.
function drift(time){
  const k=Math.floor(time),f=time-k;
  const at=i=>{
    const sample=Math.sin(i*17.31+8.89)*13281.7;
    return 2*(sample-Math.floor(sample))-1;
  };
  // Catmull-Rom keeps velocity through a knot, without a regular stop-start beat.
  const a=at(k-1),b=at(k),c=at(k+1),d=at(k+2);
  return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)));
}

// A tapered, branching skeleton, in the bead's own frame. Each fork shares
// its parent's joint. Rest lengths stay fixed as the current bends the tips.
function capillaries(i){
  const V=T.Vector3;
  let seed=714+i*153;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const root={point:new V(),distance:0,width:1.21},links=[];
  function grow(parent,dir,count,radius,level){
    const bend=new V(random()-.5,random()-.5,random()-.5).normalize();
    let azimuth=random()*6.28;
    for(let j=0;j<count;j++){
      const f=(j+1)/count;
      dir.addScaledVector(bend,.18*Math.sin(f*11+azimuth))
        .add(new V(random()-.5,random()-.5,random()-.5).multiplyScalar(.4)).normalize();
      const width=radius*(1-.94*Math.pow(f,1.42));
      const node={parent,rest:dir.clone(),point:new V(),width,bend,
        distance:parent.distance+4.35,level};
      links.push(node);
      parent=node;
      if(level<2&&j>=2&&j<count-3&&(j-2)%(level?4:5)===0){
        azimuth+=2.4+.8*random();
        const fork=new V().crossVectors(dir,bend).normalize().applyAxisAngle(dir,azimuth);
        fork.addScaledVector(dir,.48+random()*.7).normalize();
        const n=Math.ceil((count-j)*(.45+.29*random()))+3;
        grow(node,fork,n,width*.73,level+1);
      }
    }
  }
  grow(root,new V(1,.12,-.25).normalize(),[22,19,17][i],1.27,0);
  grow(root,new V(-.26,.81,.6).normalize(),[11,14,9][i],.83,1);
  // A section from this bead to the shared junction. Keep it separate
  // from the free ends so neither end can drift away from its attachment.
  let parent=root;
  const stem=Array.from({length:18},(_,j)=>{
    parent={point:new V(),parent,width:1.13-.29*Math.sin(Math.PI*(j+1)/18)};
    return parent;
  });
  return {root,links,stem};
}

// Rasterise the three arms into separate channels of one small texture.
// A maximum blend joins strokes without dark seams at shared joints. The
// paper shader interpolates refraction between each bead and the joint.
function makeVeins(renderer,camera,trees){
  const target=new T.WebGLRenderTarget(768,768,{depthBuffer:false});
  const geometry=new T.InstancedBufferGeometry();
  const plane=new T.PlaneGeometry(2,2);
  geometry.setIndex(plane.index);
  geometry.setAttribute('position',plane.attributes.position);
  const strokes=trees.map(({links,stem})=>links.concat(stem));
  // Use the spare alpha channel for dust in the same refraction pass.
  // Incline several rings and stagger their phases around a common axis.
  const dust=Array.from({length:29},(_,i)=>({
    phase:i*2.4,rate:.46+.19*Math.sin(i*4.3),radius:28+(i*37)%64,
    tilt:.87+.38*Math.sin(i*2.1),height:21*Math.cos(i*1.3),
    width:.34+1.18*Math.pow(.5+.5*Math.sin(i*2.9),1.65)
  }));
  const count=strokes.reduce((n,tree)=>n+tree.length,dust.length);
  geometry.instanceCount=count;
  const attribute=(name,n)=>{
    const attr=new T.InstancedBufferAttribute(new Float32Array(count*n),n);
    geometry.setAttribute(name,attr);
    return attr;
  };
  const start=attribute('startLink',4),end=attribute('endLink',4),channel=attribute('channel',4);
  let k=0;
  strokes.forEach((tree,i)=>tree.forEach(()=>channel.setXYZW(k++,i===0?1:0,i===1?1:0,i===2?1:0,0)));
  for(;k<count;k++)channel.setW(k,1);
  const material=new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,blending:T.CustomBlending,
    blendEquation:T.MaxEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor,
    vertexShader:`
      attribute vec4 startLink,endLink;
      attribute vec4 channel;
      varying vec4 dye;
      varying vec2 local;
      varying float span;
      varying vec4 profile;
      void main(){
        vec2 d=endLink.xy-startLink.xy;
        span=length(d);
        vec2 axis=span>.0001?d/span:vec2(1.,0.);
        // Give the largest near-camera grains room to fade out completely.
        float pad=4.+5.*channel.a;
        local=vec2(.5*span+position.x*(.5*span+pad),position.y*pad);
        vec2 p=startLink.xy+axis*local.x+vec2(-axis.y,axis.x)*local.y;
        gl_Position=vec4(p/128.,0.,1.);
        profile=vec4(startLink.zw,endLink.zw);
        dye=channel;
      }`,
    fragmentShader:`
      varying vec4 dye;
      varying vec2 local;
      varying float span;
      varying vec4 profile;
      void main(){
        float x=clamp(local.x,0.,span);
        vec2 zw=mix(profile.xy,profile.zw,x/max(span,.001));
        float focus=smoothstep(-65.,60.,zw.x);
        float width=zw.y;
        float blur=.36+.72*(1.-focus);
        float r=length(local-vec2(x,0.));
        float s=r/(.69*(width*.73+blur));
        float coverage=exp(-s*s)*width/(width+.46*blur);
        float grain=r/(1.45*(width+.38));
        float opacity=exp(-grain*grain)*(.26+.62*focus);
        gl_FragColor=vec4(dye.rgb*coverage*(.46+.54*focus),dye.a*opacity);
      }`
  });
  const scene=new T.Scene(),mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;scene.add(mesh);
  return {texture:target.texture,paint(t){
    let j=0;
    for(const tree of strokes)for(const node of tree){
      const a=node.parent,b=node;
      start.setXYZW(j,a.point.x,a.point.y,a.point.z,a.width);
      end.setXYZW(j,b.point.x,b.point.y,b.point.z,b.width);
      j++;
    }
    for(const grain of dust){
      const angle=grain.phase+t*grain.rate;
      const x=grain.radius*Math.cos(angle),y=grain.radius*Math.sin(angle);
      const c=Math.cos(grain.tilt),s=Math.sin(grain.tilt);
      const vertical=y*c-grain.height*s,z=y*s+grain.height*c;
      const scale=320/(320-z);
      // A zero-length link draws a single soft speck.
      for(const a of [start,end])a.setXYZW(j,x*scale,vertical*scale,z,grain.width*scale);
      j++;
    }
    start.needsUpdate=end.needsUpdate=true;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(previous);
  }};
}

// The fourth, small bead is the common joint. Forces on any arm feed
// back into this joint and pull on the other two through damped springs.
function inclusions(u,trees){
  const V=T.Vector3;
  const home=[new V(-41,7,9),new V(32,26,-12),new V(12,-43,5)];
  const radii=[4.9,4.3,3.4,2.7];
  const motes=radii.map(()=>new T.Vector4());
  const positions=radii.map(()=>new V()),velocity=radii.map(()=>new V());
  const hub=positions[3],targets=radii.map(()=>new V());
  const spin=[.72,-1.14,1.58];
  const previous=new T.Vector2(),delta=new V(),roll=new T.Quaternion(),turn=new T.Quaternion();
  const rollAxis=new V(1,0,0),normal=new V(),side=new V();
  const body=new T.Quaternion(),rotation=new T.Euler();
  const axes=[new V(.21,.92,.34),new V(-.76,.29,.58),new V(.41,-.64,-.65)];
  axes.forEach(a=>a.normalize());
  u.motes={value:motes};
  return (t,dt,reset)=>{
    if(!dt&&!reset)return;
    const center=u.center.value,axis=u.axis.value;
    const steps=Math.max(1,Math.ceil(dt*90)),h=dt/steps;
    const dx=(center.x-previous.x)/steps,dy=(center.y-previous.y)/steps;
    previous.copy(center);
    const impulse=1+.27*u.shock.value-.17*u.gulp.value;
    const draw=16*u.reach.value*(1-1.8*u.pull.value);
    targets[3].set(axis.x*draw+13*drift(t*.53),axis.y*draw+15*drift(t*.45+3.4),9*drift(t*.41));
    body.setFromEuler(rotation.set(.64*Math.sin(.83*t)+.24*drift(t*.52),
      .79*Math.sin(t*.61+.4),.33*t+.34*drift(.45*t),'ZXY'));
    for(let i=0;i<3;i++){
      const phase=t*.69+i*7.83;
      targets[i].copy(home[i]).multiplyScalar(impulse)
        .add(delta.set(9*drift(phase),11*drift(phase+3.4),13*drift(phase-1)))
        .applyQuaternion(body);
    }
    if(reset){
      hub.copy(targets[3]);
      for(let i=0;i<3;i++)positions[i].addVectors(hub,targets[i]);
      for(const v of velocity)v.set(0,0,0);
    }
    for(let j=0;!reset&&j<steps;j++){
      velocity[3].addScaledVector(delta.subVectors(targets[3],hub),43*h);
      for(let i=0;i<3;i++){
        delta.copy(hub).add(targets[i]).sub(positions[i]).multiplyScalar((31-i*4)*h);
        velocity[i].add(delta);
        velocity[3].addScaledVector(delta,-.31);
      }
      for(let i=0;i<4;i++){
        const inertia=.16+.04*i;
        const v=velocity[i].multiplyScalar(Math.exp(-(6.1+i*.5)*h));
        const p=positions[i].addScaledVector(v,h);
        p.x-=dx*inertia;p.y-=dy*inertia;
      }
    }
    for(let i=0;i<4;i++){
      const p=positions[i],scale=320/(320-p.z);
      motes[i].set(p.x*scale,p.y*scale,radii[i]*scale,.44-.002*p.z);
    }
    for(let i=0;i<3;i++){
      const {root,links,stem}=trees[i],p=positions[i],v=velocity[i],m=motes[i];
      const phase=t*.69+i*7.83;
      const angle=2.2+i*2.3+t*spin[i]+.34*drift(phase-.54);
      const twist=t*(.58-.78*i)+.6*drift(phase*.72);
      const trailing=Math.min(.005,.46/Math.max(1,v.length()));
      root.point.copy(p);
      for(const node of links){
        const f=node.distance/96;
        turn.setFromAxisAngle(axes[i],angle-f*.74*spin[i]);
        roll.setFromAxisAngle(rollAxis,twist-f*.6);
        const wave=Math.sin(phase*3.7-10*f)+.44*Math.sin(phase*5.8-17*f);
        delta.copy(node.rest).addScaledVector(node.bend,wave*f*(.31+node.level*.14))
          .applyQuaternion(roll).applyQuaternion(turn)
          .addScaledVector(v,-trailing*f).setLength(4.35);
        node.point.copy(node.parent.point).add(delta);
      }
      // Slack bows out in the current. As the arm stretches the bow
      // straightens. Both endpoints are pinned before perspective projection.
      side.subVectors(hub,p);
      const slack=5+Math.max(0,58-side.length())*.31;
      // Fade the bend as the two axes align, avoiding a sudden normal flip.
      side.normalize();
      normal.crossVectors(side,axes[i]);
      normal.divideScalar(Math.max(.35,normal.length()));
      side.cross(normal);
      for(let j=0;j<stem.length;j++){
        const f=(j+1)/stem.length;
        const bow=slack*Math.sin(f*Math.PI);
        stem[j].point.lerpVectors(p,hub,f)
          .addScaledVector(normal,bow*(.65+.48*Math.sin(phase*2-7*f)))
          .addScaledVector(side,bow*.71*Math.cos(phase+5*f));
      }
      root.point.set(0,0,p.z);
      for(const chain of [links,stem])for(const {point:a} of chain){
        const perspective=320/(320-a.z);
        a.x=a.x*perspective-m.x;
        a.y=a.y*perspective-m.y;
      }
    }
  };
}

// Render the two objects offscreen so they can pass behind individual
// fibres and bend through the same moving field as the paper.
function miniature(renderer,scene,camera,texture,resolution){
  const target=new T.WebGLRenderTarget(resolution,resolution,{
    generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
  });
  texture.value=target.texture;
  return ()=>{
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(previous);
  };
}

function makeChair(renderer,u){
  const seat=new T.Vector4(0,0,0,0);
  u.seat={value:seat};u.chair={value:null};
  if((typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__) && new URLSearchParams(location.search).get('chair')==='0')return ()=>{};
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,20);
  const paint=miniature(renderer,scene,camera,u.chair,96);
  camera.position.z=6;
  const chair=new T.Group();
  scene.add(chair);
  const plastic=new T.ShaderMaterial({
    vertexShader:`
      varying vec3 N;
      void main(){
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 N;
      void main(){
        vec3 n=normalize(N);
        float light=max(0.,dot(n,normalize(vec3(-.45,.82,.53))));
        float gloss=pow(max(0.,dot(n,normalize(vec3(-.29,.41,1.)))),18.);
        vec3 red=mix(vec3(.55,.036,.047),vec3(1.,.22,.125),light);
        gl_FragColor=vec4(red+.38*gloss,1.);
      }`
  });
  function panel(width,height,depth,x,y,z){
    const mesh=new T.Mesh(new T.BoxGeometry(width,height,depth),plastic);
    mesh.position.set(x,y,z);chair.add(mesh);
    return mesh;
  }
  panel(1.16,.13,1.04,0,-.045,0);
  for(const x of [-1,1]){
    for(const z of [-1,1]){
      const leg=panel(.13,1.02,.14,.515*x,-.56,.455*z);
      leg.rotation.set(-.11*z,0,.11*x);
    }
    panel(.135,1.12,.12,.51*x,.48,-.50).rotation.x=-.13;
    panel(.105,.38,.12,.51*x,.18,.27).rotation.x=-.12;
    panel(.14,.105,.86,.51*x,.37,-.105).rotation.x=.055;
    panel(.105,.62,.08,.185*x,.59,-.515).rotation.x=-.13;
  }
  panel(1.14,.21,.12,0,.96,-.565).rotation.x=-.13;
  panel(1.10,.12,.095,0,.30,-.48).rotation.x=-.13;
  return t=>{
    const depth=Math.sin(.68*t-.3);
    seat.set(41*Math.cos(.46*t-.18)+7*drift(.53*t),-38+15*Math.sin(.56*t+3)
      +5*drift(.9*t),32+5*depth,.4-.1*depth);
    chair.rotation.set(.28+.19*Math.sin(.91*t),-.62+.75*Math.sin(.48*t+2.5),
      .4*Math.sin(.88*t+.4)+.24*drift(.6*t),'ZXY');
    paint();
  };
}

function makeTie(renderer,u){
  const pose=new T.Vector4(0,0,0,0);
  u.silkTile={value:pose};u.tie={value:null};
  if((typeof __TEXTWORLD_LABS__ === 'undefined' || __TEXTWORLD_LABS__) && new URLSearchParams(location.search).get('tie')==='0')return ()=>{};
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-22,22,22,-22,.1,90);
  camera.position.z=44;
  const paint=miniature(renderer,scene,camera,u.tie,192);
  const fabric=new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`
      varying vec2 weave;
      varying vec3 N;
      void main(){
        weave=uv;
        N=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 weave;
      varying vec3 N;
      void main(){
        vec3 n=normalize(N);
        float light=abs(dot(n,normalize(vec3(-.46,.45,1.))));
        float stripe=smoothstep(.62,.75,cos(24.*weave.y-3.6*weave.x));
        vec3 silk=mix(vec3(.045,.066,.16),vec3(1.,.73,.35),stripe);
        gl_FragColor=vec4(silk*(.63+.37*light)+.14*pow(light,9.),1.);
      }`
  });
  const rows=32,cols=6;
  const blade=new T.PlaneGeometry(1,1,cols,rows);
  const ribbon=new T.Mesh(blade,fabric);
  ribbon.frustumCulled=false;scene.add(ribbon);
  const knotShape=new T.CylinderGeometry(4.2,2.1,4.9,4);
  // Only a sliver of the striped fabric wraps around the knot.
  const uv=knotShape.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setY(i,.12+.135*uv.getY(i));
  const knot=new T.Mesh(knotShape,fabric);
  knot.rotation.y=Math.PI/4;knot.scale.z=.56;
  knot.position.set(0,12.6,0);scene.add(knot);
  const vertices=blade.attributes.position;
  return t=>{
    const depth=Math.sin(.74*t+2.1);
    pose.set(-44+19*Math.sin(.65*t-1.1)+6*drift(.6*t),16+13*Math.sin(.83*t+.8),
      2.4*(45+6*depth),.38-.105*depth);
    scene.rotation.z=.58*Math.sin(.76*t+.25)+.31*drift(t*.54);
    // Integrate a unit tangent down the cloth so a passing bend doesn't
    // stretch the silk. The free end trails and twists behind the knot.
    let x=0,y=10.7,z=0;
    for(let j=0;j<=rows;j++){
      const f=j/rows,phase=2.1*t-5.6*f;
      const bend=(.18+.51*f)*Math.sin(phase)+.26*drift(t*.89-f);
      const pitch=.42*Math.sin(phase+.8),twist=.88*Math.sin(t*1.52-3.4*f);
      const c=Math.cos(bend),s=Math.sin(bend);
      if(j){
        x+=24/rows*s*Math.cos(pitch);
        y-=24/rows*c*Math.cos(pitch);
        z+=24/rows*Math.sin(pitch);
      }
      const width=(1.34+3.05*f)*(1-ease(f,.85,1));
      for(let k=0;k<=cols;k++){
        const lateral=(2*k/cols-1)*width;
        const across=lateral*Math.cos(twist);
        vertices.setXYZ(j*(cols+1)+k,x+c*across,y+s*across,
          z+lateral*Math.sin(twist)-.08*lateral*lateral);
      }
    }
    vertices.needsUpdate=true;blade.computeVertexNormals();
    paint();
  };
}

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
  for(const key of ['reveal','reach','pull','gulp','shock','echo','count','dispersion','fold'])u[key]={value:0};
  for(const key of ['flight','stretch'])u[key]={value:Array.from({length:3},()=>new T.Vector4())};
  u.neighbors={value:neighbors};u.live={value:false};
  u.center={value:new T.Vector2()};u.axis={value:new T.Vector2()};
  u.wake={value:new T.Vector2()};u.ripple={value:new T.Vector2()};
  u.pressure={value:new T.Vector4()};u.strand={value:new T.Vector4()};
  u.food={value:positions};u.type={value:texture};
  const trees=[0,1,2].map(capillaries);
  const veins=makeVeins(renderer,camera,trees);
  u.veins={value:veins.texture};
  const advanceMotes=inclusions(u,trees);
  const paintChair=makeChair(renderer,u);
  const paintTie=makeTie(renderer,u);
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u,depthWrite:false,depthTest:false,
    vertexShader:`varying vec2 page;
    void main(){page=vec2(uv.x,1.-uv.y)*vec2(800.,600.);gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader
  }));
  mesh.frustumCulled=false;scene.add(mesh);
  const point=new T.Vector3();
  const trail=new T.Vector2();
  let last;
  return ({t,dt=0,up,dive,mealTime:e,swallow,motion,flinch,impacts,field})=>{
    const {food,remaining,first,map,plate,close=0}=field;
    u.dispersion.value=map?5:1;
    u.live.value=!!field.paper;
    if(field.paper){
      neighbors.image=field.paper;
      neighbors.generateMipmaps=false;
      neighbors.minFilter=T.LinearFilter;
      neighbors.needsUpdate=true;
      positions[0].set(food[0].x,food[0].y);
    }
    const key=plate ? JSON.stringify([plate.step,plate.size,plate.letters.map(g=>[g.text,g.color])]) :
      field.paper?last:JSON.stringify([map,first,remaining]);
    if(key!==last){
      pen.clearRect(0,0,512,128);pen.textAlign='center';pen.textBaseline='middle';
      if(plate){
        pen.font=plate.size*2+'px '+plate.font;
        for(const [i,g] of plate.letters.entries()){
          pen.fillStyle=g.color;
          pen.fillText(g.text,64+i*128,64,118);
        }
      } else {
        pen.font='600 '+(map?80:84)+'px "AppleMyungjo","Nanum Myeongjo",serif';
        pen.fillStyle='black';
        for(let i=0;i<4;i++){
          const g=food[(first+i)%4];
          positions[i].set(g.x,g.y);
          if(i<remaining.length)pen.fillText(remaining[i],64+i*128,64,100);
        }
      }
      texture.needsUpdate=true;last=key;
    }
    const {x,z,lift}=motion;
    const anchor=project(point.set(x,57+lift,z));
    const pull=ease(e,.51,1.04);
    const reach=ease(e,.03,.52)*(1-ease(e,.68,1.08));
    const cx=anchor.x+drift(.76*t)*17+drift(1.53*t+28)*4;
    const cy=anchor.y-35+drift(.91*t+11)*22+drift(1.64*t+7)*4;
    const center=u.center.value;
    const reset=up===0||(!dt&&(center.x!==cx||center.y!==cy));
    if(up<1||reset)trail.set(cx,cy);
    center.set(cx,cy);
    u.axis.value.subVectors(positions[0],center).normalize();
    // Let the trailing distortion lag by about 180 ms. Repainting cannot advance it.
    trail.lerp(center,1-Math.exp(-dt*5.5));
    u.wake.value.subVectors(trail,center).clampLength(0,78);
    const flex=t*.94+drift(t*.52)*.24;
    u.pressure.value.set(22*drift(flex),20*drift(flex-.48)+11*drift(1.3*t+2),
      19*drift(.83*t+4),.078*drift(flex-.21));
    u.ripple.value.set(15*drift(flex+.39),14*drift(flex-.81));
    u.strand.value.set(18*drift(flex-.6)+u.wake.value.y*.33,20*drift(flex-.25),
      15*drift(flex),9*drift(1.42*t+6));
    u.reveal.value=up*(1-dive);
    u.shock.value=flinch;u.echo.value=Math.min(1,t-(impacts.at(-1)??-10));
    u.gulp.value=swallow*ease(1-Math.sqrt(swallow),0,.14);u.reach.value=reach;u.pull.value=pull;
    u.count.value=plate?.letters.length??remaining.length;
    u.fold.value=0;
    if(plate){
      const time=plate.closing?1.13:e;
      u.fold.value=ease(time,.1,.7)*(1-ease(close,.06,1));
      for(const [i,g] of plate.letters.entries()){
        positions[i].set(g.x,g.y);
        const f=intakePose(g,center,g.order,plate.letters.length,time,close,field.reduced);
        u.flight.value[i].set(f.x,f.y,f.freed,f.bend);
        u.stretch.value[i].set(f.along,f.across,f.opacity,0);
      }
    }
    advanceMotes(t,dt,reset);
    if(up>0&&(dt||reset)){
      veins.paint(t);
      paintChair(t);
      paintTie(t);
    }
    renderer.render(scene,camera);
    // Include the bent text around the almost invisible rim.
    const radius=181*up*(1-dive)*(1+.085*u.gulp.value-.22*flinch);
    return {x:cx,y:cy,body:[{x:cx,y:cy,rx:radius,ry:radius}]};
  };
}
