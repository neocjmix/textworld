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
  sheen+=.135*broad;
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
    float depth=smoothstep(1.,1.5,v);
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
  return new T.ShaderMaterial({vertexShader:vertex,fragmentShader:common+code+finish,side:T.DoubleSide});
}

// A strip is a sequence of slightly crowned cross sections, not a tube.
// Width and twist change along the strip. All strips share one draw call.
function cloth(parent) {
  const data=[],rand=randomStream(47231), steps=64, across=6;
  const add=(points,w,loose,phase=rand()*tau)=>{
    const base=points.map(p=>new V(...p));
    const path=new T.CatmullRomCurve3(base.map(p=>p.clone()),false,'catmullrom',.49);
    data.push({base,path,w,loose,phase,rate:.74+rand()*1.15,bend:rand()*2-1,
      spin:1.4+rand()*3.4,twist:rand()*2-1,
      nodes:loose>.8 ? base.map(()=>({p:new V(),v:new V()})) : null});
  };
  // Slanted loops over a soft oval. Cross the grain in both directions.
  for(let i=0;i<40;i++){
    const b=i*.824, a=rand()*.38-.14, rad=.97+rand()*.072;
    const skew=.2+.67*rand(),dir=i%2?-1:1;
    const pts=[];
    for(let j=0;j<=12;j++){
      const t=j/12, ang=-1.58+t*6.31, az=b+dir*skew*ang+.24*sin(ang*2.4+i);
      const x=cos(ang)*cos(az), y=sin(ang), z=cos(ang)*sin(az);
      const r=rad+.035*sin(ang*3.6+b);
      pts.push([x*128*r+33*y,49+y*99*r+12*a,z*98*r]);
    }
    add(pts,19+rand()*17,0);
  }
  // Long interlaced arcs on the visible side of the ball.
  const bands=[
    [[-55,-22,107],[-10,21,127],[14,70,124],[6,112,105],[-15,139,83],[-63,151,53],[-93,116,32]],
    [[-128,-14,71],[-90,49,109],[-34,68,124],[3,105,112],[53,143,84],[101,123,51],[132,79,12]],
    [[-126,-24,11],[-105,55,74],[-76,104,89],[-4,142,92],[59,153,71],[109,132,46],[124,91,6]],
    [[-118,-12,41],[-109,31,71],[-76,63,88],[-17,76,103],[47,81,93],[110,99,60],[125,47,13]],
    [[-132,-15,16],[-107,49,48],[-53,96,85],[11,116,90],[82,115,69],[131,69,42],[142,-9,18]],
    [[-79,-18,71],[-67,45,95],[-26,81,110],[9,101,97],[60,142,57],[104,118,39],[130,51,30]],
    [[-104,-10,63],[-71,28,104],[3,51,100],[47,60,98],[109,51,62],[141,27,15]],
    [[-82,136,1],[-40,133,58],[4,85,105],[21,30,108],[56,2,94],[80,18,79],[88,59,73]],
    [[-98,69,57],[-61,115,69],[21,143,59],[86,137,63],[123,88,57],[121,32,53],[101,-13,45]],
    [[-12,-12,111],[6,27,117],[77,58,94],[126,89,40],[95,147,4],[25,146,-50]],
    [[-128,44,24],[-119,86,58],[-52,128,78],[35,152,48],[112,110,9],[134,40,23]],
    [[-25,153,-22],[51,166,12],[85,124,71],[113,82,73],[76,39,98],[31,1,114],[-17,-14,89]]
  ];
  bands.forEach((p,i)=>add(p,[24,26,28,23,27,17,20,20,26,25,19,23][i],.22));
  // Loose ends remember their own rest curvature. Long hairs explore the
  // air, short weight-bearing coils push into the paper.
  const loops=[
    [[24,128,-15],[2,176,-13],[-60,200,13],[-127,177,26],[-167,129,38],[-205,110,38],[-233,134,44],[-211,168,42],[-156,161,30],[-92,107,43]],
    [[-67,65,17],[-139,103,0],[-217,56,32],[-223,18,56],[-180,31,80],[-184,72,85],[-136,116,72],[-70,132,43]],
    [[-15,83,-66],[41,169,-37],[37,205,0],[-2,222,26],[-69,179,28],[-121,130,43],[-187,162,54],[-170,196,30]],
    [[-89,31,49],[-123,64,62],[-178,42,87],[-161,8,96],[-142,24,79],[-156,50,77],[-203,23,57],[-222,0,66]],
    [[65,99,-44],[108,164,-35],[71,192,20],[7,167,30],[-19,145,54]],
    [[-42,52,85],[-94,59,96],[-130,10,93],[-177,5,98],[-224,2,106]],
    [[0,132,8],[-66,154,42],[-108,112,64],[-148,74,84],[-186,90,83],[-140,119,68]],
    [[62,45,77],[98,10,88],[153,5,79],[169,35,72],[149,40,69],[147,27,76]],
    [[-70,26,64],[-106,5,83],[-147,18,69],[-133,42,79],[-104,19,52],[-51,-13,59]],
    [[-74,67,85],[-46,16,113],[-12,9,125],[-8,50,111],[-21,55,100],[-49,23,95]],
    [[17,98,71],[-37,53,102],[-46,12,123],[-82,6,106],[-89,26,110],[-78,39,107]],
    [[73,126,-8],[133,120,0],[162,64,15],[149,17,25],[178,5,51],[191,19,60],[179,25,60]],
    [[25,138,-6],[-29,174,46],[-84,143,32],[-118,82,57],[-169,91,74],[-189,68,71],[-176,53,73]]
  ];
  loops.forEach((p,i)=>add(p,[4,5,3.8,11,6,7,3,14,13,12,19,6,9][i],1));
  for(let i=0;i<12;i++){
    const arc=loops[i%loops.length];
    add(arc.map(([x,y,z])=>[x+rand()*17-9,y+rand()*21-11,z+rand()*11-3]),.7+rand()*1.6,1.17);
  }
  // The second flank and the underside are visible on turns and in flight.
  for(let i=0;i<bands.length;i+=2) add(bands[i].map(([x,y,z])=>[x,y,-z]),23,.22);
  for(let i=0;i<loops.length;i+=2) add(loops[i].map(([x,y,z])=>[x,y,-z]),i<5?4:10,1);
  for(let i=0;i<7;i++){
    const a=i*tau/7,pts=[];
    for(let j=0;j<=10;j++){
      const u=j/10,r=103+30*sin(u*5)-22*u,theta=a+u*1.26;
      pts.push([r*cos(theta)-14,46-112*sin(2.5*u)+17*sin(8*u),r*sin(theta)]);
    }
    add(pts,15+rand()*7,.91);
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
  return (t,flinch,alarm,dive,up,impact,dt,airborne)=>{
    // Simulate in world space. Inertia acts in the old direction when
    // the body turns. Keep the roots pinned; the tips have more slack.
    parent.updateWorldMatrix(true,false);
    mat.copy(parent.matrixWorld);
    inv.copy(mat).invert();
    const reset=!initialized || up<.18 || dive>.38;
    initialized=true;
    const stepsDt=Math.max(1,Math.ceil(dt*120));
    const h=dt/stepsDt;
    let k=0;
    for(const {base,path,w,loose,phase,rate,bend,spin,twist,nodes} of data){
      // A different flutter rhythm per strip, with occasional fast ripples.
      const beat=sin(2.35*t+phase)+.42*sin(5.19*t+spin);
      const clock=t*(rate*1.71+.6)+phase+.71*beat+.19*sin(8*t*rate+phase);
      const wind=clock*.81+sin(t*2.1+phase)+airborne*1.7;
      for(let j=0;j<base.length;j++){
        const p=base[j], f=j/(base.length-1), u=clock-f*5.8;
        const tip=loose*(.22+f*.96);
        // A startled wave travels towards the tips. Each coil responds
        // with its own inertia and settles after the snout has recoiled.
        const lag=impact-.16*f-.077*abs(bend);
        const whip=lag>0 && lag<1.4 ? sin(lag*14)*Math.exp(-lag*3.3) : 0;
        const m=tip*(.86+alarm*.33+.14*beat)+.095;
        const x=p.x+m*(16*sin(u)+8*cos(.54*u+phase)+6*bend*sin(2.4*u))
          -flinch*tip*(10+14*sin(f*4+phase));
        const lift=flinch*tip*14+tip*alarm*17+tip*whip*47;
        const y=p.y+m*(16*cos(u*1.14+phase)+9*sin(u*.71)+6*sin(u*2.31))
          +lift+4*sin(clock+f*5);
        const z=p.z+m*16*sin(u*.93+phase)+3*sin(u);
        const pull=smooth(dive*1.65-.65*tip);
        const reach=1-pull*.86;
        const curl=pull*(6+phase*.38);
        const coil=loose>.8 ? sin(PI*pull)*66*tip : 0;
        const appear=up*1.45-.45+f*.45;
        const follow=loose>.8?1-smooth(appear):0;
        const rise=loose>.8?max(0,1-up*2)*f:0;
        path.points[j].set((x+sin(phase+f*4+8*dive)*pull*50)*reach*(1-.38*follow)+coil*cos(curl+phase+f*6),
          y+coil*1.84+pull*34*sin(f*4+phase)+rise*63*abs(bend),z*reach+coil*sin(curl+phase+f*6));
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
        if(loose>.8)normal.set(.05,.2,1);
        else normal.set((p.x-.21*p.y)/135,(p.y-47)/94,p.z/90);
        edge.crossVectors(dir,normal).normalize();
        const wave=sin(f*spin*2.9-wind+phase);
        edge.applyAxisAngle(dir,twist*.45+wave*(.62+loose*1.6)+sin(f*18-clock)*loose*.39+flinch*bend);
        normal.crossVectors(edge,dir).normalize();
        const width=w*(.49+.09*sin(f*8-wind))*(loose>.8 ? .045+.955*pow(1-f,.55):1);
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

// A hollow ceramic bell. The final rings roll over the rim and travel
// back down the throat so the opening stays hollow when it turns.
function trumpet(parent){
  const geo=new T.BufferGeometry(), rings=52, n=48, count=(rings+1)*(n+1);
  const pos=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(count*2),2),ix=[];
  const profile=[];
  for(let j=0;j<=rings;j++){
    const f=j/32;
    const [along,r,color]=j<=32 ? [f,10+5.8*(1-f)**5+23*f**5.4,f] :
      j<=38 ? [1+.018*sin((j-32)*PI/6),30.6+2.4*cos((j-32)*PI/6),1+(j-32)*.006] :
      [1-.72*(j-38)/14,6.8+21.4*pow(1-.72*(j-38)/14,4.9),1.036+(j-38)/22];
    profile.push({along,r});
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
  return (t,sniff,bite,flinch,alarm,swallow,up,dive,turn)=>{
    const fold=alarm+dive*.45;
    const recoil=flinch+fold, lift=1-up;
    end.set(227 + 7*sin(t*1.8)+8*sniff+30*bite-57*recoil-48*lift,
      72+8*sin(1.46*t)+6*sin(t*2.64)-20*sniff-49*bite+78*flinch+81*alarm+31*swallow+89*lift,
      151+13*cos(t*1.53)+9*flinch);
    path.v1.set(148,109+17*sin(t*1.2)+18*swallow+40*recoil,91);
    path.v2.set(end.x-38-20*turn+21*recoil,end.y+11+13*sniff-52*recoil-20*swallow,end.z-39-19*sniff+34*turn);
    let k=0;
    for(const {along,r} of profile){
      path.getPoint(along,center);
      path.getTangent(min(1,along),tangent);
      axis.crossVectors(vertical,tangent).normalize();
      other.crossVectors(tangent,axis);
      const radius=r*(1-.12*bite*along+.48*swallow*max(0,1-abs(along-.38)*3));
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
  // The last coil comes out first and unspools after the rest is gone.
  const tail=new T.Mesh(new T.PlaneGeometry(1,1,4,72),surface(silk));
  tail.frustumCulled=false;scene.add(tail);
  function tailPose(progress,enter){
    const active=enter?1-smooth(progress*1.18):smooth((progress-.36)/.49);
    const length=enter?smooth(progress*3.5):1-smooth((progress-.75)/.25);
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
  oval(9,50,-3,125,94,92,dark);
  const ribbons=cloth(body),horn=trumpet(body);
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
      return mesh.material;
    }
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
  const tip=new V();
  return {
    resize(width,height){renderer.setSize(width,height,false);},
    projectFood({x,z}){return project(new V(x,19,z));},
    render({dt,t,up,dive,alarm,flinch,sniff,bite,swallow,open,impact,glyph,motion,burst}){
      if(glyph!==stamped){
        stamped=glyph;
        pen.clearRect(0,0,128,128);
        pen.font='bold 92px serif';pen.textAlign='center';pen.textBaseline='middle';
        pen.fillText(glyph,64,68,106);label.needsUpdate=true;
      }
      const {x,z,yaw,lift,squash,lean}=motion;
      const slow=.6*sin(t*2.57)+.4*cos(t*1.74);
      const depth=1-up;
      const bend=.78*(1-.14*depth-.42*dive);
      const height=1+.026*sin(t*3.24)+swallow*.065+.1*alarm+.08*flinch-squash;
      const width=1/Math.sqrt(height);
      const reach=slow*4-24*flinch-14*alarm+9*bite;
      mass.position.set(x+cos(yaw)*reach,109*bend*height+lift-218*depth-220*dive,z-sin(yaw)*reach);
      mass.rotation.set(.037*sin(t*2.1)-.48*lean,yaw+.056*sin(t*1.7)-.034*sniff,
        .031*sin(t*1.7)-.04*sniff+.16*flinch+.17*alarm-.23*dive+lean,'YXZ');
      mass.scale.set(width*bend,height*bend,width*bend);
      if(up && dive<1)ribbons(t,flinch,alarm,dive,up,impact,dt,lift/120);
      const nose=horn(t,sniff,bite,flinch,alarm,swallow,up,dive,smooth(-yaw*.56));
      body.updateWorldMatrix(true,false);
      tip.copy(nose).applyMatrix4(body.matrixWorld);
      tailPose(dive||up,!dive);
      tail.position.set(x,0,z);
      hole.scale.set(310*open,191*open,1);hole.position.set(x,.12,z);
      const spread=1+lift*.002;
      shade.scale.set(488*spread,352*spread,1);shade.position.set(x,.1,z);
      shade.material.uniforms.amount.value=up*(1-dive)/(1+lift*.015);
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
