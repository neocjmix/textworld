// Local-only, bounded scene test, with three or four clean browser profiles.
// macOS with Vision Korean OCR, Swift and Chrome. SHOTS saves the frames
// and decisions. It never connects to the production world or reads its data.
import {chromium,devices} from 'playwright';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {buildAssets} from '../scripts/build-assets.mjs';
import {readAssetRelease} from '../server/asset-release.js';
import {createTextworld} from '../server/index.js';
import {chunkOf} from '../shared/regions.js';
import {gpsToCell} from '../shared/world.js';
import {TraceIndex} from '../server/traces.js';
import {read} from './sight/lens.mjs';
import {look} from './sight/eyes.mjs';
import {rightOfWord} from './sight/verse.mjs';
import {decide} from './sight/reader.mjs';

const sites={
  서울:[37.5665,126.978],부산:[35.1796,129.0756],강릉:[37.752,128.876],인천:[37.4563,126.7052],
  광주:[35.1595,126.8526],대전:[36.3504,127.3845],제주:[33.4996,126.5312],원주:[37.342,127.92],
  울산:[35.5395,129.3114],목포:[34.8118,126.3922],대구:[35.8714,128.6014],안동:[36.5684,128.7294],
  수원:[37.2635,127.0286],전주:[35.8242,127.148],창원:[35.2279,128.6818],청주:[36.6424,127.489],
};
const firstRoutes=[
  ['서울','부산','강릉','하늘은 무슨 색이야?'],
  ['강릉','인천','광주','파도'],
  ['광주','부산','서울','뭐 먹을까?'],
  ['대전','제주','원주','다음 역은…'],
  ['울산','인천','대전','안녕'],
  ['원주','목포','창원','같이 산책 갈래?'],
  ['안동','대구','전주','비 온다'],
  ['서울','수원','부산','여기 누구 있어요?'],
  ['전주','창원','제주','달빛'],
  ['청주','대전','인천','파도'],
  ['목포','원주','울산','비 온다'],
  ['제주','강릉','수원','다음 역은…'],
];
// Keep a second set out of the calibration pass. It changes both the
// handwriting pairings and which cities arrive first, second and third.
const checkRoutes=[
  ['창원','울산','부산','누구 있어요?'], ['인천','서울','수원','파도'],
  ['대전','안동','청주','하늘은 무슨 색이야?'], ['대구','강릉','원주','달빛'],
  ['부산','목포','광주','비 온다'], ['전주','청주','대전','안녕'],
  ['수원','대전','서울','같이 산책 갈래?'], ['청주','인천','전주','뭐 먹을까?'],
  ['원주','수원','안동','다음 역은…'], ['광주','제주','목포','파도'],
  ['서울','대구','부산','비 온다'], ['강릉','울산','대구','하늘은 무슨 색이야?'],
];
const charts={
  base:[],
  // Dimensions sampled from the public chart. No text or user data.
  december:[[3488,416,17,17],[3552,416,30,30]],
  // Version 1 stays in use on the stored map until its next reshape.
  epoch140:[[3488,416,17,17],[3552,416,30,30]],
  enlarged:[[3488,416,98,98]],
};
const chart=process.env.CHART||'base';
if(!Object.hasOwn(charts,chart))throw new Error('Expected base, epoch140, december or enlarged');
const check=process.env.ROUTES==='check';
const verse=process.env.SCENE==='verse';
const posts=[
  ['서울','서울','서울','서울','소나기'],
  ['대전','대전','대전','대전','자전거'],
  ['울산','울산','울산','울산','손편지'],
  ['부산','부산','부산','부산','밤바다'],
  ['창원','부산','울산','대구','밤바다'],
  ['인천','서울','수원','인천','여우비'],
  ['광주','목포','전주','광주','눈사람'],
  ['청주','대전','원주','청주','자전거'],
  ['대구','울산','안동','광주','여우비'],
  ['강릉','원주','수원','인천','소나기'],
  ['목포','광주','전주','제주','손편지'],
  ['원주','청주','대전','서울','눈사람'],
];
// The resident leaves a single prompt on otherwise blank paper. Location,
// reply shapes and widths change. The second and third visits still use
// only GPS, pixels, and a pre-registered short set of possible phrases.
const dawn=process.env.SCENE==='dawn';
const fortunate=['막차에 딱 한 자리','잠깐의 햇살','우산 하나 있어','따뜻한 국수'];
const dawnRoutes=checkRoutes.map(([a,b,c],i)=>[a,b,c,fortunate[i%fortunate.length]]);
const trials=verse ? posts : dawn ? dawnRoutes : check?checkRoutes:firstRoutes;
// The four devices rotate independently of any knowledge of the paper.
// These are fixed tasks, not representative survey respondents.
const configs=[
  ['소리',7,390,844],['보라',5,360,720],['윤',2,412,869],['산',9,375,667],
];
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=await mkdtemp(join(tmpdir(),'sight-'));
const executable=join(tmp,'read');
const frames=process.env.SHOTS || tmp;
const logs=[];
const align=!verse && !dawn && process.env.STRATEGY==='align', close=verse || dawn || process.env.STRATEGY==='look';
let browser;
async function swipe(dev,w,h,{angle,n}) {
  const dx=Math.cos(angle),dy=Math.sin(angle);
  const length=n===2?w*.31:Math.min(w*.66/Math.abs(dx),h*.52/Math.abs(dy),335);
  const pos=i=>({x:w*.48+dx*length*(.5-i/10),y:h*.52+dy*length*(.5-i/10),id:1});
  await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos(0)]});
  for(let i=1;i<=10;i++) {
    await new Promise(resolve=>setTimeout(resolve,18));
    await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pos(i)]});
  }
  // A short pull is deliberate. Lifting on the last moving frame can
  // fling the same line from one rim to the other in a single gesture.
  if(n===2) await new Promise(resolve=>setTimeout(resolve,110));
  await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
