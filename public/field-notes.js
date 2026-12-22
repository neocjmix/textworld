// This read-only diagram uses the same map projection and the discrete output
// of the accelerated engine run. It has no world connection or visitor data.
import { placeDrawing } from './place-art.js';
import { showComparison } from './field-stress.js';
import { CHART, geography } from '../shared/geography.js';
import { gpsToCell } from '../shared/world.js';
import { coastlines } from './field-coasts.js';
import { run } from './field-timeline.js';

const $ = id=>document.getElementById(id);
const stages=[
  ['출발','서울에서 부산까지 42.44칸이다. 한반도와 서유럽의 두 기준 구역은 각각 64칸 × 64칸에서 출발했다.'],
  ['글이 몰린 첫 2분','네 사람이 한반도 구역에 한글로 896칸을 채웠다. 잠깐 붐볐을 때 지도가 흔들리지 않도록 3분을 기다린다.'],
  ['한반도가 커지다','글은 같은 크기로 읽히고 주변에 새 여백이 생겼다. 같은 두 도시 사이를 가려면 이제 처음보다 약 2.5배 많은 칸을 지나야 한다.'],
  ['서유럽도 커지다','서유럽에도 같은 양의 글을 놓았다. 한반도에 더한 '+run.snapshots[2].korea+'칸은 그대로다. 다른 곳에 필요한 만큼 세계의 둘레가 늘어났다.'],
  ['하루가 되기 전','한반도 구역에서 글을 치운 지 23시간이 지났다. 유예 기간에 들어간 이곳도, 여전히 글이 가득한 서유럽도 줄어들지 않았다.'],
  ['돌아온 글','하루를 채우기 직전 한반도에 글이 다시 모였다. 앞서 조용했던 23시간은 여기서 잊는다.'],
  ['다시 빈 지 하루','한반도에서 두 번째로 글을 치우고 온전히 24시간을 기다렸다. 이제부터 조금씩 빈칸을 돌려준다.'],
  ['사흘에 걸쳐 절반으로','유예가 끝난 뒤 72시간이 더 지났다. 한반도에 더한 '+run.snapshots[2].korea+'칸 중 '+run.snapshots[7].korea+'칸이 남았다. 글이 머무는 서유럽은 그대로다.'],
  ['한반도만 원래 크기로','한반도에 더한 칸은 모두 돌아갔다. 서유럽이 넓어진 영향으로 세계 전체는 처음보다 조금 크다. 여기서 서유럽도 비운다.'],
  ['한 바퀴 돌아서','두 구역의 추가분을 모두 거뒀다. 멀리 머문 독자의 커서, 지도의 양끝을 가로지르는 한글과 도시 간 거리가 처음 자리로 돌아왔다.']
];
const chapters=[
  ['01-bearings','오른쪽 두 명, 위쪽 한 명을 가리키는 작은 표시','오른쪽 숫자 2는 같은 방향에 있는 두 커서다. 이 장면에서는 한 번에 270px씩 두 번 밀어 60칸을 갔다.'],
  ['02b-open','윗줄에 적힌 지금 어디로 가요와 열린 괄호','두 사람을 발견한 뒤 짧게 한 번 더 밀었다. 오른쪽에 걸려 있던 질문의 끝이 보였다.'],
  ['02c-answer','지금 어디로 가요 아래 다른 색으로 쓴 바다가 보이는 쪽으로','첫 문장 바로 아래에 다른 사람이 글을 썼다. 두 가지 색으로 이어진 괄호가 줄 사이에 남았다.'],
  ['02d-return','두 사람이 자리를 옮긴 뒤에도 남은 두 줄','쓰던 두 사람은 다른 곳으로 갔다. 돌아온 독자의 화면에는 두 줄과 그 사이의 흔적이 여전히 남았다.'],
  ['10-landing','다음 역은 아래에 달맞이역이라고 쓰인 지도','별도 실험이다. 도착한 곳의 첫 줄이 차 있었다. 자리 확인 응답이 늦는 사이에 쓴 달맞이역이 바로 아래 한 번만 남았다.'],
  ['02a-cut','화면 오른쪽에 일부만 보이는 질문','두 번 밀자 “지금 어디로 가”까지 보였다. 파란 막대 옆 작은 화살표는 화면 밖에 있는 사람을 가리킨다. 글 옆의 방향 표시는 사라졌다.']
];
const panels=[
  {el:$('k-map'),x:3500,y:416,color:'#087962',light:'#bfe2d5',cities:[['서울',37.5665,126.978,-1],['부산',35.1796,129.0756,-1]]},
  {el:$('e-map'),x:2080,y:274,color:'#b04662',light:'#f2ced4',cities:[['파리',48.8566,2.3522,1],['리옹',45.764,4.8357,-1]]}
];
const world=(k,e)=>({width:CHART.width+k+e,height:CHART.height+k+e,
  geography:[[3488,416,k,k],[2080,288,e,e]].filter(a=>a[2])});
