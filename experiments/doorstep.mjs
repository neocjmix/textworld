// Enter without deep links or shared storage. Only use the first offered row,
// one tap and Korean input. Storage is local and disposable. The text and
// timing are scripted, so this measures opportunity, not willingness to reply.
import assert from 'node:assert/strict';
import {chromium,devices,webkit} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {createTextworld} from '../server/index.js';
import {gpsToCell,writePlan,wrap} from '../shared/world.js';

const cases=[
  ['서울',37.5665,126.978,'live',['비 오면 어쩌지?','우산은 하나','조금 붙어 걸을까','두 발짝만 더']],
  ['부산',35.1796,129.0756,'later',['너는 바다에','나는 모래에','발자국 두 개','파도 하나']],
  ['원주',37.3422,127.9202,'near',['문 열었어요?','들어와요','차 한 잔 할래요?','네']],
  ['전주',35.8242,127.148,'near-later',['한옥 처마에','걸린 달은','떼어다가','너를 줄게']],
  ['인천',37.4563,126.7052,'silence',['막차 탔어?','탔어','창밖 좀 봐','달이 따라와']],
  ['청주',36.6424,127.489,'sidestreet',['몇 시야?','우리 동네는','밤이 오기 삼 분 전','불을 켜자']],
];
const glass=[[390,844],[360,720],[375,667],[412,869]];
const wk=process.env.ENGINE==='webkit', save=process.env.SHOTS, print=process.env.PRINT==='1';
const browser=wk?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const rows=[];
const errors=[];
async function street(index) {
  const [name,lat,lon,mode,lines]=cases[index];
  const app=createTextworld({storagePath:':memory:',metricsEnabled:false,gmToken:''});
  const w=app.world;
  const url='http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/';
  const visitors=[],ink=[],landed=[],seen=[];
  const home=gpsToCell(lat,lon,w);
  async function enter(i) {
    const [width,height]=glass[(i+index)%glass.length];
    const latitude=lat+(mode==='sidestreet'?[0,.041,.073,-.037,0][i]:0);
    const longitude=lon+(mode.startsWith('near')?[0,.115,-.071,.054,0][i]:0);
    const p=await browser.newPage({...devices[wk?'iPhone 13':'Pixel 7'],viewport:{width,height},screen:{width,height},deviceScaleFactor:print?3:2,
      geolocation:{latitude,longitude,accuracy:30},permissions:['geolocation'],locale:'ko-KR',timezoneId:'Asia/Seoul'});
    p.on('pageerror',e=>errors.push(e.message));visitors.push(p);
    // For a visual comparison only, hold the five palette ids constant
    // across builds. No view, previous paper, URL or input is preloaded.
    if(print)await p.addInitScript(profile=>localStorage.setItem('textworld-profile',JSON.stringify(profile)),
      {name:'여행자 '+(i+1),palette:[6,2,7,10,8][i]});
    await p.goto(url);
    await p.waitForFunction(q=>{const s=window.textworld?.inspect();return s?.connected &&
      document.querySelector('#intro').hidden && !s.cameraActive && !s.pending && s.cursor.x===q.x &&
      Math.abs(s.cursor.y-q.y)<=4;},gpsToCell(latitude,longitude,w),{timeout:8000});
    await p.waitForTimeout(250);
    const {x,y}=await p.evaluate(()=>window.textworld.inspect().cursor);
    landed.push([x-home.x,y-home.y]);
    return {p,width,height,x,y};
  }
  async function sample(p,i) {
    await p.waitForTimeout(1120);
    const marks=await p.evaluate(()=>window.textworld.inspect().discovery.traces);
    seen.push(marks.map(m=>m.flower?'flower':m.lines===2?'leaves':m.lines?'bud':m.paired?'pair':'open'));
    if(save)await p.screenshot({path:save+'/arrival-'+index+'-'+i+'.png',scale:print?'device':'css'});
  }
  try {
    const start=performance.now();
    const waiting=[];
    if(mode==='silence') for(let i=0;i<lines.length;i++) waiting.push(await enter(i));
    for(let i=0;i<lines.length;i++) {
      const {p,x,y,width,height}=waiting[i]||await enter(i);
      await p.touchscreen.tap(width*.48,height*.44);
      await p.keyboard.insertText(lines[i]);
      await p.waitForFunction(()=>{const s=window.textworld.inspect();return !s.pending&&!s.cameraActive;});
      const cells=writePlan(lines[i],x,y,w).cells;
      ink.push({cells,author:await p.evaluate(()=>window.textworld.inspect().selfId)});
      await sample(p,i);
      if(mode.endsWith('later')) await p.close();
    }
    for(const p of visitors) if(!p.isClosed())await p.close();
    const {p}=await enter(4);
    await sample(p,4);
    const intact=ink.filter(({cells,author})=>cells.every(c=>{
      const g=w.getCell(wrap(c.x,w.width),wrap(c.y,w.height));
      return g && g.text===c.text && g.width===(c.width??1) && g.author===author && (g.leadX??null)===(c.leadX??null);
    })).length;
    const order=landed.slice(0,4).every(([,y],i)=>!i || y===landed[i-1][1]+1);
    const flower=seen.at(-1).includes('flower');
    const run={name,mode,landed,seen,intact,order,flower,ms:Math.round(performance.now()-start)};
    rows.push(run);console.log(JSON.stringify(run));
    if(save)await writeFile(save+'/doorstep.json',JSON.stringify(rows,null,2));
    if(process.env.REQUIRE_FLOW) assert.equal(intact,4);
    if(process.env.REQUIRE_FLOW && index<4)assert.ok(order&&flower);
    if(process.env.REQUIRE_FLOW && (index===1||index===3))assert.ok(seen[1].includes('leaves'));
  } finally {
    for(const p of visitors) if(!p.isClosed())await p.close();
    await app.close();
  }
}
try {
  if(save)await mkdir(save,{recursive:true});
  for (let i=0;i<cases.length;i++) if(!print || i===3)await street(i);
  assert.deepEqual(errors,[]);
  console.log('ordered',rows.filter(s=>s.order).length,'flower',rows.filter(s=>s.flower).length,'of',rows.length);
} finally {await browser.close();}
