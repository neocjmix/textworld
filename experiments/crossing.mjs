// Both independent hands follow the currently painted bearing. The judge
// can see positions for scoring. It gives none of those numbers to the hands.
// Each trial runs against a disposable loopback world without a resident.
import {chromium,devices} from 'playwright';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {buildAssets} from '../scripts/build-assets.mjs';
import {readAssetRelease} from '../server/asset-release.js';
import {createTextworld} from '../server/index.js';
import {cellChart} from '../shared/geography.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const dist=await mkdtemp(join(tmpdir(),'crossing-'));
await buildAssets(root,dist);
const staticRelease=await readAssetRelease(root,dist);
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const out=process.env.SHOTS;
if(out) await mkdir(out,{recursive:true});
const cases=[
  [24,0],[33,0],[48,1],[68,3],[16,17],[0,25],[0,53],[0,74],[31,-23],[47,34],[23,-49],[68,59],
];
const sizes=[[390,844],[360,720],[412,869],[375,667]];
const wait=ms=>new Promise(done=>setTimeout(done,ms));
const results=[];
const modes=(process.env.MODES||'same,stagger').split(',');
const position=(x,y,w)=>{
  const p=cellChart(x,y,w);
  return {longitude:360*p.x/4096-180,latitude:Math.asin(1-p.y/1024)*180/Math.PI,accuracy:35};
};
async function take(p,name) {
  if(out && process.env.PHOTOS) await p.screenshot({path:out+'/'+name+'.png',scale:'css'});
}
async function step({p,dev},{pace,delay,width,height,scale,react,short}) {
  await wait(delay);
  const cue=await p.evaluate(()=>{
    const arrow=document.querySelector('.bearing:not([hidden]) i');
    if(!arrow) return;
    const t=new DOMMatrix(getComputedStyle(arrow).transform);
    return {x:t.a,y:t.b,scale:new DOMMatrix(getComputedStyle(arrow.previousElementSibling).transform).a};
  });
  if(!cue)return;
  const {x,y}=cue;
  const length=scale*(short && cue.scale>1.22?.45:1)*Math.min(width*.66/Math.abs(x),height*.52/Math.abs(y),335);
  const at=t=>({x:width*.48+x*length*(.5-t),y:height*.52+y*length*(.5-t),id:1});
  const event=(type,t)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:t==null?[]:[at(t)]});
  await event('touchStart',0);
  let stopped=false;
  for(let j=1;j<=10;j++){
    if(pace) await wait(pace);
    await event('touchMove',j/10);
    if (react && j>=3 && await p.evaluate(()=>!document.querySelector('.bearing:not([hidden])'))) {
      stopped=true;break;
    }
  }
  if(stopped || !pace)await wait(120);
  await event('touchEnd');
  return {angle:Math.round(Math.atan2(y,x)*180/Math.PI),stopped};
}
async function visible({p}) {
  return p.evaluate(()=>{
    const s=window.textworld.inspect();
    const other=s.peers.find(q=>q.id!==s.selfId);
    const x=other && (other.x+.5-s.camera.x)*9*s.zoom, y=other && (other.y+.5-s.camera.y)*26*s.zoom;
    const inside=!!other && x>2 && x<innerWidth-2 && y>5 && y<innerHeight-5;
    const clear=inside && document.elementFromPoint(x,y)?.id==='field';
    return {here:[s.cursor.x,s.cursor.y],inside,clear,angles:s.discovery.people.length};
  });
}
async function trial(i,mode) {
  const app=createTextworld({storagePath:':memory:',metricsEnabled:false,staticRelease,gmToken:''});
  const url='http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/';
  const [dx,dy]=cases[i],errors=[];
  const hands=await Promise.all([0,1].map(async side=>{
    const [width,height]=sizes[(i+(mode==='same'?0:side+1))%sizes.length];
    const geolocation=position(Math.round(3501+(side-.5)*dx),Math.round(425+(side-.5)*dy),app.world);
    assert.ok(geolocation.latitude>33 && geolocation.latitude<38.7 && geolocation.longitude>124.5 && geolocation.longitude<131);
    const p=await browser.newPage({...devices['Pixel 7'],locale:'ko-KR',viewport:{width,height},screen:{width,height},
      deviceScaleFactor:2,permissions:['geolocation'],geolocation,reducedMotion:mode==='same'?'reduce':'no-preference'});
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(side=>{
      sessionStorage.setItem('textworld-intro-seen','1');
      localStorage.setItem('textworld-profile',JSON.stringify({name:side?'바다':'여름',palette:side?5:7}));
    },side);
    await p.goto(url);
    await p.waitForFunction(()=>window.textworld?.inspect().connected && window.textworld.inspect().cursor.x>3400);
    const options={width,height,pace:mode==='same'?0:side?14:22,delay:mode==='same'?0:side?165:0,
      scale:mode==='same'?1:side?.88:1.03,react:mode==='react',short:mode==='short'};
    return {p,dev:await p.context().newCDPSession(p),options};
  }));
  try{
    const path=[];
    let moves=0;
    await wait(1100);
    for(;moves<=4;moves++){
      const pair=await Promise.all(hands.map(visible));
      const row={pair,seen:pair.every(a=>a.inside),clear:pair.every(a=>a.clear)};
      path.push(row);
      if(row.clear || moves===0 || moves===4) await Promise.all(hands.map(({p},j)=>take(p,mode+'-'+i+'-'+moves+'-'+j)));
      if(row.clear || moves===4)break;
      row.attempts=await Promise.all(hands.map(h=>step(h,h.options)));
      await Promise.all(hands.map(h=>h.p.waitForFunction(()=>{
        const s=window.textworld.inspect();return !s.cameraActive && !s.motionActive && !s.cursorActive && !s.pending;
      })));
      await wait(960);
    }
    assert.deepEqual(errors,[]);
    const clear=path.at(-1).clear;
    results.push({i,mode,dx,dy,moves,clear,path});
    console.log(mode,i,clear?'met':'miss',moves,path.map(p=>p.pair[1].here.map((q,k)=>q-p.pair[0].here[k]).join(',')).join(' → '));
    if(out) await writeFile(out+'/encounter.json',JSON.stringify(results,null,2));
  } finally {
    for (const h of hands) await h.p.close();
    await app.close();
  }
}
try {
  for(const mode of modes) for(let i=0;i<cases.length;i++) {
    if(process.env.SITES && !process.env.SITES.split(',').includes(String(i)))continue;
    await trial(i,mode);
  }
  for(const mode of modes){
    const rows=results.filter(r=>r.mode===mode);
    console.log(mode,'both by 0…4',...[0,1,2,3,4].map(n=>rows.filter(r=>r.clear&&r.moves<=n).length),'/',rows.length);
  }
}finally {await browser.close();await rm(dist,{recursive:true,force:true});}