const original=geography(world(0,0));
function paint(panel,index,map,w) {
  const {el,color,cities}=panel;
  const width=el.clientWidth, height=el.clientHeight,ratio=Math.min(devicePixelRatio||1,3);
  if (!width || !height) return;
  if (el.width!==Math.round(width*ratio) || el.height!==Math.round(height*ratio)) {
    el.width=Math.round(width*ratio);el.height=Math.round(height*ratio);
  }
  const g=el.getContext('2d');
  g.setTransform(ratio,0,0,ratio,0,0);
  g.clearRect(0,0,width,height);
  const s=Math.min(width/188,height/203);
  const cx=width/2,cy=height/2;
  const center=map.forward(panel.x,panel.y);
  function shore(model) {
    const outline=new Path2D();
    const c=model.forward(panel.x,panel.y);
    for (const ring of coastlines[index]) {
      for (let i=0;i<ring.length;i+=2) {
        const q=model.forward(ring[i]*.1,ring[i+1]*.1);
        const x=cx+(q.x-c.x)*s,y=cy+(q.y-c.y)*s;
        if (!i) outline.moveTo(x,y); else outline.lineTo(x,y);
      }
      outline.closePath();
    }
    return outline;
  }
  const land=shore(map);
  const tint=g.createRadialGradient(cx,cy,20*s,cx,cy,151*s);
  tint.addColorStop(0,panel.light);tint.addColorStop(1,'#eaece4');
  g.fillStyle=tint;g.fill(land,'evenodd');
  g.lineWidth=.62;g.strokeStyle='#64827c43';
  g.beginPath();
  for(let x=cx%(20*s);x<width;x+=20*s){ g.moveTo(x,0);g.lineTo(x,height); }
  for(let y=cy%(20*s);y<height;y+=20*s){ g.moveTo(0,y);g.lineTo(width,y); }
  g.stroke();
  g.lineJoin='round';g.lineWidth=1;g.strokeStyle=color+'bb';g.stroke(land);
  g.setLineDash([2.6,3.5]);g.strokeStyle='#354c517e';
  g.stroke(shore(original));g.setLineDash([]);
  const points=cities.map(([name,lat,lon,dir])=>{
    const q=gpsToCell(lat,lon,w);
    return {name,dir,x:cx+(q.x+.5-center.x)*s,y:cy+(q.y+.5-center.y)*s};
  });
  const [a,b]=points;
  g.lineWidth=1.8;g.strokeStyle=color;
  g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.stroke();
  g.font='650 '+(width<240?11:13)+'px -apple-system,system-ui,sans-serif';g.textBaseline='middle';
  for(const {name,x,y,dir} of points) {
    g.fillStyle=color;g.lineWidth=1.5;g.strokeStyle='white';
    g.beginPath();g.arc(x,y,4.3,0,Math.PI*2);g.fill();g.stroke();
    const right=x<42 || dir===1 && x<width-45;
    g.textAlign=right?'left':'right';
    const tx=x+(right?9:-9);
    g.lineWidth=3.8;g.strokeText(name,tx,y);g.fillStyle='#1d3331';g.fillText(name,tx,y);
  }
}

const finish=run.snapshots.length-1;
const trajectory=[[0,0,0],...run.path];
const offset=stage=>trajectory.findLastIndex(d=>d[0]<=run.snapshots[stage].hours*3600);
let current=3,position=offset(3),timer,anim;
const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const pretty=n=>n.toLocaleString('ko-KR');
function draw(i) {
  position=i;
  const [,k,e]=trajectory[i];
  const w=world(k,e),map=geography(w);
  panels.forEach((p,j)=>paint(p,j,map,w));
  const [a,b]=panels[0].cities.map(([,lat,lon])=>gpsToCell(lat,lon,w));
  $('distance').textContent=Math.hypot(a.x-b.x,a.y-b.y).toFixed(2)+'칸';
  $('world').textContent=pretty(w.width)+' × '+pretty(w.height);
  for (const [id,n] of [['k-extra',k],['e-extra',e]]) $(id).textContent=n?'가로·세로 +'+n+'칸':'기본 크기';
}
function stage(n,instant=false) {
  cancelAnimationFrame(anim);
  current=n;
  const at=run.snapshots[n],h=at.hours;
  const time=h<1 ? Math.round(h*60)+'분' : (h>=24?Math.floor(h/24)+'일 ':'')+(h%24?h%24+'시간':'');
  $('clock').textContent=(n===0?'처음':time.trim()+' 뒤')+'　'+(n+1)+' / '+(finish+1);
  $('scene').textContent=stages[n][0];
  $('observation').textContent=stages[n][1];
  $('frame').value=n;
  $('frame').setAttribute('aria-valuetext',$('clock').textContent+' '+stages[n][0]);
  $('prev').disabled=n===0;
  $('next').disabled=n===finish;
  const goal=offset(n);
  if (instant || reduced() || goal===position) return draw(goal);
  const start=performance.now(),from=position;
  function step() {
    const t=Math.min(1,(performance.now()-start)/620);
    const dest=Math.round(from+(goal-from)*t*t*(3-2*t));
    if (dest!==position) draw(dest);
    if (t<1) anim=requestAnimationFrame(step);
  }
  step();
}
function stop() {
  clearInterval(timer);timer=null;
  $('play').textContent='▶';$('play').setAttribute('aria-label','재생');
}
$('play').onclick=()=>{
  if (timer) return stop();
  if (current===finish) stage(0,true); else stage(current+1);
  $('play').textContent='Ⅱ';$('play').setAttribute('aria-label','일시 정지');
  timer=setInterval(()=>{if(current===finish)stop();else stage(current+1);},3400);
};
$('prev').onclick=()=>{stop();stage(Math.max(0,current-1));};
$('next').onclick=()=>{stop();stage(Math.min(finish,current+1));};
$('frame').oninput=e=>{stop();stage(Number(e.target.value),true);};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
$('checks').textContent=pretty(run.sampled)+'번 밀도를 관측했다. 지도가 '+run.changes+'번 변하는 동안 한글 뒷칸을 포함해 '+pretty(run.checks)+'칸의 내용과 위치 대응을 대조했다. 이번 실험에서 지도를 바꾸느라 잃은 글자는 없었다.';
for(let i=0;i<=finish;i++) $('ticks').append(new Option('',i));
const observer=new ResizeObserver(()=>draw(position));
observer.observe(panels[0].el);
stage(current,true);
const buttons=[...document.querySelectorAll('[data-shot]')];
function shot(i) {
  buttons.forEach(btn=>btn.setAttribute('aria-pressed',String(i===Number(btn.dataset.shot))));
  const [path,alt,caption]=chapters[i];
  $('photo').src='/images/field/'+path+'.png';
  $('photo').alt=alt;
  $('caption').textContent=caption;
}
for(const btn of buttons) btn.onclick=()=>shot(Number(btn.dataset.shot));
shot(2);

