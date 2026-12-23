// A moving patch of refraction. All distances use paper units.
// A single inverse displacement samples both the printed grid and the text.
import * as T from 'three';

const fragmentShader=`
varying vec2 page;
uniform float reveal, reach, pull, gulp, shock, echo;
uniform vec4 pressure, strand;
uniform vec2 wake, ripple;
uniform vec4 motes[4]; // local position, radius and optical depth
uniform sampler2D veins;
uniform vec2 center, axis, food[4];
uniform sampler2D type, neighbors;
uniform int count;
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
  vec2 bent=p+drift;

  // Most of the outline is empty. Only the dots become denser at the fold.
  float fade=smoothstep(0.,60.,min(min(p.x,800.-p.x),min(p.y,600.-p.y)));
  float dotInk=grid(bent-vec2(12.,6.),24.,1.44);
  float density=sat(.26+.25*wide+.32*rim+.44*wave);
  float coverage=dotInk*density*fade;
  float sheen=.043*gauss(edge/7.)*reveal*sat(n.y-n.x+pressure.z*.044);
  vec3 color=mix(vec3(.38,.38,.36),vec3(.17,.22,.27),wide);
  float alpha=max(sheen,coverage);

  // Sample each inclusion in the same bent coordinates as the paper, at
  // its own depth. This refracts the edges and threads as well as the centre.
  if(u<1.12 && reveal>0.){
    float light=reveal*(1.-smoothstep(.83,1.12,u));
    for(int i=0;i<4;i++){
      vec4 m=motes[i];
      vec2 q=(d+m.w*drift)/size-m.xy;
      float range=length(q);
      if(range>=102.)continue;
      float root=0.;
      if(i<3)root=texture2D(veins,q/204.+.5)[i]*(1.-smoothstep(91.,102.,range));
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
  vec2 uv=(bent-vec2(128.,160.))/vec2(512.,256.);
  vec4 words=texture2D(neighbors,vec2(uv.x,1.-uv.y));
  color=mix(color,words.rgb,words.a);
  alpha=max(alpha,words.a);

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
  // Leave adjacent graphemes legible. Only the touched stroke catches light.
  for(int i=0;i<4;i++){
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
        distance:parent.distance+3.3,level};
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
  return links;
}

// Rasterise the three skeletons into separate channels of one small texture.
// A maximum blend joins strokes without dark seams at shared joints. The
// paper shader then bends each channel at the same depth as its bead.
function makeVeins(renderer,camera,trees){
  const target=new T.WebGLRenderTarget(512,512,{depthBuffer:false});
  const geometry=new T.InstancedBufferGeometry();
  const plane=new T.PlaneGeometry(2,2);
  geometry.setIndex(plane.index);
  geometry.setAttribute('position',plane.attributes.position);
  const count=trees.reduce((n,tree)=>n+tree.length,0);
  geometry.instanceCount=count;
  const attribute=(name,n)=>{
    const attr=new T.InstancedBufferAttribute(new Float32Array(count*n),n);
    geometry.setAttribute(name,attr);
    return attr;
  };
  const start=attribute('startLink',4),end=attribute('endLink',4),channel=attribute('channel',3);
  let k=0;
  trees.forEach((tree,i)=>tree.forEach(()=>channel.setXYZ(k++,i===0?1:0,i===1?1:0,i===2?1:0)));
  const material=new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,blending:T.CustomBlending,
    blendEquation:T.MaxEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor,
    vertexShader:`
      attribute vec4 startLink,endLink;
      attribute vec3 channel;
      varying vec3 dye;
      varying vec2 local;
      varying float span;
      varying vec4 profile;
      void main(){
        vec2 d=endLink.xy-startLink.xy;
        span=length(d);
        vec2 axis=span>.0001?d/span:vec2(1.,0.);
        local=vec2(.5*span+position.x*(.5*span+4.),position.y*4.);
        vec2 p=startLink.xy+axis*local.x+vec2(-axis.y,axis.x)*local.y;
        gl_Position=vec4(p/102.,0.,1.);
        profile=vec4(startLink.zw,endLink.zw);
        dye=channel;
      }`,
    fragmentShader:`
      varying vec3 dye;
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
        float s=r/(width*.73+blur);
        float coverage=exp(-s*s)*width/(width+.46*blur);
        gl_FragColor=vec4(dye*coverage*(.46+.54*focus),1.);
      }`
  });
  const scene=new T.Scene(),mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;scene.add(mesh);
  return {texture:target.texture,paint(){
    let j=0;
    for(const tree of trees)for(const node of tree){
      const a=node.parent,b=node;
      start.setXYZW(j,a.point.x,a.point.y,a.point.z,a.width);
      end.setXYZW(j,b.point.x,b.point.y,b.point.z,b.width);
      j++;
    }
    start.needsUpdate=end.needsUpdate=true;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(previous);
  }};
}

// Inclined orbits carry the beads. Tumble and roll are independent of the
// orbit, with viscous lag increasing along the length of each capillary.
function inclusions(u,trees){
  const home=[[-48,-10,4.9,.29],[36,28,4.3,.5],[13,-51,3.4,-.61],[-20,38,3,.17]];
  const V=T.Vector3;
  const motes=home.map(()=>new T.Vector4());
  const positions=home.map(()=>new V()),velocity=home.map(()=>new V());
  const axes=[new V(.21,.92,.34),new V(-.76,.29,.58),new V(.41,-.64,-.65)];
  const spin=[.72,-1.14,1.58];
  const slopes=[.81,-.67,1.02,.84];
  const previous=new T.Vector2(),delta=new V(),roll=new T.Quaternion(),turn=new T.Quaternion();
  const rollAxis=new V(1,0,0);
  axes.forEach(a=>a.normalize());
  u.motes={value:motes};
  return (t,dt,reset)=>{
    if(!dt&&!reset)return;
    const center=u.center.value,axis=u.axis.value;
    const steps=Math.max(1,Math.ceil(dt*90)),h=dt/steps;
    const dx=(center.x-previous.x)/steps,dy=(center.y-previous.y)/steps;
    previous.copy(center);
    for(let i=0;i<motes.length;i++){
      const [x,y,radius,rate]=home[i],p=positions[i],v=velocity[i];
      const inertia=.16+.045*i;
      const impulse=1+.27*u.shock.value-.17*u.gulp.value;
      const draw=16*u.reach.value*(1-1.8*u.pull.value);
      const phase=t*.69+i*7.83;
      const flow=t*rate+.31*drift(phase*.52);
      const c=Math.cos(flow),s=Math.sin(flow),tilt=slopes[i];
      const tx=(x*c-y*s*Math.cos(tilt))*impulse+axis.x*draw+13*drift(phase);
      const ty=(y*c+x*s*Math.cos(tilt))*impulse+axis.y*draw+12*drift(phase+3.4);
      const tz=Math.hypot(x,y)*s*Math.sin(tilt)+8*drift(phase-1);
      const stiffness=36-i*4,drag=Math.exp(-(7+i*.4)*h);
      if(reset){p.set(tx,ty,tz);v.set(0,0,0);}
      for(let j=0;!reset&&j<steps;j++){
        v.x=(v.x+(tx-p.x)*stiffness*h)*drag;
        v.y=(v.y+(ty-p.y)*stiffness*h)*drag;
        v.z=(v.z+(tz-p.z)*stiffness*h)*drag;
        p.x+=v.x*h-dx*inertia;p.y+=v.y*h-dy*inertia;p.z+=v.z*h;
      }
      const scale=320/(320-p.z),m=motes[i];
      m.set(p.x*scale,p.y*scale,radius*scale,.44-.002*p.z);
      if(!trees[i])continue;
      const angle=2.2+i*2.3+t*spin[i]+.34*drift(phase-.54);
      const twist=t*(.58-.78*i)+.6*drift(phase*.72);
      const trailing=Math.min(.005,.46/Math.max(1,v.length()));
      const tree=trees[i];
      const origin=tree[0].parent.point;
      origin.set(0,0,0);
      for(const node of tree){
        const f=node.distance/72;
        turn.setFromAxisAngle(axes[i],angle-f*.74*spin[i]);
        roll.setFromAxisAngle(rollAxis,twist-f*.6);
        const wave=Math.sin(phase*3.7-10*f)+.44*Math.sin(phase*5.8-17*f);
        delta.copy(node.rest).addScaledVector(node.bend,wave*f*(.31+node.level*.14))
          .applyQuaternion(roll).applyQuaternion(turn)
          .addScaledVector(v,-trailing*f).setLength(3.3);
        node.point.copy(node.parent.point).add(delta);
      }
      // Project after all joints are solved so a shortened branch seen
      // end-on retains its full length when it swings back into view.
      origin.z=p.z;
      for(const node of tree){
        const a=node.point;
        a.z+=p.z;
        const perspective=320/(320-a.z);
        a.x=(p.x+a.x)*perspective-m.x;
        a.y=(p.y+a.y)*perspective-m.y;
      }
    }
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
  for(const key of ['reveal','reach','pull','gulp','shock','echo','count'])u[key]={value:0};
  u.neighbors={value:neighbors};
  u.center={value:new T.Vector2()};u.axis={value:new T.Vector2()};
  u.wake={value:new T.Vector2()};u.ripple={value:new T.Vector2()};
  u.pressure={value:new T.Vector4()};u.strand={value:new T.Vector4()};
  u.food={value:positions};u.type={value:texture};
  const trees=[0,1,2].map(capillaries);
  const veins=makeVeins(renderer,camera,trees);
  u.veins={value:veins.texture};
  const advanceMotes=inclusions(u,trees);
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
    u.count.value=remaining.length;
    advanceMotes(t,dt,reset);
    if(up>0&&(dt||reset))veins.paint();
    renderer.render(scene,camera);
    return {x:cx,y:cy};
  };
}
