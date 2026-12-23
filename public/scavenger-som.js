// A soft toy. The mouth and the blush live in the coat's local coordinates
// so the whole face can compress during a landing without sliding.
import * as T from 'three';
const {sin,cos,PI,sqrt,max,min,abs}=Math;
const clamp=x=>max(0,min(1,x));
const V=T.Vector3;

const vertex=`
varying vec3 q,n;
varying float height;
void main(){
  q=position;
  n=normalMatrix*normal;
  vec4 p=modelMatrix*vec4(q,1.);
  height=p.y;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const fragment=`
varying vec3 q,n;
varying float height;
uniform float gape;
uniform float panic;
uniform sampler2D stamp;
float spot(vec2 p,float r){return 1.-smoothstep(r-.014,r+.014,length(p));}
void main(){
  if(height<0.) discard;
  vec3 N=normalize(n);
  float light=dot(N,normalize(vec3(-.45,.77,.48)))*.5+.5;
  float rim=pow(1.-abs(N.z),2.);
  float fleck=fract(sin(dot(floor(q.xy*310.),vec2(13.7,42.1)))*2137.)-.5;
  vec3 c=mix(vec3(.76,.38,.31),vec3(1.,.87,.66),smoothstep(.03,.66,light));
  c=mix(c,vec3(1.,.994,.91),smoothstep(.55,1.,light));
  c+=rim*vec3(.14,.10,.06)+.056*fleck;
`;
const face=`
  if(q.z>0.){
    vec2 cheek=vec2((abs(q.x)-.58)*.81,q.y+.10);
    c=mix(c,vec3(1.,.39,.34),(.62+.23*panic)*exp(-43.*dot(cheek,cheek)));
    c+=.23*spot(cheek-vec2(.01,.013),.019)+.16*spot(cheek+vec2(.061,-.024),.015);
    vec2 p=vec2(q.x,q.y+.138+.047*gape);
    float smile=(.032-abs(abs(q.x)-.068)*.56)*(1.-gape);
    vec2 lips=vec2(p.x/(.127+.20*gape),(p.y+smile)/(.016+.255*gape));
    float d=length(lips);
    vec3 inside=mix(vec3(.28,.083,.085),vec3(.085,.017,.077),gape);
    inside+=vec3(.39,.075,.129)*pow(min(1.,d),4.)*gape;
    inside=mix(inside,vec3(.98,.43,.45),spot(lips-vec2(.0,-1.22),.77)*gape);
    c=mix(c,inside,1.-smoothstep(.89,1.09,d));
    float nose=length(vec2(q.x*1.08,(q.y+.05-.215*gape)*1.67));
    c=mix(c,vec3(.64,.24,.19),1.-smoothstep(.044,.057,nose));
  }
`;
const eye=`
  c=mix(vec3(.12,.042,.056),vec3(.43,.19,.083),smoothstep(.24,.97,-q.y));
  c+=.11*rim+.07*smoothstep(.35,.7,q.y);
  c+=.97*spot(q.xy-vec2(-.24,.36),.24)+.64*spot(q.xy-vec2(.35,-.17),.098);
`;
const iris=`
  float pupil=length(q.xy);
  c=mix(vec3(.12,.35,.30),vec3(.60,.94,.70),smoothstep(.4,.80,pupil));
  c=mix(c,vec3(.10,.026,.087),1.-smoothstep(.49,.56,pupil));
  c=mix(c,vec3(.27,.084,.048),smoothstep(.79,.91,pupil));
  c+=spot(q.xy-vec2(-.38,.47),.145);
`;
const ear=`
  float petal=length(vec2(q.x*1.48,q.y*1.21));
  c=mix(c,vec3(.98,.39,.29)+.28*light,(1.-smoothstep(.53,.99,petal))*smoothstep(.0,.5,q.z));
  c=mix(c,vec3(.95,.43,.33)+.19*light,smoothstep(.56,1.,q.y)*.80);
`;

// Tapered tufts on an equal-area spiral. Avoid covering the moving lips.
function fuzz(count){
  let seed=223;
  const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
  const positions=[], normals=[];
  for(let i=0;i<count;i++){
    const y=i/count*2-1,r=sqrt(1-y*y),a=i*2.399963;
    const x=r*cos(a),z=r*sin(a);
    if(z>.70 && abs(x)<.61 && y<.64 && y>-.50)continue;
    const h=.027+.075*rnd()**2, s=.007+.009*rnd(),lean=(rnd()-.5)*.048;
    for(const v of [-1,0,1]){
      const k=v ? .991 : 1+h,dx=v*s;
      positions.push(k*x+dx*sin(a)+(v?0:lean),k*y+(v?0:.022*rnd()),k*z-dx*cos(a));
      normals.push(x+lean*12,y+lean*8,z);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  return geo;
}

export function makeSom(renderer,camera,project,paper){
  const scene=new T.Scene(),root=new T.Group(),head=new T.Group();
  scene.add(root);root.add(head);
  const shadow=paper(scene,'shadow'),hole=paper(scene,'hole');
  const ball=new T.SphereGeometry(1,44,32);
  const stamp=document.createElement('canvas');
  stamp.width=stamp.height=128;
  const pen=stamp.getContext('2d');
  const uniforms={gape:{value:0},panic:{value:0},stamp:{value:new T.CanvasTexture(stamp)}};
  const material=code=>new T.ShaderMaterial({uniforms,vertexShader:vertex,
    fragmentShader:fragment+code+'gl_FragColor=vec4(c*(.59+.41*smoothstep(0.,32.,height)),1.);}',side:T.DoubleSide});
  const cream=material(''),coral=material('c*=vec3(1.,.69,.65);'),glass=material(eye),petal=material(ear);
  function oval(parent,mat,x,y,z,w,h,d){
    const mesh=new T.Mesh(ball,mat);
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);parent.add(mesh);
    return mesh;
  }
  const coat=material(face);
  const cheek=oval(head,coat,0,0,0,114,94,96);
  cheek.add(new T.Mesh(fuzz(30000),coat));
  // A small unopened bud on the brow becomes an eye when feeding.
  const bud=oval(head,material(iris),0,48,82,20,3,7);
  bud.rotation.x=-.49;
  const sides=[];
  for(const side of [-1,1]){
    const eye=oval(head,glass,side*46,10,87,12,16,8);
    eye.rotation.y=side*.34;
    const hinge=new T.Group();head.add(hinge);
    hinge.position.set(side*51,62,-19);
    oval(hinge,petal,0,38,0,32,58,21);
    const sprout=oval(head,petal,side*82,43,-17,19,42,17);
    const paw=oval(head,cream,side*82,-46,60,23,31,17);
    const foot=oval(root,coral,side*49,-82,29,31,18,35);
    const tuft=oval(head,cream,side*91,-10,-30,31,34,36);
    tuft.add(new T.Mesh(fuzz(2600),cream));
    sides.push({side,eye,hinge,sprout,paw,foot});
  }
  // The swallowed mark rolls through the fur between the paws.
  const mark=oval(head,material(`
    c=mix(vec3(.95,.49,.29),vec3(1.,.858,.48),.45+.55*N.z);
    c=mix(c,vec3(.31,.12,.12),texture2D(stamp,q.xy*.56+.5).a);
  `),0,-56,78,18,18,5);
  mark.rotation.x=.58;
  const mouth=new V();
  let previous='';
  return ({t,up,open,dive,alarm,flinch,sniff,bite,swallow,impacts,glyph,motion})=>{
    const {x,z,yaw,lift,squash,lean}=motion;
    const direction=yaw+1;
    const air=clamp(lift/110);
    const age=t-(impacts.at(-1)??-10);
    const fright=clamp(flinch*1.5+alarm*.41);
    const tremble=sin(age*36)*Math.exp(-age*4);
    const wiggle=sin(t*4.6)*.029+sin(t*2.1)*.019;
    const exit=sin(dive*PI);
    const height=1+wiggle-squash+swallow*.115+.14*flinch+.09*bite;
    const scale=(1-.58*dive)*.97;
    const wide=scale/sqrt(height);
    root.position.set(x+direction*(28*bite-14*flinch),scale*height*98+lift-299*(1-up)-228*dive,z);
    root.scale.set(wide,scale*height,wide);
    root.rotation.set(.25*lean+.55*exit,direction*(.43+.11*bite)+.096*sin(2*t),direction*.4*lean+.089*tremble,'YXZ');
    head.rotation.set(-.28+.12*sniff+.18*bite-.18*swallow-.2*fright,0,
      .067*sin(3*t)+.09*sin(t*1.6)+.21*fright*direction);
    uniforms.gape.value=clamp(bite+.20*fright);
    uniforms.panic.value=fright;
    const blink=max(0,cos(t*2.45+.31*sin(t*3)))**105;
    for(const {side:s,eye,hinge,sprout,paw,foot} of sides){
      const flap=.16*sin(t*5.4+s)+.08*sin(t*8.4-s)+.96*squash-.54*air;
      hinge.rotation.set(.2+.47*air-.95*fright,.26*s,-s*(.85+flap+1.26*fright+.4*alarm));
      sprout.rotation.z=-s*(1.54+.16*sin(t*6+s)+.34*fright);
      eye.scale.y=1.9+14*(1-max(blink,fright,swallow*.68));
      eye.rotation.z=s*(.1+.53*fright);
      paw.position.set(s*(69-26*fright+9*air),-46+52*fright+9*bite+6*sin(t*4+s),60+29*fright);
      paw.rotation.z=s*(.61+.59*air-.58*fright);
      foot.position.y=-81+air*(13+s*14*sin(t*14));
      foot.rotation.x=.21-.48*air*s;
    }
    bud.scale.set(7+14*bite,1.6+19*bite,3+4*bite);
    bud.visible=bite>.04;
    if(glyph!==previous){
      previous=glyph;pen.clearRect(0,0,128,128);
      pen.font='bold 80px serif';pen.textAlign='center';pen.textBaseline='middle';
      pen.fillText(glyph,64,68,104);uniforms.stamp.value.needsUpdate=true;
    }
    mark.visible=!!glyph && bite<.65;
    mark.scale.set(17+5*swallow,17+6*swallow,6);
    shadow.scale.set(495+lift,384+lift,1);shadow.position.set(x,.08,z);
    shadow.material.uniforms.amount.value=up*(1-dive)*.73/(1+lift*.02);
    hole.scale.set(323*open,211*open,1);hole.position.set(x,.15,z);
    root.visible=up>0&&dive<1;
    renderer.render(scene,camera);
    return project(head.localToWorld(mouth.set(0,-13-5*bite,96)));
  };
}