const visitFrames={
  after:[
    [38,43,'첫 방문자는 처음 놓인 칸에서 ‘한옥 처마에’를 쓰고 떠났다.'],
    [37,41,'한 칸 동쪽에 들어온 두 번째 방문자가 ‘걸린 달은’을 남겼다. 왼쪽에 두 사람의 색을 딴 잎이 보인다.'],
    [39,39,'세 번째 방문자는 한 칸 서쪽에서 ‘떼어다가’를 썼다. 세 색이 이어지고 꽃잎이 폈다.'],
    [35,37,'‘너를 줄게’가 한 줄 아래로 이어졌다. 먼저 적힌 세 줄은 그대로였다.'],
    [56,35,'다섯 번째 방문자는 아무것도 쓰지 않았다. 네 줄과 그 옆에 피어난 꽃이 한 화면에 들어왔다.'],
  ],
  before:[
    [38,43,'처음 놓인 자리는 같았다. 첫 방문자가 ‘한옥 처마에’를 썼다.'],
    [37,41,'다음 빈 줄에 ‘걸린 달은’이 놓였다. 아직 두 사람만의 표시는 없었다.'],
    [40,46,'세 번째 방문자가 ‘떼어다가’를 썼다. 가장 가까운 빈 줄이 맨 위여서 문장 순서가 뒤집혔다.'],
    [35,37,'마지막 ‘너를 줄게’는 맨 아래에 붙었다. 먼저 적은 글은 그대로다.'],
    [56,51,'이번에도 네 줄 모두 남았다. 위에서부터 읽으면 ‘떼어다가 / 한옥 처마에 / 걸린 달은 / 너를 줄게’가 된다.'],
  ],
};
const visitToggles=[...document.querySelectorAll('[data-version]')];
const stops=[...document.querySelectorAll('.stops button')];
const print=$('street-photo'), modal=$('original');
let edition='after',visit=4;
function showVisit() {
  const [x,y,caption]=visitFrames[edition][visit];
  for (const btn of visitToggles) btn.setAttribute('aria-pressed',String(edition===btn.dataset.version));
  stops.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===visit)));
  print.src='/images/field/'+edition+'-'+visit+'.png';
  print.alt=(edition==='after'?'지금':'바꾸기 전')+' · '+caption;
  print.style.transform='translate(-'+x+'%,-'+y+'%)';
  $('street-caption').textContent=caption;
}
visitToggles.forEach(btn=>btn.onclick=()=>{edition=btn.dataset.version;showVisit();});
stops.forEach((btn,i)=>btn.onclick=()=>{visit=i;showVisit();});
function enlarge(image) {
  $('uncut').src=image.src;
  $('uncut').alt=image.alt;
  modal.showModal();
}
$('enlarge').onclick=()=>enlarge(print);
modal.onclick=e=>{if(e.target===modal)modal.close();};
showVisit();

