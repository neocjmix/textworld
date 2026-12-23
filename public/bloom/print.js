// These small CC0 photographs are bundled with the lab. Stamps are made once,
// so the grain on a piece of paper stays fixed as the puppet moves.
import berries from './berries.jpg';
import sky from './sky.jpg';
import plume from './plume.jpg';

const photographs=await Promise.all([berries,sky,plume].map(async url=>{
  const photo=new Image();
  photo.src=url;
  try{await photo.decode();return photo;}catch{return null;}
}));
const petal=new Path2D('M-3 -31 L-22 -57 Q-36 -84 -14 -91 Q-5 -93 1 -86 Q14 -99 23 -84 Q32 -69 13 -44 L3 -32Z');
const white='#fffae9',black='#271522';
const stock=['#e53243','#ff9143','#ffcb2b','#96b740','#20c6b2','#8ec4ff','#294ca0','#bc87ee','#fa6073','#ef3183'];
const prints=new Map([
  [0,[0,62,108,202,220]],[3,[2,60,0,225,206]],
  [5,[1,112,33,197,196]],[6,[2,0,64,141,144]],
  [8,[0,86,277,195,193]]
]);
function stamp(w,h,draw){
  const tile=document.createElement('canvas');
  tile.width=w*3;tile.height=h*3;
  const c=tile.getContext('2d',{willReadFrequently:true});
  c.scale(3,3);c.translate(w/2,h/2);
  c.lineJoin='round';draw(c);
  const pixels=c.getImageData(0,0,w*3,h*3);
  let seed=197;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  // Small ink voids, fibres and an uneven cut edge.
  const d=pixels.data;
  for(let i=0;i<d.length;i+=4){
    if(!d[i+3])continue;
    const grit=(random()-.5)*54+(random()<.021?75:0);
    d[i]+=grit;d[i+1]+=grit;d[i+2]+=grit;
    if(d[i+3]<254)d[i+3]*=random();
  }
  c.putImageData(pixels,0,0);
  c.globalCompositeOperation='source-atop';
  for(let i=0;i<w*h/18;i++){
    c.fillStyle=random()<.6?'#fffbe731':'#32111818';
    c.fillRect((random()-.5)*w,(random()-.5)*h,random()*5,.55);
  }
  return tile;
}
function screen(c,angle,color,pitch){
  c.save();c.rotate(angle);c.fillStyle=color;
  c.beginPath();
  for(let row=-10;row<=10;row++)for(let col=-10;col<=10;col++){
    const x=(col+.5*(row&1))*pitch,y=row*pitch;
    const r=pitch*(.30+.14*Math.sin(row*.39));
    c.moveTo(x+r,y);c.arc(x,y,r,0,Math.PI*2);
  }
  c.fill();c.restore();
}
function printPetal(i){
  return stamp(76,84,c=>{
    c.translate(0,64);
    for(const [x,y,color,width] of [[2,3,'#39162891',10],[0,0,white,8],[-1.2,.4,black,2.6]]){
      c.save();c.translate(x,y);c.strokeStyle=color;c.lineWidth=width;c.stroke(petal);c.restore();
    }
    c.fillStyle=stock[i];c.fill(petal);c.clip(petal);c.translate(0,-67);
    const shot=prints.get(i);
    if(shot&&photographs[shot[0]]){
      c.drawImage(photographs[shot[0]],...shot.slice(1),-30,-29,60,62);
      c.fillStyle=i===5?'#039eff49':'#fbd99818';c.fillRect(-30,-31,60,72);
    }else if(i===4||i===9){
      c.rotate(.55);c.fillStyle=white;
      for(let j=-4;j<=4;j++)c.fillRect(j*12,-46,5,90);
    }else{
      screen(c,.36,i===2?'#ff4e27':i===7?'#41256a':'#a72257',6.8);
    }
    const shade=c.createLinearGradient(0,-22,0,21);
    shade.addColorStop(0,'#fff7b90a');shade.addColorStop(.53,'#58171505');shade.addColorStop(1,'#3005229a');
    c.fillStyle=shade;c.fillRect(-50,-45,100,90);
  });
}
export function printSheets(){
  const petals=stock.map((_,i)=>printPetal(i));
  const face=stamp(128,128,c=>{
    for(const [x,y,r,col] of [[2,4,59,'#31172897'],[0,0,59,white],[-1,0,56,black],[1,1,52,'#ff6048'],[0,-1,50,'#ffdc59']]){
      c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=col;c.fill();
    }
    c.clip();screen(c,-.35,'#e6651f35',4.1);
    for(const side of [-1,1]){
      c.save();c.translate(side*31,17);
      c.beginPath();c.ellipse(0,0,12,8,side*.15,0,Math.PI*2);c.clip();
      c.fillStyle='#ff7367';c.fillRect(-15,-12,30,24);screen(c,.28,'#d72848',3.9);c.restore();
    }
  });
  return {petals,face};
}