// Comparator for readers who already know to drag paper under a fixed
// typing point. This still uses only the dimensions in the screenshot.
async function alignWithCaret(dev,w,h,caret,choice) {
  const dx=choice.x-caret.x,dy=choice.y-caret.y;
  if(Math.hypot(dx,dy)<7) return;
  const pos=i=>({x:w*.49+dx*(.5-i/10),y:h*.51+dy*(.5-i/10),id:1});
  await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos(0)]});
  for(let i=1;i<=10;i++) {
    await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pos(i)]});
  }
  await new Promise(resolve=>setTimeout(resolve,114));
  await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
function follow(view) {
  const choice=decide(view);
  return choice.action==='sweep' ? choice : {action:view.rings?.length?'unread':'lost'};
}
async function visit(url,glass,city,config,prefix,opening) {
  const [name,palette,w,h]=config;
  const size={width:w,height:h};
  const [latitude,longitude]=sites[city];
  const p=await browser.newPage({...devices['Pixel 7'],viewport:size,screen:size,deviceScaleFactor:2,
    locale:'ko-KR',permissions:['geolocation'],geolocation:{latitude,longitude,accuracy:40}});
  const report={city,name,w,h,align,close,steps:[],errors:[]};
  p.on('pageerror',e=>report.errors.push(e.message));
  const take=async step=>{
    const path=join(frames,prefix+'-'+step+'.png');
    const data=await p.screenshot({path});
    const view=await glass.evaluate(look,{png:data.toString('base64'),w,h,close});
    return read(executable,path,view,join(tmp,'rows.png'));
  };
  try {
    const dev=await p.context().newCDPSession(p);
    await p.addInitScript(profile=>localStorage.setItem('textworld-profile',JSON.stringify(profile)),{name,palette});
    await p.goto(url);
    await p.waitForTimeout(2170);
    for(let i=0;i<=4;i++) {
      const view=await take(i);
      const {caret,pitch,lines}=view;
      const choice=opening?(caret?{action:'open',x:Math.round(caret.x),y:Math.round(caret.y),text:opening}
        :{action:'no caret'}):verse ? rightOfWord(view) || follow(view) : decide(view,dawn);
      report.steps.push({caret,pitch,lines,choice,letters:view.letters,rings:view.rings});
      if(choice.action==='sweep' && i<4) {
        await swipe(dev,w,h,choice);
        await p.waitForTimeout(1160);
      } else if(choice.text) {
        if(align && !opening) {
          if (!caret) { report.reason='no visible caret'; break; }
          await alignWithCaret(dev,w,h,caret,choice);
          await p.waitForTimeout(610);
          await p.touchscreen.tap(Math.round(caret.x),Math.round(caret.y));
        } else await p.touchscreen.tap(choice.x,choice.y);
        await p.waitForTimeout(130);
        if (verse && opening) for (const [k,s] of [...opening].entries()) {
          if (k) await p.keyboard.press('Enter');
          await p.keyboard.insertText(s);
        } else await p.keyboard.insertText(choice.text);
        await p.waitForTimeout(1350);
        report.wrote=choice.text;
        await p.screenshot({path:join(frames,prefix+'-after.png')});
        break;
      } else break;
    }
  } finally {await p.close();}
  return report;
}
// Only after every browser closes. Nothing from this function enters a visit.
function judge(world,visits) {
  const groups=new Map(),chunks=new Set();
  for(const c of world.cells.values()) {
    if(!c.width || dawn && c.author==='automatic')continue;
    chunks.add(chunkOf(c.x,c.y,world.width));
    if(!groups.has(c.author))groups.set(c.author,[]);
    groups.get(c.author).push(c);
  }
  const rows=[...groups.values()].map(cells=>{
    cells.sort((a,b)=>a.x-b.x);
    return {x:cells[0].x,y:cells[0].y,version:Math.min(...cells.map(c=>c.version)),text:cells.map(c=>c.text).join('')};
  }).sort((a,b)=>a.version-b.version);
  const trace=new TraceIndex(world).sample(new Set())?.({peer:{id:'reader',x:0,y:0},horizon:true},chunks,true);
  const retained=visits.map((v,i)=>!!v.wrote && rows[i]?.text===v.wrote);
  const aligned=retained.map((yes,i)=>yes && Math.abs(rows[i].x-rows[0].x)<=3 && rows[i].y===rows[0].y+i);
  return {rows,retained,aligned,flower:!!trace?.[2]?.some(t=>t[1]===1),links:trace?.[3]?.length||0};
}
async function trial(staticRelease,glass,index) {
  const app=createTextworld({storagePath:':memory:',gmToken:'',staticRelease,metricsEnabled:false});
  try {
    if(charts[chart].length) {
      app.world.geography=charts[chart].map(r=>r.slice());
      if(chart==='epoch140') app.world.projection=1;
      const extra=app.world.geography.reduce((n,r)=>n+r[2],0);
      app.world.resize(4096+extra,2048+extra,[]);
    }
    if(dawn) {
      const {world}=app;
      const p=gpsToCell(...sites[trials[index][0]],world);
      world.weathering.automaticAuthors.add('automatic');
      world.applyWrite({author:'automatic',id:'automatic:invitation:dawn',text:'봇·오늘의 행운은…',
        x:p.x-[3,8,3][Math.floor(index/4)],y:p.y-(index>=8?2:1),epoch:world.epoch});
    }
    const url='http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/';
    const visits=[];
    for(let i=0;i<(verse?4:3);i++) {
      const v=await visit(url,glass,trials[index][i],configs[(i+index)%4],index+'-'+'abcd'[i],i===0?trials[index].at(-1):null);
      visits.push(v);
      if(!v.wrote && (!verse || !i))break;
    }
    if (verse) {
      const w=app.world;
      const cells=[...w.cells.values()].filter(c=>c.width && c.text?.trim());
      const anchor=cells.sort((a,b)=>a.version-b.version)[0];
      if (!anchor) throw new Error('The first browser did not leave a word on this sheet');
      const words=trials[index].at(-1);
      const rows=[...words].map((_,i)=>Array.from({length:32},(_,j)=>w.getCell(anchor.x+j,anchor.y+i)?.text||'').join(''));
      const attempts=visits.slice(1).map(v=>v.steps.at(-1).choice);
      const held=attempts.map(m=>m.initial && rows.includes(m.initial+m.text) || false);
      const done=new Set(attempts.flatMap((m,i)=>held[i]?[m.initial]:[])).size===3;
      logs.push({index,chart,projection:w.projection,visits,rows,held,done});
      console.log(index,words,visits.map(v=>v.steps.map(s=>s.choice.initial||s.choice.action).join('/')).join('|'),held.map(Number).join(''),rows.join(' / '));
      if(process.env.SHOTS)await writeFile(join(frames,'verse.json'),JSON.stringify(logs,null,2));
      for(const v of visits) if(v.errors.length)throw new Error(v.errors.join(' '));
      return;
    }
    const result=judge(app.world,visits);
    logs.push({index,chart,projection:app.world.projection,check,dawn,visits,...result});
    console.log(index,trials[index].join(' '),visits.map(v=>
      v.steps.map(s=>s.choice.text || (s.choice.n?'↔'+s.choice.n:s.choice.action)).join('/')).join(' | '),
      result.retained.join(','),result.flower?'✳':'·',result.links);
    if(process.env.SHOTS)await writeFile(join(frames,'sight.json'),JSON.stringify(logs,null,2));
    for(const v of visits) if(v.errors.length)throw new Error(v.errors.join(' '));
  } finally {await app.close();}
}
try {
  await mkdir(frames,{recursive:true});
  execFileSync('swiftc',['-O',join(root,'experiments/sight/read.swift'),'-o',executable]);
  const dir=join(tmp,'assets');
  await buildAssets(root,dir);
  const staticRelease=await readAssetRelease(root,dir);
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
  const glass=await browser.newPage();
  for(let i=0;i<trials.length;i++){
    if(process.env.SITES && !process.env.SITES.split(',').includes(String(i)))continue;
    await trial(staticRelease,glass,i);
  }
  if(verse)console.log('joined',logs.reduce((n,r)=>n+r.held.filter(Boolean).length,0),'/',logs.length*3,'finished',logs.filter(r=>r.done).length);
  else console.log('aligned',...[1,2,3].map(n=>logs.filter(r=>r.aligned.length>=n && r.aligned.slice(0,n).every(Boolean)).length),
    'bloom',logs.filter(r=>r.flower).length,'/',logs.length);
} finally {
  await browser?.close();
  await rm(tmp,{recursive:true,force:true});
}