// Full captures, never a live session. Only the crop changes in this reader.
const rainScenes=[
  [
    ['a-0',50,43,'강릉에서 점이 찍힌 빈 종이가 보였다.'],
    null,
    ['a-after',50,39,'‘소’와 ‘나’ 뒤에 줄바꿈을 한 번씩 넣었다. 이 창을 닫고 원주에서 새로 들어갔다.'],
  ],
  [
    ['b-0',100,16,'이전 실험 화면이다. ‘소’ 앞의 짧은 점선은 이후에 뺐다. 화면에 보이는 글자만으로도 다음 방향을 짐작할 수 있다.'],
    ['b-1',56,16,'종이를 왼쪽으로 짧게 밀자 ‘기’ 오른쪽에 작은 원이 나타났다.'],
    ['b-after',12,40,'첫 줄은 여전히 비어 있다. 마지막 글자 옆에 ‘다리던 비야’가 먼저 붙었다.'],
  ],
  [
    ['c-0',93,32,'수원에서는 글자가 한 자도 보이지 않았다. 오른쪽 위 작은 점선에 두 가지 색이 섞여 있었다.'],
    ['c-1',0,47,'종이를 한 번 밀자 화면 왼쪽에서 ‘기다리던 비야’를 발견했다. 이번에는 ‘소’가 가까웠다.'],
    ['c-after',4,47,'수원에서 ‘소리가 들려’를 썼다. 두 줄 사이에 한 글자가 남았다.'],
  ],
  [
    ['d-0',100,34,'인천에서 처음 본 화면이다. 오른쪽 가장자리에 다음 글을 찾아갈 실마리가 보인다.'],
    ['d-1',0,46,'두 줄 사이에 ‘나’와 작은 원 하나가 보인다. 커서는 화면 한가운데에 있다.'],
    ['d-after',0,43,'‘나도 창문을 열었어’로 가운데 줄이 마지막으로 채워졌다. 왼쪽 위에 작은 연이 떴다.'],
  ],
];
const rainCities=[...document.querySelectorAll('.kite-steps button')];
const rainSteps=[...document.querySelectorAll('#kite-moments button')];
let city=3, moment=2;
function showRain() {
  const shots=rainScenes[city], photo=$('kite-photo');
  if (!shots[moment]) moment=2;
  const [file,x,y,caption]=shots[moment];
  for (const [i,b] of rainCities.entries()) b.setAttribute('aria-pressed',String(i===city));
  for (const [i,b] of rainSteps.entries()) {
    b.hidden=!shots[i];
    b.setAttribute('aria-pressed',String(i===moment));
  }
  photo.alt=caption;
  photo.src='/images/field/kite-'+file+'.png';
  photo.style.left=x+'%';
  photo.style.transform='translate(-'+x+'%,-'+y+'%)';
  $('kite-caption').textContent=caption;
}
rainCities.forEach((b,i)=>b.onclick=()=>{city=i;showRain();});
rainSteps.forEach((b,i)=>b.onclick=()=>{moment=i;showRain();});
$('kite-open').onclick=()=>enlarge($('kite-photo'));
for(const b of document.querySelectorAll('[data-kite-extra]')) b.onclick=()=>enlarge({
  src:'/images/field/kite-'+b.dataset.kiteExtra+'.png',alt:b.textContent,
});
showRain();

