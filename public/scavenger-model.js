// A single animated textile sculpture. Units are local to the miniature,
// +Y is up, the page is y=0, the viewer looks slightly down from +Z.
import * as T from 'three';

const V = T.Vector3;
const { sin, cos, PI, pow, max, min, abs } = Math;
const tau = 2*PI;
const sat = t=>max(0,min(t,1));
const smooth = t=>sat(t)**2*(3-2*sat(t));
function randomStream(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

const vertex = `
varying vec3 N,P,L;
varying vec2 st;
void main(){
  vec4 p = modelMatrix*vec4(position,1.);
  P = p.xyz; L = position; N=normalMatrix*normal; st=uv;
  gl_Position = projectionMatrix*viewMatrix*p;
}`;
// Model the sheen of a silk warp with long grazing highlights, fine raised
// selvedges and a few cool dyed filaments between the black ones.
const common = `
uniform sampler2D letter;
uniform float flowTime;
varying vec3 N,P,L;
varying vec2 st;

float grain(vec2 p){
  vec3 a = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  a += dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float beam(vec3 a, vec3 b, float e){return pow(max(dot(a,normalize(b)),0.),e);}
void main(){
  if(P.y < 0.) discard;
  vec3 n=normalize(N);
  float ao = .34+.66*smoothstep(0.,39.,P.y);
  float fres = pow(1.-abs(n.z),3.);
  float g = grain(gl_FragCoord.xy)-.5;
  vec3 c;
`;
const finish = `
  gl_FragColor=vec4(clamp(c*ao+g*.012,0.,1.),1.);
}`;
const silk = `
  n *= gl_FrontFacing?1.:-1.;
  float id=floor(st.y);
  float u=fract(st.y);
  float seed=grain(vec2(id,1.7));
  float edge=1.-smoothstep(.0,.065,min(u,1.-u));
  float fiber=grain(vec2(floor(u*121.),id))-.5;
  float weave=grain(vec2(floor(u*98.),floor(st.x*280.)))-.5;
  float h=beam(n,vec3(-.42,.83,.48),13.)+.83*beam(n,vec3(.49,.52,.6),28.);
  float strip=beam(n,vec3(-.93,.29,.27),18.)+beam(n,vec3(.94,.33,.19),19.);
  float sheen=(h*.56+strip*.56)*(.54+seed*.52);
  float diffuse=.35+.65*max(0.,dot(n,normalize(vec3(-.4,.8,.38))));
  float broad=beam(n,vec3(-.27,.47,.87),6.);
  float crest=.5+.5*cos(10.*st.x-flowTime*(4.1+3.5*seed)+id*2.4);
  sheen=(sheen+.135*broad)*(.86+.56*crest*crest*crest);
  float side=smoothstep(-.45,.5,sin(id*2.4+st.x*9.));
  vec3 dye=mix(vec3(.31,.72,.91),vec3(.79,.44,.82),side);
  vec3 color=mix(vec3(.96,.96,1.),dye,smoothstep(.26,.78,seed));
  c=vec3(.046,.043,.061)+vec3(.115,.111,.123)*diffuse*(.3+.7*seed)
    +color*(sheen+fres*.16+edge*(.045+.21*sheen))*(1.+.24*fiber+.34*weave)
    +.018*fiber+.018*weave;
  c*=.58+.42*smoothstep(-65.,90.,L.y);
`;
const bone = `
  float v=st.x;
  float shade=.48+.52*max(0.,dot(n,normalize(vec3(-.22,.9,.47))));
  float vein=sin(st.y*179.+sin(v*37.)*.62);
  float mottled=grain(floor(st*vec2(128.,68.)));
  vec3 ivory=mix(vec3(.71,.52,.33),vec3(1.,.977,.88),shade);
  float gloss=beam(n,vec3(-.1,.62,.91),35.);
  c=ivory*shade+gloss*.15+fres*.105+.012*vein+.024*mottled;
  c*=smoothstep(.015,.23,v)*.44+.56;
  if (v>1.) {
    float rim=smoothstep(1.,1.035,v);
    float depth=smoothstep(1.027,1.19,v);
    c=mix(c,mix(vec3(.78,.60,.41)*(.70+.30*n.y),vec3(.102,.047,.02),sqrt(depth)),rim);
  }
`;
const glass = `
  float r=length(L.xy);
  float center=1.-smoothstep(.59,1.,r);
  vec2 q=L.xy;
  c=mix(vec3(.25,.10,.03),vec3(.93,.595,.20),center);
  c+=vec3(.21,.24,.145)*exp(-6.*dot(q+vec2(.0,.31),q+vec2(.0,.31)));
  c*=.61+.39*smoothstep(.0,.9,1.-q.y);
  vec2 tc=(q-vec2(0.,-.06))*vec2(.99,.72)+.5;
  c=mix(c,vec3(.116,.051,.021),texture2D(letter,clamp(tc,0.,1.)).a);
  c+=.075*g+vec3(.16,.1,.02)*smoothstep(.77,.93,r);
  c+=vec3(.98,.94,.89)*.86*exp(-55.*dot((q-vec2(.42,.46))*vec2(.55,1.4),(q-vec2(.42,.46))*vec2(.55,1.4)));
  c+=.45*beam(n,vec3(-.7,.02,.79),80.)+.24*beam(n,vec3(-.28,-.69,.68),95.);
  c+=.26*pow(max(0.,1.-abs(r-.89)*13.),2.)*max(q.y,0.);
`;
function surface(code) {
  return new T.ShaderMaterial({uniforms:{flowTime:{value:0}},vertexShader:vertex,fragmentShader:common+code+finish,side:T.DoubleSide});
}

// A strip is a sequence of slightly crowned cross sections, not a tube.
// Width and twist change along the strip. All strips share one draw call.
function cloth(parent) {
  const data=[],rand=randomStream(47231), steps=64, across=6;
  // Each strip starts inside the snout end of the body. Denser underlayers
  // turn back into the core while the free ends trail behind the animal.
  for(let i=0;i<78;i++){
    const inner=i<22, free=i>=46, filament=i>=61;
    const path=new T.CatmullRomCurve3(Array.from({length:17},()=>new V()),false,'catmullrom',.49);
    data.push({path,free,inner,peels:i%3!==0,
      w:filament?1.2+rand()*2.6:free?11+rand()*13:inner?17+rand()*10:10+rand()*13,
      azimuth:i*2.39996,phase:rand()*tau,rate:4.1+rand()*3.5,bend:rand()*2-1,
      spin:1.1+rand()*2.6,twist:rand()*2-1, length:rand(), delay:rand()*.105,
      nodes:free?path.points.map(()=>({p:new V(),v:new V()})):null});
  }
  const geometry=new T.BufferGeometry(), count=data.length*(steps+1)*(across+1);
  const pos=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const normals=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(count*2),2),indices=[];
  for(let i=0,k=0;i<data.length;i++) for(let j=0;j<=steps;j++) for(let a=0;a<=across;a++,k++){
    uv.setXY(k,j/steps,i+.001+.998*a/across);
    if(a<across && j<steps)indices.push(k,k+1,k+across+1,k+1,k+across+2,k+across+1);
  }
  geometry.setIndex(indices);geometry.setAttribute('position',pos);geometry.setAttribute('normal',normals);geometry.setAttribute('uv',uv);
  const mesh=new T.Mesh(geometry,surface(silk));mesh.frustumCulled=false;parent.add(mesh);
  const edge=new V(),normal=new V(),dir=new V();
  const points=Array.from({length:steps+1},()=>new V());
  const target=new V(), mat=new T.Matrix4(), inv=new T.Matrix4(), delta=new V();
  let initialized=false;
  return (t,flinch,dive,up,impacts,dt,airborne,bite,swallow)=>{
    // Simulate in world space. Inertia acts in the old direction when
    // the body turns. Keep the roots pinned; the tips have more slack.
    mesh.material.uniforms.flowTime.value=t;
    parent.updateWorldMatrix(true,false);
    mat.copy(parent.matrixWorld);
    inv.copy(mat).invert();
    const reset=!initialized || up<.18 || dive>.61;
    initialized=true;
    const stepsDt=Math.max(1,Math.ceil(dt*120));
    const h=dt/stepsDt;
    let k=0;
    for(const {path,w,free,inner,peels,azimuth,phase,rate,bend,spin,twist,length,delay,nodes} of data){
      const loose=free ? 1 : inner ? .31 : .68;
      const clock=t*rate+phase+.59*sin(3.1*t+phase)+.18*sin(7*t+spin);
      const wind=clock+airborne*1.5;
      const drift=.21*sin(2.7*t+azimuth)+.12*sin(4*t+phase);
      // Shorten selected strips into independent curls while they fly off.
      let shock=0;
      for(const hit of impacts){
        const age=t-hit-delay;
        if(age>0)shock+=smooth(age/.18)*(1-smooth((age-.21)/(.49+.24*length)));
      }
      shock=sat(shock)*(1-smooth(dive*2.3));
      const split=peels?shock:0;
      const sweep=.5+.5*sin(clock*.76+twist);
      for(let j=0;j<path.points.length;j++){
        const f=j/(path.points.length-1), u=clock-f*(8+spin);
        const wave=sin(u)+.38*sin(u*1.8+phase);
        const trail=free?smooth((f-.52)/.48):0;
        // A crest pushes out from the core, travels rearward and curls
        // back in. The free ends keep their momentum when the crest passes.
        const crest=pow(.5+.5*sin(u),3);
        const arc=PI*f-.76*trail + loose*.28*sin(u-.9)*sin(f*PI);
        const flank=sin(arc);
        // A pressure wave moves back from the throat. Successive heart
        // impulses overlap rather than snapping the strands back to rest.
        let scatter=0;
        for(const hit of impacts){
          const age=t-hit-delay-f*.15;
          if(age>0)scatter+=smooth(age/.145)*(1-smooth((age-.15)/(.5+.14*length)));
        }
        scatter=min(1.24,scatter)*(1-smooth(dive*2));
        const pulse=sin(t*4.7-f*6)+.53*cos(t*3.2-f*9);
        const release=smooth((f-.09)/.38);
        const fan=scatter*(inner ? .41 : .65+.34*bend)*release;
        const a=azimuth+bend*(f-.48)*3.2+drift+loose*.28*wave+
          trail*(1.37*sin(u*.63)+twist*1.9)+fan*twist*.81;
        const ripple=loose*(19*wave+12*sin(u*.53+spin)) + 9*pulse;
        const radius=(inner?72:free?109:94)+11*twist+ripple+
          loose*(46*crest-10+17*sweep);
        const radial=(radius*flank+trail*(39*wave+25*length)+fan*(87+29*wave))*(1-.14*bite);
        const axial=(inner?102:134)*cos(arc)+12+flank*(ripple*.65+12*sin(u+phase))
          -trail*(68+76*length+34*sin(u)) -fan*(20+55*twist)+swallow*flank*15;
        const lateral=radial*cos(a);
        const x=.84*axial-.54*lateral;
        const z=.54*axial+.84*lateral;
        const y=50+radial*.94*sin(a)+14*flank*sin(t*4-f*4)+fan*47+trail*19;
        // Draw the outer loops into the burrow a fraction after the roots.
        const pull=smooth((dive-.24-.28*f)/.44);
        const reach=(1-.82*pull)*(.65+.35*up);
        const floatAngle=azimuth+.39*sin(clock+f*2);
        const shed=split*(92+72*length);
        const contract=1-split*(.44+.29*abs(bend));
        path.points[j].set(
          x*reach*contract+shed*(.88*cos(floatAngle)-.31),
          y*contract+pull*(45*sin(f*4+phase)-62)+shed*(.84+sin(floatAngle)),
          z*reach*contract+shed*twist*.9);
        if(nodes){
          const {p:point,v}=nodes[j];
          target.copy(path.points[j]).applyMatrix4(mat);
          const soft=smooth(f)*(.85+.15*bend);
          const omega=42-30*soft;
          if(reset||!j){
            point.copy(target);v.set(0,0,0);
          }else for(let sub=0;sub<stepsDt;sub++){
            delta.subVectors(target,point);
            v.addScaledVector(delta,omega*omega*h);
            v.y-=h*soft*950;
            v.multiplyScalar(Math.exp(-h*omega*1.25));
            point.addScaledVector(v,h);
            // Bound extension as a strip pays out. A loose end may bounce
            // once off the paper instead of passing through its surface.
            delta.subVectors(point,target).clampLength(0,3+73*soft);
            point.copy(target).add(delta);
            if(point.y<2 && up>.96 && dive===0){
              point.y=2;v.y=abs(v.y)*.22;v.x*=.81;v.z*=.81;
            }
          }
          path.points[j].copy(point).applyMatrix4(inv);
        }
      }
      for(let j=0;j<=steps;j++) path.getPoint(j/steps,points[j]);
      for(let j=0;j<=steps;j++){
        const p=points[j],f=j/steps;
        dir.subVectors(points[min(j+1,steps)],points[max(0,j-1)]).normalize();
        if(free)normal.set(-.54*cos(azimuth),sin(azimuth),.84*cos(azimuth));
        else normal.set((p.x-.21*p.y)/135,(p.y-47)/94,p.z/90);
        edge.crossVectors(dir,normal).normalize();
        const wave=sin(f*(8+spin)-wind+twist);
        edge.applyAxisAngle(dir,twist*.45+wave*(.38+loose*1.36)+sin(f*18-clock)*loose*.39+flinch*bend);
        normal.crossVectors(edge,dir).normalize();
        const width=w*(.49+.14*sin(f*(8+spin)-wind))*(free ? .06+.94*pow(1-f,.55) : 1);
        for(let a=0;a<=across;a++){
          const h=a/across*2-1, bow=(1-h*h)*width*.14, r=h*width;
          pos.setXYZ(k,p.x+edge.x*r+normal.x*bow,p.y+edge.y*r+normal.y*bow,p.z+edge.z*r+normal.z*bow);
          const s=h*.29+h**7*.24;
          normals.setXYZ(k,normal.x+s*edge.x,normal.y+s*edge.y,normal.z+s*edge.z);
          k++;
        }
      }
    }
    pos.needsUpdate=normals.needsUpdate=true;
  };
}

