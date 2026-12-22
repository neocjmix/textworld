// Two fresh local browsers have time to meet without a prompt. Both
// stay still. A much later visitor can pick up the remaining line.
import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {chromium,devices,webkit} from 'playwright';
import {createTextworld} from '../server/index.js';
import {residentInk} from '../server/traces.js';

let offset=0;
const app=createTextworld({now:()=>Date.now()+offset,storagePath:':memory:',metricsEnabled:false,gmToken:'fixture',
  gmRandom:()=>Number(process.env.ROLL||.29)});
const {port}=await app.listen(0,'127.0.0.1'), w=app.world;
const browser=process.env.ENGINE==='webkit' ? await webkit.launch() :
  await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'});
const shots=process.env.SHOTS, errors=[];
const users=['가을','이슬','파랑'];
async function visit(i) {
  const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:i?390:320,height:i?844:667},
    deviceScaleFactor:2,permissions:['geolocation'],geolocation:{latitude:37.5665,longitude:126.978,accuracy:60},
    locale:'ko-KR',reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(name=>{
    sessionStorage.setItem('textworld-intro-seen','1');
    localStorage.setItem('textworld-profile',JSON.stringify({name,palette:['가을','이슬','파랑'].indexOf(name)*3+2}));
  },users[i]);
  await p.goto('http://127.0.0.1:'+port+'/');
  await p.waitForFunction(()=>window.textworld?.inspect().connected && textworld.inspect().cursor.x===3492);
  await p.waitForTimeout(250);
  return p;
}
async function snap(p,i) {
  if(!shots)return;
  await mkdir(shots,{recursive:true});
  await p.waitForTimeout(400);
  await p.screenshot({path:shots+'/52-meet-'+i+'.png',scale:process.env.ORIGINALS?'device':'css'});
}
const dot=p=>p.locator('.reply-dot:not([hidden])');
const view=p=>p.evaluate(()=>textworld.inspect().discovery.traces.find(t=>t.verse));
async function take(p){
  const r=await dot(p).boundingBox();
  assert.ok(r && r.y>10 && r.y+r.height<650);
  await p.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
  await p.locator('#input:focus').waitFor({timeout:1500});
  const {x,y}=await p.evaluate(()=>textworld.inspect().cursor);
  return w.getCell(x-2,y)?.text;
}
const waitLines=(p,n)=>p.waitForFunction(n=>textworld.inspect().discovery.traces.some(
  t=>t.verse && [...t.verse].filter(c=>c==='1').length===n && t.kite===(n===3)),n,{timeout:4200});
try {
  if (process.env.OLDER) {
    offset=-3_600_000;
    for (const [i,dy] of [-3,0].entries()) w.applyWrite({author:'old',x:3483,y:399+dy,
      epoch:w.epoch,text:['꽃 집 나무','나무 꽃 집'][i],id:'old:input:'+i});
    offset=0;
  }
  const a=await visit(0),b=await visit(1);
  const started=performance.now();
  const wait=ms=>a.waitForTimeout(ms);
  await a.waitForFunction(()=>textworld.inspect().peers.some(p=>p.name==='이슬'));
  if (!process.env.REALTIME) offset+=7000;
  await wait(process.env.REALTIME?10500:3550);
  assert.equal([...w.cells.values()].filter(residentInk).length,0,'let the two strangers speak on their own');
  await Promise.all([snap(a,'quiet'),snap(b,'quiet-b')]);
  if(!process.env.REALTIME)offset+=13200;
  try {
    await Promise.all([a,b].map(p=>dot(p).waitFor({timeout:process.env.REALTIME?14500:8500})));
  } catch(error) {
    console.log('elapsed after second arrival',Math.round(performance.now()-started+offset),
      'resident cells',[...w.cells.values()].filter(residentInk).length,'marks',await view(a),await view(b));
    await snap(a,'lost-a');await snap(b,'lost-b');
    throw error;
  }
  console.log('first openings after',Math.round(performance.now()-started+offset),'ms');
  await Promise.all([snap(a,'first'),snap(b,'second')]);
  const starts=[...w.cells.values()].filter(c=>residentInk(c) && c.text==='봇');
  assert.equal(starts.length,1);
  const title=starts[0];
  const word=[1,2,3].map(n=>w.getCell(title.x,title.y+n).text).join('');
  const answers={
    '소나기':['리가 들려','도 우산 없어','다리면 멎을까'],
    '밤바다':['하늘 보러 왔어','람이 차다','음에도 같이 오자'],
    '자전거':['꾸 멈추네','속력으로 가자','기서 기다릴게'],
    '손편지':['이 시려','의점에 갈까','금 갈게'],
  }[word];
  const pair=await Promise.all([take(a),take(b)]);
  console.log('initials',word,pair);
  assert.ok(answers && new Set(pair).size===2 && pair.every(c=>word.includes(c)));
  const say=async(p,initial)=>{
    await p.keyboard.insertText(answers[word.indexOf(initial)]);
    await p.waitForFunction(()=>!textworld.inspect().pending);
  };
  await Promise.all([say(a,pair[0]),say(b,pair[1])]);
  try {await Promise.all([waitLines(a,2),waitLines(b,2)]);}
  catch(error) {
    for (const [j,p] of [a,b].entries()) {
      await snap(p,'reply-'+j);
      console.log('after writing',j,JSON.stringify(await p.evaluate(()=>{
        const s=textworld.inspect();
        return {camera:s.camera,cursor:s.cursor,peers:s.peers.map(p=>[p.name,p.x,p.y]),
          text:s.cells.filter(c=>c.width).map(c=>c.text).join(''),marks:s.discovery.traces};
      })));
    }
    throw error;
  }
  await Promise.all([snap(a,'mine'),snap(b,'both')]);
  await a.close();await b.close();
  const c=await visit(2);
  await dot(c).waitFor({timeout:4800});
  await snap(c,'finding');
  const last=await take(c);
  assert.ok(word.includes(last) && !pair.includes(last));
  await say(c,last);
  await waitLines(c,3);
  await snap(c,'end');
  for(const [i,answer] of answers.entries()) {
    const line=Array.from({length:24},(_,n)=>w.getCell(title.x+n,title.y+i+1)?.text||'').join('');
    assert.equal(line,word[i]+answer);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS two quiet hands, one shared word, two distinct openings and a later third hand');
} finally {await browser.close();await app.close();}