const reels={
  fragment:[
    ['55-more',100,53,'표시를 붙였을 때','오른쪽에 “하늘은 무”가 보인다. 그 아래에 점 두 개와 작은 화살표가 있었다.'],
    ['55-less',100,53,'글자만 남겼을 때','같은 자리에서 화살표를 뺐다. 왼쪽 괄호도 물음표가 보일 때까지 기다린다.'],
    ['55-read',60,53,'한 번 밀자','왼쪽으로 약 155픽셀 밀었다. 문장과 다음 줄의 빈 원이 함께 나타났다. 다섯 위치 모두 변경 전후에 한 번으로 충분했다.'],
  ],
  morning:[
    ['56-reply',40,39,'2분 뒤 · 두 번째 사람','‘나무’를 적은 사람이 자리를 비운 동안 새로 들어온 브라우저가 ‘반쯤 읽은 책’이라고 썼다.'],
    ['56-then',66,43,'11시간 뒤 · 이전','처음 썼던 기기로 같은 위치에서 다시 열었다. 봇의 한 줄이 사라지면서 두 사람의 글을 잇던 잎도 사라졌다.'],
    ['56-now',66,36,'11시간 뒤 · 지금','두 사람의 글 사이에 희미한 질문이 남았다. 잎이 두 색으로 물들었다. 봇 혼자 쓴 문장은 여전히 약 15분 뒤에 사라진다.'],
  ],
  render:[
    ['51-alone',47,39,'“렌더링”','한글을 한 글자씩 세 번에 나눠 쓰고 잠깐 멈췄다. 물음표도 없이 그대로 창을 닫았다.'],
    ['51-render',51,34,'“아직 87%”','그 아래 두 사람이 차례로 쓰고 떠났다. 처음 쓴 사람이 돌아오자 세 줄 옆에 꽃이 피어 있었다. 꽃잎 안쪽까지 색이 찼다.'],
    ['51-after',51,34,'“다 되면 깨워 줘”','같은 곳을 3초 더 바라봤다. 종이 위에 세 사람의 글과 가는 선이 남았다. 같은 답은 다시 와도 진해지지 않는다.'],
  ],
  shade:[
    ['50-shade',65,46,'그늘에 남은 건…','혼자 ‘나무’를 쓰고 약 11초간 가만히 있었다. 봇이 그 아래 한 줄을 보탰다. 마지막에 작은 원 하나가 남았다.'],
    ['50-book',43,39,'반쯤 읽은 책','다음 사람은 그 밑에서 시작했다. 잎 하나가 첫 사람의 나무와 두 번째 사람의 책을 이었다.'],
    ['50-leaf',0,38,'책갈피 대신 단풍잎','세 번째 사람이 적은 한 줄. 마지막에야 꽃이 피었다. 다른 사람이 먼저 말을 시작하면 봇은 이 자리에 끼지 않는다.'],
  ],
  night:[
    ['49-edge',100,44,'밤, 바, 다','세 글자를 세로로 남기고 바로 나갔다. 다시 들어오니 오른쪽에 두 색이 겹쳐 있었다. 화면 밖에 있는 동안에는 읽은 것으로 세지 않는다.'],
    ['49-open',46,34,'바람이 불어','사이에 누가 다녀갔다. 가운데 글자 옆에 주황색 한 줄이 생겼다. 가까이에서 한 번 읽고 나면 더는 빛나지 않는다.'],
    ['49-kite',39,37,'다시 돌아와','한 번 더 나갔다 돌아오니 위아래에 파란 글씨가 보였다. 세 번째 손이 완성한 작은 연이 왼쪽에 걸렸다.'],
  ],
  hello:[
    ['early-hello',33,28,'먼저 온 사람이 기다렸다','파란색 ‘안녕’이 보인다. 두 사람이 같은 곳에 있어도, 전에는 첫 사람이 창을 닫아야 답할 자리가 표시됐다.'],
    ['47-hello',33,28,'한 박자 뒤에','‘녕’까지 쓰고 잠시 멈췄다. 초록색 커서 주인에게만 첫 글자 아래 작은 원이 보였다.'],
    ['50-walk',51,43,'“같이 걸을래”','두 손이 ‘안녕, 여긴’, ‘비가 와’까지 말을 이었다. 세 번째 손이 마지막 한 줄을 쓰자 봉오리가 피었다.'],
  ],
  race:[
    ['early-pair',47,42,'한쪽 말이 사라졌다','서로의 손이 움직이는 것을 보기 전에 두 창에서 같은 원을 짚었다. ‘바닷가’ 위에 ‘나무 아래’가 덮였다.'],
    ['45-forward',47,42,'두 답이 다 남았다','같은 동작을 다시 했다. 원 바로 아래에 빈 줄이 하나 더 있었고, 두 번째 손이 그곳에 말을 남겼다.'],
    ['45-reverse',48,43,'아래쪽부터 다 썼다','세 손이 자리를 잡은 역순으로 글을 보냈다. ‘골목길’을 맨 먼저 완성해도 세 줄이 한 줄기에 붙었다. 직접 같은 칸에 쓰면 여전히 덮인다.'],
  ],
  home:[
    ['51-after-soup',52,36,'질문자가 한 번 읽었다','‘뭐 먹을까?’를 두 번에 나눠 입력했다. 돌아와 ‘따뜻한 국수’를 읽고 다시 나갔다.'],
    ['52-another-line',100,44,'답했던 사람도 돌아왔다','두 사람이 떠나 있던 동안 세 번째 손이 왔다. 국수를 제안한 사람의 오른쪽 가장자리에 초록과 주황 점이 생겼다.'],
    ['44-on-return',43,31,'뒤늦게 온 주문','두 사람이 다시 글 근처로 오자 ‘두 그릇 주세요’가 보였다. 새 줄을 읽고 나면 다음 방문 때 다시 빛나지 않았다.'],
  ],
  train:[
    ['train-before',50,50,'“뭐가 들리는데요”','예전 화면에서 두 번째 줄이 버튼에 가렸다. 첫 사람이 키보드를 열어 둔 채 기다렸다. 그 아래에 답할 자리가 나오지 않았다.'],
    ['train-after',50,50,'한 줄 더 들어갈 틈','같은 글, 같은 화면이다. 왼쪽 아래 버튼 옆에 초록색 원이 나타났다. 이 자리에서 첫 사람이 “멀리 기차 소리요”라고 썼다.'],
    ['train-end',50,50,'열여덟 번째 말은 “기다려”','아홉 번째 줄부터 세 번째 손이 끼어들었다. 세 창 모두 화면을 밀지 않고 끝까지 썼다. 키보드를 열면 320×290px가 남는 조건만 재현했다.'],
  ],
  busy:[
    ['busy-before',37,34,'“벌써 막차래”','네 창을 따로 열었다. 오른쪽 멀리에서 누군가 “잠깐만”을 쓰자 막차 아래의 파란 원이 사라졌다.'],
    ['busy-after',37,34,'같은 순간에 다시 서니','다시 그곳에서 같은 순서로 썼다. 이번에는 가장 가까이 보이는 말 아래 원이 남아 있다. 초록색 손으로 그 원을 짚었다.'],
    ['busy-response',37,44,'“뛰어갈게”','첫 사람에게서 보이는 화면이다. 아래의 “문 닫아”가 더 최근에 쓰였어도, 먼저 주고받던 말에 한 줄을 이을 수 있다.'],
  ],
  address:[
    ['06-saved',34,43,'글을 다 쓰고 보낸 주소','한 사람이 “한글이 여기까지 들리나요” 끝에 커서를 두고 공유를 눌렀다. 이후 이 동네의 땅이 세 차례 더 늘어났다.'],
    ['07-follow',32,43,'글줄과 땅이 조금씩 벌어졌다','새 창으로 주소를 열었다. 땅이 늘어난 칸과 끝 글자의 차이는 가로 세 칸, 세로 한 칸. 글이 남아 있어 원래 쓰던 칸으로 왔다.'],
    ['07-erased',34,41,'누군가 ‘요’를 ‘봄’으로 바꿨다','다음 방문자에게는 원래 땅의 위치가 열렸다. 주소에 문장을 담지 않아서 사라진 글은 살리지 않는다.'],
  ],
  chain:[
    ['24-wave',43,44,'도와 도','서로 다른 두 사람이 같은 글자로 단어를 잇자 ‘도’와 ‘도’ 밑에 짧은 선이 생겼다.'],
    ['25-clock',43,40,'시와 시','세 번째 사람이 ‘시계’를 보탰다. 가운데 ‘도시’를 ‘편지’로 덮었더니 두 곳의 밑줄이 모두 사라졌다.'],
    ['26-walk',50,40,'봇이 첫말을 건넨다면','다른 장소에 봇의 첫 줄을 놓았다. 산책, 책방. 아직 두 사람이라 잎만 나 있다.'],
  ],
  later:[
    ['27-return-path',100,45,'도시를 쓴 사람이 돌아왔다','이번에는 각자 한 줄씩 쓰고 나갔다. 오른쪽 가장자리에 두 색의 점이 나타났다.'],
    ['28-return',37,37,'한 줄이 더 생겼다','글이 있는 자리로 돌아오니 주황색 ‘시계’가 보였다. 창을 가려 둔 시간에는 읽었다고 처리하지 않는다.'],
    ['32-season',42,38,'다시 한 줄을 두고 간다','‘도시’를 썼던 사람이 ‘계절’을 이었다. 자기 손으로 이은 말에는 새 소식 표시가 붙지 않았다.'],
  ],
  verse:[
    ['13-bud',43,43,'두 손, 세 줄','한 사람이 ‘다음 역은…’이라고 썼다. 다른 사람이 ‘달맞이역’을 적고 첫 사람이 ‘문이 열리면’을 이었다.'],
    ['14-meeting',42,42,'내가 마중 나갈게','세 번째 사람이 마지막 줄을 썼다. 첫 줄 곁에 세 색이 섞인 작은 꽃이 폈다.'],
    ['15-flower',41,33,'모두 떠난 뒤','나중에 지나가던 사람에게도 꽃이 보였다. 그가 둘째 줄을 지우자 꽃도 사라졌다.'],
  ],
  together:[
    ['29-together',50,43,'여름의 화면','여름의 파란색 아래로 바다의 초록색이 보인다. 같은 칸에 들어온 순간이다.'],
    ['30-together',50,43,'바다의 화면','같은 순간, 바다 쪽에서는 색이 반대로 보인다. 두 사람이 동시에 글을 쓰면 나중에 반영된 글이 남는다.'],
    ['31-twins',50,43,'같은 색을 고른 두 사람','빈칸에서 만난 여름과 구름 사이에 흰 선이 남았다. 글자가 있는 곳에선 글을 가리지 않도록 색을 가르지 않는다.'],
  ],
  call:[
    ['34-call',61,45,'한동안 혼자였다','다른 사람이 없는 지도에서 ‘안녕’을 쓰고 기다렸다. 자동으로 걷던 봇이 약 12초 뒤 자기 이름을 밝히고 말을 걸었다.'],
    ['38-welcome',45,35,'대답은 사람이 남겼다','별도 재현에서 같은 인사와 봇의 문장을 놓고 두 번째 창으로 ‘은하수역’을 이었다. 첫 창을 다시 열자 두 색의 잎이 보였다.'],
    ['39-platform',50,37,'세 번째 손','또 다른 창으로 ‘내릴 문은 왼쪽’을 이었다. 봇은 사람 수에서 빠진다. 비로소 꽃이 피었다.'],
  ],
  city:[
    ['18-detail',50,38,'서울 · 경복궁','서울이 보이는 지도를 손으로 확대했다. 궁궐 지붕과 작은 이름이 나타났다.'],
    ['20-bridge',50,38,'부산 · 광안대교','실험을 위해 다리가 있는 위치로 옮겼다. 지명의 기준점은 지도 칸이 늘어도 같은 위도와 경도를 따른다.'],
    ['21-stars',50,38,'경주 · 첨성대','작은 표식에는 이동 버튼이 없다. 그 위에서도 그대로 종이를 밀거나 글을 쓸 수 있다.'],
  ],
};
const headings={
  fragment:['“하늘은 무…”','어디로 밀면 될까?','문장이 각자의 화면에 걸렸을 때를 비교했다. 위아래, 양옆, 오른쪽 아래에서 미리 정한 방향으로 한 번씩 밀었다. 방향을 고르는 데 얼마나 걸리는지는 재지 않았다.'],
  morning:['그늘에 남은 건…','반쯤 읽은 책','서울의 같은 위치에서 밤을 보냈다고 가정했다. 대사는 미리 정하고, 두 창이 번갈아 들어왔다. 11시간은 실험용 시계를 돌려 재현했다. 중간에 한 줄이 사라지면 어떻게 보일까?'],
  render:['“렌더링”','“아직 87%”','처음 쓴 사람이 돌아와서야 보게 될 두 줄이다. 화면의 움직임을 줄인 상태에서도 새 답을 구별할 수 있을까? 뒤의 두 장에서 꽃과 잎 안쪽을 비교해 보자.'],
  shade:['나무 그늘에','누가 책을 두고 갔다.','그림을 하나 그리고 나면 다음에는 뭘 할까? 같은 동네에 접속한 세 브라우저에서 단어 하나가 문장이 되는 자리를 시험했다.'],
  night:['다시 와 보니','밤바다에 바람이 분다.','처음 쓴 사람은 혼자였다. 그 창을 닫은 뒤에야 다른 두 사람이 각각 한 번씩 들렀다. 첫 사람이 다시 올 때마다 화면은 어떻게 달라졌을까?'],
  race:['같은 빈 줄을','두 사람이 짚었다.','첫 줄을 읽은 두 사람이 동시에 답을 적었다. 앞사람의 글이 내 화면에 도착하기 전에 써 버리면 어떻게 될까?'],
  home:['국수를 먹자고 쓴 뒤','다시 와 보니','누군가 답을 남겼다. 첫마디를 쓴 사람과 대답한 사람은 나중에 같은 소식을 발견할 수 있을까?'],
  train:['“그쪽도 들리나요”','“멀리 기차 소리요”','키보드를 펼친 채 손가락으로 종이를 한 번도 밀지 않았다. 세 창에서 한 줄씩 말을 주고받으면 몇 번째 줄까지 이어질까?'],
  busy:['“벌써 막차래”','“뛰어갈게”','내 앞에서 말을 걸었다. 대답하기 전 옆에서 두 사람이 다른 말을 썼다. 이때 내 손가락은 어디를 향할까?'],
  address:['땅이 더 커져도','그 글을 찾을 수 있을까?','한 번 복사한 주소를 지형이 바뀐 뒤에도 열어 봤다. 마지막 글자마저 달라지면 어떻게 될까?'],
  city:['도시가 보인다.','한 번 더 들여다본다.','작은 지도에서 도시와 건물은 같은 칸에 겹치기도 한다. 한 장소를 가까이 당겨 보고, 그 자리에 글이 가득 차면 표식이 어디까지 물러나는지 살폈다.'],
  later:['두 사람이 떠난 뒤','한 단어가 더 생겼다.','대답을 남기고 떠난 사람도 다음에 돌아와 새 글을 알아볼 수 있을까?'],
  verse:['누군가 한 줄을 보태자','잎사귀가 돋았다.','서로 다른 세 손이 같은 열에 말을 이었다. 중간 한 줄이 지워졌을 때도 표식은 남아 있을까?'],
  together:['내가 서 있는 칸에','한 사람이 더 왔다.','자리를 피하지 않고 그대로 서 있어 봤다. 두 사람이 같은 색을 고른 경우도 살폈다.'],
  call:['“안녕” 하고','한동안 기다려 봤다.','사람이 없는 동네에서 쓴 첫마디. 다른 사람이 오기 전에 봇이 한 줄을 남기면 다음에는 누가 잇게 될까?'],
};
function shelf(section) {
 const title=section.querySelector('h2'),intro=section.querySelector('.intro p');
 const original=[title.firstChild.textContent,title.lastChild.textContent,intro.textContent];
 const reelButtons=[...section.querySelectorAll('[data-reel]')];
 function selectReel(id) {
  const [one,two,lead]=headings[id] || original;
  title.replaceChildren(one,document.createElement('br'),two);
  intro.textContent=lead;
  if(section.id==='links') $('towns').hidden=id!=='city';
  for (const btn of reelButtons) btn.setAttribute('aria-pressed',String(btn.dataset.reel===id));
  const frames=reels[id].map(([file,x,y,title,caption])=>{
    const frame=document.createElement('div'), label=document.createElement('h3');
    const btn=document.createElement('button'), img=new Image(), note=document.createElement('p');
    btn.type='button';
    btn.setAttribute('aria-haspopup','dialog');
    btn.setAttribute('aria-label',title+' 전체 화면 보기');
    img.loading='lazy';
    img.alt=title+' · '+caption;
    img.src='/images/field/'+file+'.png';
    img.style.transform='translate(-'+x+'%,-'+y+'%)';
    if (x===100) img.style.left='100%';
    if (x===0) img.style.left='0';
    if (id==='together') btn.className='hands';
    if (id==='train' || id==='address') btn.className=id;
    if (['verse','call','hello','home','race','busy','shade','night','render','fragment','morning'].includes(id)) btn.className='long';
    if (file==='50-leaf') btn.className='book';
    if (id==='fragment' && x===100) btn.className='cut';
    btn.append(img);
    btn.onclick=()=>enlarge(img);
    label.textContent=title;
    note.textContent=caption;
    frame.append(btn,label,note);
    return frame;
  });
  section.querySelector('.reel').replaceChildren(...frames);
  // WebKit can repeat its native anchor scroll after load. The address
  // points at the chosen tab, but the reader needs its heading too.
  const active=reelButtons.find(btn=>btn.dataset.reel===id);
  const offset=active.getBoundingClientRect().top-section.getBoundingClientRect().top;
  active.style.scrollMarginTop=Math.ceil(offset)+'px';
 }
 const jump=()=>reelButtons.find(btn=>'#'+btn.id===location.hash);
 for (const btn of reelButtons) btn.onclick=()=>{
   selectReel(btn.dataset.reel);
   history.replaceState(null,'','#'+btn.id);
 };
 const first=reelButtons[0].dataset.reel;
 function fromAddress() {
   const btn=jump();
   if (btn) {
     selectReel(btn.dataset.reel);
     section.scrollIntoView({block:'start'});
   } else if (location.hash==='#'+section.id) selectReel(first);
 }
 selectReel(jump()?.dataset.reel || first);
 if(jump()) window.addEventListener('load',fromAddress,{once:true});
 window.addEventListener('hashchange',fromAddress);
}
shelf($('live'));
shelf($('links'));
for (const btn of $('towns').querySelectorAll('button')) {
  const svg=placeDrawing(btn.dataset.art);
  svg.setAttribute('aria-hidden','true');
  btn.prepend(svg);
  btn.onclick=()=>enlarge({src:'/images/field/detail-'+btn.dataset.art+'.png',alt:btn.getAttribute('aria-label')});
}
showComparison();

