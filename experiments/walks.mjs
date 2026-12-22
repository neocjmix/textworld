// A mechanical reachability experiment, never a conversion or preference
// survey. Each run opens a clean map and two (or one) mobile browsers only on
// loopback. The driver knows which way an on-screen arrow points. The judge
// can inspect the projected ink, but never gives its location to the driver.
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildAssets} from '../scripts/build-assets.mjs';
import {readAssetRelease} from '../server/asset-release.js';
import {createTextworld} from '../server/index.js';
import {gpsToCell,writePlan} from '../shared/world.js';
import {project} from '../public/paper-projection.js';

const sites=[
 ['서울',37.5663,126.978,38,0],
 ['대구',35.8714,128.6014,-48,4],
 ['전주',35.8242,127.148,2,23],
 ['부산',35.1587,129.1604,61,-5],
 ['울산',35.5395,129.3114,29,-26],
 ['청주',36.6424,127.489,-53,21],
 ['창원',35.2279,128.6818,-10,32],
 ['대전',36.3504,127.3845,69,12],
 ['인천',37.4563,126.7052,35,25],
 ['광주',35.1595,126.8526,-64,-19],
 ['수원',37.2635,127.0286,-42,36],
 ['강릉',37.752,128.876,74,-3],
];
// A second fixed set near the old three-chunk cut. Include positions
// deliberately too far away. These should stay past the local horizon.
if(process.env.FRINGE==='1'){
  const distances=[[96,3],[4,-52],[21,54],[32,-57],[4,45],[-94,-23],[107,15],
    [-89,-35],[-4,59],[105,28],[160,68],[6,87]];
  for(const [i,[dx,dy]] of distances.entries()) sites[i].splice(3,2,dx,dy);
}
const sizes=[[390,844],[360,720],[412,869],[375,667]];
const phrase='하늘은 무슨 색이야?';
const shots=process.env.SHOTS;
const glide=process.env.GESTURE==='glide';
const root=fileURLToPath(new URL('..',import.meta.url));
const directory=await mkdtemp(join(tmpdir(),'walks-assets-'));
await buildAssets(root,directory);
const staticRelease=await readAssetRelease(root,directory);
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const results=[];
const modes=(process.env.SCENES||'person,question').split(',');
const angles=async p=>p.evaluate(followCut=>{
 const peers=[...document.querySelectorAll('.bearing:not([hidden]) i')];
 const question=document.querySelector('.trace-mark.edge path:last-child');
 // CSS and SVG point east at zero.
 const rotation=el=>{
   const t=new DOMMatrix(getComputedStyle(el).transform);
   return Math.atan2(t.b,t.a);
 };
 // Two dots, shorter than a long-range three-dot cue, call for a short
 // pull in the strategy that also follows cut-off words.
 const short=followCut && question && question.previousElementSibling.getTotalLength()<.75;
 return [...peers.map(el=>({kind:'person',angle:rotation(el)})),...(question?[{kind:short?'cut':'question',angle:rotation(question)}]:[])];
},process.env.FOLLOW_CUT==='1');
// Optional second strategy. If a row has ink at one glass edge and a few
// readable characters leading to it, try a shorter pull towards the cut.
// No membership, word, coordinates or authorship outside the glass is tested.
const cutoff=async p=>p.evaluate(()=>{
  const {camera,zoom,localCells}=window.textworld.inspect();
  const size=document.querySelector('#viewport').getBoundingClientRect();
  const rows=new Map(), unit=9*zoom;
  for(const c of localCells){
    if (!c.width || !c.text?.trim()) continue;
    const x=(c.x-camera.x+c.width*.5)*unit,y=(c.y-camera.y+.5)*26*zoom;
    if (x<0 || x>=size.width || y<0 || y>=size.height) continue;
    const row=rows.get(y)||[];row.push(x);rows.set(y,row);
  }
  for(const row of [...rows.values()].sort((a,b)=>b.length-a.length)){
    if(row.length<2)continue;
    if(Math.min(...row)<unit*2.4)return {kind:'cut',angle:Math.PI};
    if(Math.max(...row)>size.width-unit*2.4)return {kind:'cut',angle:0};
  }
});
async function swipe(dev,{width,height},angle,short=false){
  const dx=Math.cos(angle),dy=Math.sin(angle);
  const length=short?width*.31:Math.min(width*.66/Math.abs(dx),height*.52/Math.abs(dy),335);
  const pos=n=>({x:width*.48+dx*length*(.5-n/10),y:height*.52+dy*length*(.5-n/10),id:1});
  await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos(0)]});
  for(let n=1;n<=10;n++) {
    if(glide) await new Promise(resolve=>setTimeout(resolve,18));
    await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pos(n)]});
  }
  await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