// Short, slightly crooked teeth grow out of the inner lip. The base of
// each follows the changing bell radius and the points cant into the throat.
function teeth(parent){
  const rand=randomStream(374),row=[],ix=[],sides=8;
  for(let i=0;i<13;i++){
    const base=i*5*sides;
    row.push({angle:(i+rand()*.36)*tau/13,size:6+rand()*6,bias:rand()*5-2.5,width:2.5+rand()*1.6});
    for(let j=0;j<4;j++)for(let k=0;k<sides;k++){
      const a=base+j*sides+k,b=base+j*sides+(k+1)%sides;
      ix.push(a,b,a+sides,b,b+sides,a+sides);
    }
  }
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(row.length*5*sides*3),3).setUsage(T.DynamicDrawUsage);
  geo.setIndex(ix);geo.setAttribute('position',pos);
  const mesh=new T.Mesh(geo,surface(`
    n*=gl_FrontFacing?1.:-1.;
    c=vec3(1.,.93,.74)*(.79+.21*n.y)+.23*beam(n,vec3(-.3,.4,.9),19.);
  `));
  mesh.frustumCulled=false;parent.add(mesh);
  const p=new V();
  return (end,axis,other,tangent,radius,bite)=>{
    let index=0;
    for(const {angle,size,bias,width} of row){
      for(let j=0;j<=4;j++){
        const f=j/4,r=radius+1-f*size*(1-.3*bite);
        for(let k=0;k<sides;k++){
          const w=width*(1-f*f*.98),u=w*cos(tau*k/sides)+bias*f;
          const z=w*sin(tau*k/sides)+6*sin(f*2.25)-1.6;
          p.copy(end).addScaledVector(axis,r*cos(angle)-u*sin(angle))
            .addScaledVector(other,r*sin(angle)+u*cos(angle)).addScaledVector(tangent,z);
          pos.setXYZ(index++,p.x,p.y,p.z);
        }
      }
    }
    pos.needsUpdate=true;geo.computeVertexNormals();
  };
}

