// This page cannot enter the map or influence a visitor's trial.
const [token,expiry]=location.hash.slice(1).split('.');
const el=id=>document.getElementById(id);
const ctx=el('map').getContext('2d');
const finger=el('finger');
let generation=0,backoff=800,finished=false,hideAction;
function clear(state,message){
  generation++;
  ctx.clearRect(0,0,390,844);
  el('state').textContent=state;
  el('notice').textContent=message;
  el('action').textContent='';
  finger.classList.remove('on');
  document.body.removeAttribute('data-live');
}
function show(data){
  if(data.state==='gesture'){
    el('action').textContent=({tap:'탭',hold:'길게 누르기',drag:'밀기',key:'키 입력',type:'글 쓰기'})[data.op];
    clearTimeout(hideAction);hideAction=setTimeout(()=>{el('action').textContent='';},1900);
    if(data.op!=='key' && data.op!=='type'){
      finger.style.left=(data.x/390*100)+'%';finger.style.top=(data.y/844*100)+'%';
      finger.classList.remove('on');void finger.offsetWidth;finger.classList.add('on');
    }
    return;
  }
  if(data.index)el('counter').textContent=data.index+' / '+data.total;
  if(data.state==='live'){
    clear('실시간 관전','화면을 불러오는 중');
    document.body.setAttribute('data-live','');
  }else if(data.state==='end'){
    finished=true;
    clear('관전 종료','모든 방문이 끝났어요');
  }else if(data.state==='next')clear('다음 방문 준비 중','다음 화면이 곧 이어져요');
  else clear('시작 대기 중','첫 방문을 기다리는 중');
}
function connect(){
  if(Date.now()>=Number(expiry))return clear('관전 종료','이번 관전이 끝났어요');
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/field-watch');
  ws.binaryType='arraybuffer';
  ws.onopen=()=>ws.send(token);
  let count=0,painted=0;
  ws.onmessage=e=>{
    backoff=800;
    if(typeof e.data==='string')return show(JSON.parse(e.data));
    const at=generation,frame=++count;
    const img=new Image();
    img.onload=()=>{
      if(at!==generation || painted>=frame)return;
      painted=frame;ctx.drawImage(img,0,0,390,844);
      el('notice').textContent='';
    };
    const bytes=new Uint8Array(e.data);
    let data='';
    for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));
    img.src='data:image/jpeg;base64,'+btoa(data);
  };
  ws.onclose=e=>{
    if(finished)return;
    if(e.code===4001 || e.code===4003)return clear('관전 종료','유효한 관전 링크가 필요해요');
    clear('연결 확인 중','잠시 뒤 다시 연결합니다');
    setTimeout(connect,backoff);backoff=Math.min(10000,backoff*1.65);
  };
}
if(/^[a-f0-9]{64}$/.test(token))connect();
else clear('관전 종료','관전용 링크로 열어 주세요');