const pairSteps=[
  ['b-1',[
    [36,45,'질문 아래는 빈 종이다. 이곳을 눌러도 보라색 커서는 질문과 같은 줄에 남아 있다.'],
    [36,45,'첫 글자 아래에 작은 점선 원이 있다. 앞과 똑같이 가로 79px, 세로 312px 지점을 눌렀다.'],
  ]],
  ['b-after',[
    [34,43,'질문과 답이 가로로 이어졌다. 누른 자리보다 한 줄 위, 오른쪽으로 열두 칸 떨어진 곳에서 답이 시작됐다.'],
    [38,41,'커서가 빈 줄로 옮겨 갔다. 답을 쓰자 주황색 괄호의 나머지 반쪽이 보라색으로 이어졌다.'],
  ]],
  ['c-after',[
    [50,63.2,'마지막 말은 위에, 질문과 첫 답은 아래에 남았다. 둘 사이 거리는 열네 줄이다.'],
    [32,40,'“두 그릇 주세요.” 세 줄이 한 자리에서 읽힌다. 세 가지 색이 섞인 꽃이 피었다.'],
  ]],
];
const bowlButtons=[...document.querySelectorAll('[data-bowl]')];
function bowls(n){
  const [suffix,pair]=pairSteps[n];
  for(const b of bowlButtons)b.setAttribute('aria-pressed',String(+b.dataset.bowl===n));
  document.querySelector('.spread').dataset.step=String(n);
  document.querySelectorAll('.spread figure').forEach((f,i)=>{
    const [x,y,note]=pair[i],img=f.querySelector('img'),button=f.querySelector('button');
    img.src='/images/field/bowls-'+(55+i)+'-'+suffix+'.png';
    img.style.transform='translate(-'+x+'%,-'+y+'%)';
    img.alt=(i?'변경 후':'처음')+' · '+note;
    button.setAttribute('aria-label',img.alt+' 원본 보기');
    button.onclick=()=>enlarge(img);
    f.querySelector('figcaption').textContent=note;
  });
}
for(const b of bowlButtons)b.onclick=()=>bowls(+b.dataset.bowl);
bowls(1);
for(const [id,file,description] of [
  ['missed','false-stop','목포에서 읽은 파도와 도시, 그 아래 작은 빈 원'],
  ['early','bowls-early','초기 실험에서 원문 중간에 덮어쓴 국수'],
  ['sky','sky-result','서울의 하늘은 무슨 색이야, 부산의 노을빛, 강릉의 곧 별이 뜨겠다'],
]) {
  $(id).setAttribute('aria-haspopup','dialog');
  $(id).onclick=()=>{
    const img=new Image();
    img.alt=description;
    img.src='/images/field/'+file+'.png';
    enlarge(img);
  };
}