// A hollow ceramic bell. The final rings roll over the rim and travel
// back down the throat so the opening stays hollow when it turns.
function trumpet(parent){
  const jaw=teeth(parent);
  const geo=new T.BufferGeometry(), rings=52, n=48, count=(rings+1)*(n+1);
  const pos=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(count*2),2),ix=[];
  const profile=[];
  for(let j=0;j<=rings;j++){
    const f=j/32;
    const [along,r,color]=j<=32 ? [f,10+5.8*(1-f)**5+23*f**5.4,f] :
      j<=38 ? [1+.018*sin((j-32)*PI/6),30.6+2.4*cos((j-32)*PI/6),1+(j-32)*.006] :
      [1-.72*(j-38)/14,6.8+21.4*pow(1-.72*(j-38)/14,4.9),1.036+(j-38)/22];
    profile.push({along,r,innerLip:j===38});
    for(let a=0;a<=n;a++){
      const k=j*(n+1)+a;
      uv.setXY(k,color,a/n);
      if(a<n && j<rings)ix.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1);
    }
  }
  geo.setIndex(ix);geo.setAttribute('position',pos);geo.setAttribute('uv',uv);
  const mesh=new T.Mesh(geo,surface(bone));mesh.frustumCulled=false;parent.add(mesh);
  const end=new V(),start=new V(101,107,73);
  const path=new T.CubicBezierCurve3(start,new V(),new V(),end);
  const tangent=new V(),axis=new V(),other=new V(),vertical=new V(0,1,0),center=new V();
  return (t,sniff,bite,flinch,alarm,swallow,up,dive,turn,anchor)=>{
    const fold=alarm*(1-smooth(dive*3));
    const recoil=flinch+fold, lift=1-up;
    end.set(225 + 7*sin(t*1.8)+8*sniff-33*bite-53*recoil-48*lift-23*swallow,
      75+8*sin(1.46*t)+6*sin(t*2.64)-20*sniff+19*bite+71*flinch+65*fold+22*swallow+89*lift,
      151+13*cos(t*1.53)+9*flinch);
    const plunge=smooth(dive/.335);
    end.lerp(anchor,plunge);
    path.v1.set(148,109+17*sin(t*1.2)+33*bite+26*swallow+40*recoil,91);
    path.v2.set(end.x-29-26*turn+19*recoil,end.y+3+11*sniff-31*recoil-19*swallow,
      end.z-47-14*sniff+47*turn);
    path.v2.lerp(path.v1,.57*plunge);
    path.v2.y+=42*plunge;
    if(up<1){
      const scout=1-smooth((up-.38)/.58);
      // Keep the lip clear of the rim as the buried shoulder catches up.
      const arch=4*scout*(1-scout)*58;
      end.lerp(anchor,scout);
      end.y+=arch;
      path.v1.lerp(start,scout);
      path.v2.lerp(anchor,scout);
      path.v2.x-=scout*(12+25*sin(11*up));
      path.v2.y+=arch-scout*(66-38*smooth(up/.35));
      path.v2.z-=scout*36;
    }
    const gape=1+.5*bite+.14*flinch-.13*swallow;
    let k=0;
    for(const {along,r,innerLip} of profile){
      path.getPoint(along,center);
      path.getTangent(min(1,along),tangent);
      axis.crossVectors(vertical,tangent).normalize();
      other.crossVectors(tangent,axis);
      const radius=r*(1+(gape-1)*along**3+.84*swallow*max(0,1-abs(along-.38)*3));
      if(innerLip)jaw(end,axis,other,tangent,radius,bite);
      for(let a=0;a<=n;a++){
        const x=radius*cos(a/n*tau),y=radius*sin(a/n*tau);
        pos.setXYZ(k++,center.x+axis.x*x+other.x*y,center.y+axis.y*x+other.y*y,center.z+axis.z*x+other.z*y);
      }
    }
    pos.needsUpdate=true;geo.computeVertexNormals();
    return end;
  };
}
function paper(parent,kind){
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{amount:{value:1}},vertexShader:vertex,fragmentShader:`
    varying vec2 st;uniform float amount;
    void main(){
      vec2 p=st*2.-1.;
      float r=length(p);
      float t=atan(p.y,p.x);
      float edge=r+.019*sin(13.*t)+.017*sin(19.*t)+.009*sin(37.*t);
      float a=${kind==='hole'?'1.-smoothstep(.84,1.,edge)':'exp(-4.8*r*r)*.32+exp(-14.*r*r)*.34'};
      gl_FragColor=vec4(vec3(.061,.043,.055),a*amount);
    }`});
  const m=new T.Mesh(new T.PlaneGeometry(1,1),mat);m.rotation.x=-PI/2;
  parent.add(m);return m;
}

