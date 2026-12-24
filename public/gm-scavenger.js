const $ = id => document.getElementById(id);
const names={silk:'먹실',bloom:'와작',lens:'아른'};
const labels={
  waiting:'대기 중',preparing:'등장 준비 중',active:'활동 중',leaving:'돌아가는 중',
  expired:'시간 만료',cancelled:'호출 취소',dismissed:'귀환 완료',unseen:'목격 없이 종료',
  finished:'활동 종료',fled:'하트를 피해 도망갔어요',off:'스캐빈저 활동이 꺼져 있습니다.'
};
const meals={
  walk:'산책 중이에요.',
  food:'먹을 수 있는 글자가 부족해 산책만 합니다.',budget:'이곳의 식사 한도에 도달해 산책만 합니다.'
};
function bookmark(){
  try {
    const value=localStorage.getItem('textworld-last-place');
    if(/^v3:[0-9a-z]{1,6}\.[0-9a-z]{1,6}$/.test(value))return 'at='+value.slice(3);
  } catch { /* Browsers can disable storage. */ }
}

export function scavengerPanel(request,refresh){
  const form=$('call-form'),place=$('call-place'),address=$('call-address'),feed=$('feed');
  let current,version=0,busy=false,live=false;
  function locationOptions(){
    const saved=bookmark();
    place.querySelector('[value=last]').disabled=!saved;
    if(!saved && place.value==='last')place.value='seoul';
    const custom=place.value==='custom';
    address.hidden=!custom;
    address.required=custom;
    $('call-place-note').textContent=place.value==='audience'
      ? '일반 지도를 보고 있는 사람 중 한 명의 화면에 나타납니다.'
      : '호출 후 90초 안에 이곳을 지도에서 열면 만날 수 있어요.';
  }
  function diet(){
    $('feed-note').textContent=feed.checked?'오래된 글자가 실제로 지워집니다. 같은 곳에 다시 불러도 하루 한도 안에서 먹습니다.':'산책만 합니다. 지도의 글자는 그대로 남아요.';
    $('summon').textContent=feed.checked?'식사를 허용하고 부르기':'한 마리 부르기';
  }
  function tabs(){
    const open=location.hash==='#scavenger';
    $('heading').textContent=open?'스캐빈저 호출':'GM 조종실';
    $('intro').textContent=open?'공개 지도에 한 번에 한 마리씩 부를 수 있어요.':'공개 세계에서 움직임과 내용을 조정합니다.';
    $('summon-panel').hidden=!open;
    for(const section of document.querySelectorAll('[data-resident]'))section.hidden=open;
    for(const [id,selected] of [['scavenger-tab',open],['resident-tab',!open]]){
      if(selected)$(id).setAttribute('aria-current','page');
      else $(id).removeAttribute('aria-current');
    }
    locationOptions();
  }
  if(bookmark())place.value='last';
  place.onchange=locationOptions;
  feed.onchange=diet;
  tabs();diet();
  addEventListener('storage',locationOptions);
  addEventListener('hashchange',()=>{tabs();refresh();});

  function render(state){
    current=state;
    const s=state.state;
    live=['waiting','preparing','active','leaving'].includes(s);
    form.hidden=live || s==='off';
    $('practice-panel').hidden=form.hidden;
    $('call-status').hidden=s==='idle';
    $('call-status').dataset.state=s;
    const title=[names[state.kind],labels[s]].filter(Boolean).join(' · ');
    if($('call-state').textContent!==title)$('call-state').textContent=title;
    $('call-time').textContent=s==='waiting'?state.seconds+'초 남음':s==='active'?state.watching+'명 보는 중':'';
    const detail=[];
    if(s==='waiting'){
      detail.push(state.reason==='busy'?'다른 활동이 끝나길 기다리고 있어요.':state.map?
        '이곳을 보고 있는 사람이 없어요. 지도를 열면 나타납니다.':'누군가 일반 지도를 열기를 기다리고 있어요.');
    } else if(s==='preparing')detail.push('지도에 실제로 나타났는지 확인하고 있어요.');
    else if(s==='expired')detail.push('90초 안에 등장할 수 없었어요. 다시 부를 수 있습니다.');
    else if(s==='unseen')detail.push('화면에 나타나기 전에 연결이 끊기거나 시야에서 벗어났어요.');
    if(live && s!=='leaving')detail.push(meals[state.reason] || (state.feed?'식사 허용':'산책만 합니다.'));
    else if(state.feed && !state.eaten && meals[state.reason])detail.push(meals[state.reason]);
    if(state.map)detail.push('위치 '+state.x+', '+state.y+(s!=='waiting' && s!=='preparing'?'   ·   먹은 글자 '+state.eaten+'자':''));
    $('call-detail').textContent=detail.join('\n');
    $('call-map').hidden=!live || !state.map;
    if(state.map)$('call-map').href=state.map;
    else $('call-map').removeAttribute('href');
    $('dismiss').hidden=!live || s==='leaving';
    $('dismiss').textContent=s==='waiting'?'호출 취소':'돌려보내기';
  }
  async function command(name,args){
    if(busy)return;
    busy=true;
    version++;
    $('message').textContent='';
    $('call-options').disabled=$('dismiss').disabled=true;
    try {
      const result=await request(name,args);
      render(result.scavenger);
      feed.checked=false;
      diet();
    } catch(error){$('message').textContent=error.message;}
    finally {
      busy=false;
      version++;
      $('call-options').disabled=$('dismiss').disabled=false;
      refresh();
    }
  }
  form.onsubmit=event=>{
    event.preventDefault();
    if(live)return;
    let target=place.value;
    if(target==='last')target=bookmark();
    if(target==='custom'){
      target=address.value.trim();
      if(target.includes('#'))target=target.slice(target.indexOf('#'));
    }
    if(!target){$('message').textContent='위치를 확인해 주세요.';return;}
    command('summon',{place:target,kind:form.elements.kind.value,feed:feed.checked});
  };
  $('practice').onclick=async()=>{
    const tab=window.open('about:blank','_blank');
    if (!tab) { $('message').textContent='새 탭을 열 수 있게 허용해 주세요.';return; }
    tab.opener=null;
    $('practice').disabled=true;
    const pinned=form.elements.kind.value;
    try {
      const {ticket}=await request('practice');
      tab.sessionStorage.setItem('literally-practice',JSON.stringify({ticket,pinned}));
      tab.location.replace('/');
    } catch(error) {
      tab.close();
      $('message').textContent=error.message;
    } finally { $('practice').disabled=false; }
  };
  $('dismiss').onclick=()=>{if(live)command('dismiss',{id:current.id});};
  return {
    get version(){return version;},
    get observing(){return !$('summon-panel').hidden && live;},
    update(state,at){if(!busy && at===version)render(state??{state:'off'});}
  };
}