const judge=async (p,mode,endpoints,size)=>{
  const state=await p.evaluate(()=>{const {camera,zoom,world,peers,selfId,localCells,discovery,cursor}=window.textworld.inspect();
    return {world,camera,zoom,peers:peers.filter(c=>c.id!==selfId),localCells,discovery,cursor};});
  const d={width:9*state.zoom,height:26*state.zoom};
  const locate=point=>project(point,state.world,state.camera,d,size);
  const seen=mode==='person'?state.peers.some(c=>locate(c).inside):
    endpoints.every(pt=>locate(pt).inside && state.localCells.some(c=>c.x===pt.x&&c.y===pt.y&&c.text===pt.text));
  const part=mode!=='person'&&endpoints.some(c=>locate(c).inside);
  return {seen,part,here:state.cursor,ink:state.localCells.length};
};
async function measure(index,mode) {
  const [city,latitude,longitude,dx,dy]=sites[index];
  const [width,height]=sizes[index%sizes.length];
  const size={width,height};
  const app=createTextworld({storagePath:':memory:',gmToken:'',staticRelease,metricsEnabled:false});
  const w=app.world, origin=gpsToCell(latitude,longitude,w);
  const x=origin.x+dx, y=origin.y+dy;
  const put=(author,x,y,text)=>w.applyWrite({epoch:w.epoch,x,y,text,author,id:author+':input:'+(w.seq+1)});
  const url='http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/';
  const pages=[],errors=[];
  const enter=async(hash='')=>{
    const p=await browser.newPage({...devices['Pixel 7'],viewport:size,screen:size,deviceScaleFactor:2,locale:'ko-KR',
      permissions:['geolocation'],geolocation:{latitude,longitude,accuracy:45},reducedMotion:glide?'no-preference':'reduce'});
    pages.push(p);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.text().includes('things unavailable'))errors.push(m.text());});
    await p.goto(url+hash);
    await p.waitForFunction(()=>window.textworld?.inspect().connected && document.querySelector('#intro').hidden);
    return p;
  };
  try {
    if(mode==='busy') {
      put('older',origin.x-18,origin.y+5,'꽃 나무 달 집 강아지');
      put('older',origin.x+8,origin.y-8,'사과 사과 나무');
    }
    const lines=mode==='poem' ? ['발끝에','참 작은','여름이 닿았다'] :
      mode==='chain' ? ['파도','도시'] :
      mode==='open' ? [['안녕','여기 누구 없나','여기까지 왔다','파도','누구 있어요','치킨 먹고 싶다','ㅎㅎ','오늘 날씨 좋다','ㅎㅇ','불 켜진 집','반가워','엽서 한 장'][index]] :
      mode==='motif' ? ['나무 꽃 집'] : [phrase];
    if(mode==='person') {
      const person=await enter('#x='+x+'&y='+y);
      await person.waitForFunction(x=>window.textworld.inspect().cursor.x===x,x);
    } else lines.forEach((line,i)=>put('writer-'+i,x,y+i,line));
    const ends=lines.flatMap((line,i)=>writePlan(line,x,y+i,w).cells.filter(c=>c.width && c.text.trim()));
    const p=await enter(), dev=await p.context().newCDPSession(p);
    await p.waitForFunction(pt=>{const c=window.textworld.inspect().cursor;return c.x===pt.x&&c.y===pt.y;},origin);
    if(mode==='busy') {
      await p.waitForFunction(()=>window.textworld.inspect().thingSprites>=3,null,{timeout:10000});
      await p.waitForFunction(()=>{
        const canvas=document.querySelector('#things');
        const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        let covered=0;
        for(let i=3;i<rgba.length;i+=4) if(rgba[i]>25 && ++covered>=100) return true;
        return false;
      },null,{timeout:6000});
    }
    const path=[];
    let result='budget';
    for(let step=0;step<=4;step++){
      await p.waitForTimeout(1080);
      if(glide) await p.waitForFunction(()=>{const a=window.textworld.inspect();return !a.motionActive && !a.cameraActive;});
      let view=await judge(p,mode,ends,size);
      const signal=(await angles(p))[0] || (process.env.FOLLOW_CUT==='1' ? await cutoff(p):null);
      const a=signal?.angle;
      path.push({...view,signal:signal?.kind||null,angle:a==null?null:Math.round(a*180/Math.PI)});
      if(shots && (process.env.PHOTOS || (!view.seen && !signal))) await p.screenshot({path:shots+'/'+mode+'-'+index+'-'+step+'.png',scale:'css'});
      if(view.seen){ result='seen'; break; }
      if(!signal){ result=view.part?'fragment':'lost'; break; }
      if(step<4) await swipe(dev,size,a,signal.kind==='cut');
    }
    assert.deepEqual(errors,[]);
    const row={index,mode,city,dx,dy,size,result,glide,sweeps:path.length-1,path};
    console.log(mode,city,result,row.sweeps,path.map(s=>s.angle??'·').join('/'));
    results.push(row);
    if(shots)await writeFile(shots+'/reach.json',JSON.stringify(results,null,2));
  } finally {
    for(const p of pages) await p.close();
    await app.close();
  }
}
try {
  if(shots)await mkdir(shots,{recursive:true});
  for(const mode of modes) for(let i=0;i<sites.length;i++) {
    if(process.env.SITES && !process.env.SITES.split(',').includes(String(i)))continue;
    await measure(i,mode);
  }
  for(const mode of modes){
    const a=results.filter(r=>r.mode===mode);
    console.log(mode,'seen by 0…4 sweeps',...[0,1,2,3,4].map(n=>a.filter(r=>r.result==='seen'&&r.sweeps<=n).length),'/',a.length);
  }
} finally {await browser.close();await rm(directory,{recursive:true,force:true});}