export function makeScavenger(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power'});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(18,4/3,300,3600);
  const distance=1860, tilt=.39;
  camera.position.set(0,114+distance*sin(tilt),distance*cos(tilt));
  camera.lookAt(0,114,0);camera.updateMatrixWorld();
  const body=new T.Group();
  const mass=new T.Group();
  scene.add(mass);mass.add(body);
  body.position.y=-50;
  // Only the retreat leaves a single coil above the hole.
  const tail=new T.Mesh(new T.PlaneGeometry(1,1,4,72),surface(silk));
  tail.frustumCulled=false;scene.add(tail);
  function tailPose(progress){
    const active=smooth((progress-.36)/.49);
    const length=1-smooth((progress-.75)/.25);
    tail.visible=active>0 && length>0;
    if(!tail.visible)return;
    const a=tail.geometry.attributes;
    for(let j=0;j<=72;j++){
      const f=j/72, angle=f*6+progress*5;
      const r=active*(10+37*f)*length, x=cos(angle)*r;
      const y=(f*(1.07+.19*sin(angle-1.2))*150*length-12)*active;
      const z=sin(angle)*r+10;
      for(let k=0;k<5;k++){
        const u=k*.5-1,w=(8-7.8*f)*u*active;
        a.position.setXYZ(j*5+k,x+w*cos(angle*.56),y,z+w*sin(angle*.56));
        a.uv.setXY(j*5+k,f,7.01+.24*k);
      }
    }
    a.position.needsUpdate=true;a.uv.needsUpdate=true;tail.geometry.computeVertexNormals();
  }
  const hole=paper(scene,'hole'),shade=paper(scene,'shadow'),tipShade=paper(scene,'shadow');
  const sphere=new T.SphereGeometry(1,56,36);
  function oval(x,y,z,rx,ry,rz,code){
    const o=new T.Mesh(sphere,surface(code));o.position.set(x,y,z);o.scale.set(rx,ry,rz);body.add(o);return o;
  }
  const dark='c=vec3(.041,.036,.05)+.068*max(0.,n.y)+.06*fres;';
  const core=oval(6,50,0,84,67,67,dark);
  const ribbons=cloth(body),horn=trumpet(body);
  const windows=[];
  oval(101,107,72,24,23,22,dark);
  // A letter seen through the amber follows the surface even in profile.
  const stamp=document.createElement('canvas');
  stamp.width=stamp.height=128;
  const pen=stamp.getContext('2d'),label=new T.CanvasTexture(stamp);
  let stamped=null;
  for(const [x,z,a] of [[33,124,.16],[135,-46,1.96]]){
    function pane(offset,w,h,code){
      const mesh=oval(x+sin(a)*offset,85,z+cos(a)*offset,w,h,15,code);
      mesh.rotation.y=a;
      windows.push({mesh,x:mesh.position.x,y:mesh.position.y,z:mesh.position.z});
      return mesh.material;
    }
    pane(-18,39,32,dark);
    pane(0,37,29,dark);
    pane(6,32,25,'c=vec3(.17,.11,.067)*(.58+n.y*.42)+.31*beam(n,vec3(.15,.9,.42),11.);');
    pane(12,28,22,glass).uniforms.letter={value:label};
  }

  const puff=inkDrops(scene);
  camera.fov=2*Math.atan(300/distance)*180/PI;
  camera.updateProjectionMatrix();
  const point=new V();
  function project(v){
    point.copy(v).project(camera);
    return {x:(1+point.x)*400,y:(1-point.y)*300};
  }
  const tip=new V(),anchor=new V();
  return {
    resize(width,height){renderer.setSize(width,height,false);},
    projectFood({x,z}){return project(new V(x,19,z));},
    render({dt,t,up,dive,alarm,flinch,sniff,bite,swallow,open,impacts,leaving,glyph,motion,burst}){
      if(glyph!==stamped){
        stamped=glyph;
        pen.clearRect(0,0,128,128);
        pen.font='bold 92px serif';pen.textAlign='center';pen.textBaseline='middle';
        pen.fillText(glyph,64,68,106);label.needsUpdate=true;
      }
      const {x,z,yaw,lift,squash,lean}=motion;
      const slow=.6*sin(t*2.57)+.4*cos(t*1.74);
      // Let the bell scout above the opening before the silk breaks
      // the surface. Keep the existing rise duration and resting pose.
      const emerge=smooth((up-.37)/.63);
      const depth=1-emerge;
      // Lead with the mouth, then tip the heavier body into the same
      // ground-fixed hole. The rear strips stream after the shoulders.
      const roll=smooth((dive-.10)/.54),drain=smooth((dive-.31)/.63);
      const bend=.78*(1-.14*depth-.38*drain);
      const height=1+.043*sin(t*4.1)+swallow*.11+.075*alarm+.08*flinch-squash-.105*bite;
      const width=1/Math.sqrt(height);
      const reach=slow*5-24*flinch-14*alarm-27*bite-29*swallow;
      const heading=yaw+sin(t*1.7)*.056-.034*sniff;
      const ahead=yaw-0.57;
      const holeX=x+(leaving?cos(ahead)*112:0),holeZ=z-(leaving?sin(ahead)*112:0);
      const follow=smooth((dive-.11)/.64);
      mass.position.set(x+cos(yaw)*reach*(1-follow)+(holeX-x)*follow,
        109*bend*height+lift-267*depth+21*sin(PI*emerge)+36*sin(PI*roll)-228*drain,
        z-sin(yaw)*reach*(1-follow)+(holeZ-z)*follow);
      mass.rotation.set(.058*sin(t*2.1)-.48*lean+.61*roll,heading,
        .052*sin(t*2.9)-.04*sniff+.16*flinch+.17*alarm-1.02*roll+lean,'YXZ');
      mass.scale.set(width*bend,height*bend,width*bend);
      const knot=1-.47*flinch-.17*alarm;
      core.scale.set(69+slow*6,52+sin(t*5)*6,53+5*slow).multiplyScalar(knot);
      for(const pane of windows){
        pane.mesh.position.set(pane.x+slow*6,pane.y+7*sin(4.7*t-1),pane.z+4*sin(t*3));
      }
      if(up && dive<1)ribbons(t,flinch,dive,up,impacts,dt,lift/120,bite,swallow);
      if(up<1){
        const peek=smooth(up/.36);
        anchor.set(holeX+peek*(14+22*sin(11*up)), -47+peek*148, holeZ+peek*28);
      }else anchor.set(holeX,-28-drain*180,holeZ);
      body.worldToLocal(anchor);
      const nose=horn(t,sniff,bite,flinch,alarm,swallow,up,dive,smooth(-yaw*.56),anchor);
      tip.copy(nose).applyMatrix4(body.matrixWorld);
      tailPose(dive);
      tail.position.set(holeX,0,holeZ);
      hole.scale.set(310*open,191*open,1);hole.position.set(holeX,.12,holeZ);
      const spread=1+lift*.002;
      shade.scale.set(488*spread,352*spread,1);shade.position.set(mass.position.x,.1,mass.position.z);
      shade.material.uniforms.amount.value=emerge*(1-dive)/(1+lift*.015);
      tipShade.scale.set(119,84,1);
      tipShade.position.set(tip.x,.16,tip.z);
      tipShade.material.uniforms.amount.value=.18*max(0,1-tip.y/180);
      tipShade.visible=up>.91 && dive<.09;
      body.visible=up>0 && dive<1;
      puff(dt,mass.position,up,dive,burst,lift);
      renderer.render(scene,camera);
      return project(tip);
    }
  };
}