// These pairs share a moment, not a viewport. Keep both original crops
// available, including the third reader's two consecutive views.
const letterStages=[
  [[['quiet',44,39,'가을','이슬의 초록색 커서가 보인다'],['quiet-b',46,42,'이슬','가을의 주황색 커서가 보인다']],
   '가을은 아래에, 이슬은 위에 있다. 두 사람 모두 글을 쓰지 않고 기다렸다.'],
  [[['first',45,55,'가을 · 손','손 오른쪽에 둥근 점선이 있다'],['second',45,58,'이슬 · 편','편 오른쪽에 둥근 점선이 있다']],
   '14.8초 뒤, 봇이 ‘우표’와 ‘손편지’를 남겼다. 가을에게는 ‘손’ 옆이, 이슬에게는 ‘편’ 옆이 열렸다. 두 사람은 동시에 자기 화면의 원을 짚었다.'],
  [[['mine',42,44,'가을 · 손이 시려','손과 편이 이어지고 지가 비어 있다'],['both',39,40,'이슬 · 편의점에 갈까','같은 두 줄이 다른 화면에 보인다']],
   '두 사람은 첫 음절을 빼고 각각 “이 시려”, “의점에 갈까”라고 썼다. 서로의 글이 보이기 전에 시작한 두 줄이 대화처럼 이어졌다. 둘 다 ‘지’를 남겨 두고 떠났다.'],
  [[['finding',45,51,'파랑 · 도착','지 옆에 동그란 빈자리가 있다'],['end',39,37,'파랑 · 지금 갈게','손편지 세 줄과 왼쪽의 작은 연']],
   '나중에 온 파랑에게는 ‘지’ 오른쪽이 열려 있었다. “금 갈게”가 붙자 왼쪽에 세 사람의 색이 섞인 연이 걸렸다.']
];
const letter=$('letter'), pages=letter.querySelectorAll('figure'), steps=letter.querySelectorAll('.letter-steps button');
function letterAt(n) {
  const [frames,note]=letterStages[n];
  steps.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===n)));
  pages.forEach((page,i)=>{
    const [file,x,y,name,alt]=frames[i],img=page.querySelector('img');
    page.querySelector('figcaption').textContent=name;
    img.alt=name+' · '+alt;
    img.style.transform='translate(-'+x+'%,-'+y+'%)';
    img.src='/images/field/52-meet-'+file+'.png';
    page.querySelector('button').onclick=()=>enlarge(img);
  });
  $('letter-note').textContent=note;
}
steps.forEach((step,n)=>step.onclick=()=>letterAt(n));
letter.addEventListener('toggle',()=>{
  if (letter.open && !$('letter-note').textContent) letterAt(1);
});
function findLetter() {
  if (location.hash!=='#letter') return;
  letter.open=true;
  if (!$('letter-note').textContent) letterAt(1);
  letter.scrollIntoView({block:'start'});
}
window.addEventListener('load',findLetter,{once:true});
window.addEventListener('hashchange',findLetter);