// Ink shed in flight stays in the scene as the creature bounds past it.
function inkDrops(scene){
  const rand=randomStream(431),dots=[],matrix=new T.Matrix4();
  const mesh=new T.InstancedMesh(new T.SphereGeometry(1,12,8),
    new T.MeshBasicMaterial({color:0x131118}),96);
  scene.add(mesh);mesh.frustumCulled=false;
  let credit=0;
  return (dt,center,up,dive,burst,lift)=>{
    if(up===0){dots.length=0;credit=0;}
    if(up>.75 && dive<.3)credit+=dt*(36+lift*.11);
    const n=Math.floor(credit);credit-=n;
    for(let i=0;i<n+burst && dots.length<96;i++){
      const a=tau*rand(),floor=i<burst && burst>=13;
      const r=floor?65:108+rand()*28, v=55+rand()*(floor?287:121);
      dots.push({x:center.x+r*cos(a),z:center.z+r*sin(a)-(floor?0:45),
        y:floor?6:Math.max(8,center.y+rand()*144-64),
        vx:cos(a)*v,vz:sin(a)*v,vy:109+rand()*(floor?190:207),
        size:2.3+rand()**2*7.3,age:0,life:.43+.54*rand()});
    }
    let count=0;
    for(let i=dots.length-1;i>=0;i--){
      const p=dots[i];
      p.age+=dt;
      if(p.age>=p.life){dots.splice(i,1);continue;}
      p.vy-=610*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
      const r=p.size*smooth(p.age/.09)*smooth((p.life-p.age)/.33);
      if(p.y<r){p.y=r;p.vy=abs(p.vy)*.39;p.vx*=.71;p.vz*=.71;}
      matrix.makeScale(r,r,r).setPosition(p.x,p.y,p.z);
      mesh.setMatrixAt(count++,matrix);
    }
    mesh.count=count;mesh.instanceMatrix.needsUpdate=true;
  };
}
