// Deliberately no imports. The only evidence on each turn is a single
// screenshot (connected components and Vision lines). No intended opener,
// place, map coordinates, number of previous writers or application state.
export function trail({marks,w,h,rings}) {
  const hits=[];
  const margin=b=>Math.min(b.x,b.y,w-b.x,h-b.y);
  const small=marks.filter(b=>b.w<=4 && b.h<=4 && b.n>=3 && b.n<=13);
  for(const a of marks) {
    if(margin(a)<4 || margin(a)>87 || a.n<6 || a.n>33 ||
      Math.max(a.w,a.h)<5 || Math.max(a.w,a.h)>10) continue;
    for(const tail of small) {
      if(margin(tail)<=margin(a)+3) continue;
      const dx=a.x-tail.x,dy=a.y-tail.y,d=Math.hypot(dx,dy);
      if(d<9 || d>18.5) continue;
      const n=d>13.3?3:2;
      const distances=Array.from({length:n-1},(_,i)=>
        Math.min(...small.map(t=>Math.hypot(t.x-a.x+dx*(i+1)/n,t.y-a.y+dy*(i+1)/n))));
      const off=Math.max(...distances);
      if(off>2.05)continue;
      const angle=Math.atan2(dy,dx);
      // Long dotted trails usually radiate out from the page centre.
      const ray=Math.atan2(a.y-h/2,a.x-w/2);
      const agree=Math.cos(ray-angle);
      if(n===3 && agree<.8)continue;
      // A short trail can sit beside a cluster of controls. Require
      // the same nearly horizontal dots as at the paper edge.
      if(n===2 && margin(a)>19 && (!rings || Math.abs(dy)>1.1 || a.h<a.w ||
          a.y>h*.35 || a.n<10 || margin(a)>82))continue;
      const score=n+(agree-off/3-Math.abs(d/n-5)/2)*.3;
      hits.push({x:a.x,y:a.y,score,angle,n});
    }
  }
  return hits.sort((a,b)=>b.score-a.score)[0];
}

const phrases=[
  [/곧별/, '어디서볼까?'], [/노을빛/, '곧 별이 뜨겠다'], [/무슨색/, '노을빛'],
  [/국수/, '두 그릇 주세요'], [/먹을까/, '따뜻한 국수'],
  [/은하수역/, '내릴 문은 왼쪽'], [/다음역/, '은하수역'],
  [/여기있어요/, '들려요'], [/누구있/, '저 여기 있어요'],
  [/강쪽/, '돌다리 앞에서'], [/산책/, '강 쪽으로'],
  [/도시/, '시계'], [/파도/, '도시'],
  [/반가워/, '좋은 아침'], [/안녕/, '반가워요'],
  [/우산/, '반씩 쓰자'], [/비온다/, '우산 하나 있어'],
  [/별빛/, '반짝'], [/달빛/, '별빛'],
  [/고래/, '래퍼'], [/최고/, '고래'],
];
const luck=[
  [/앉아도/, '같이 가자'], [/막차|한자리/, '옆에 앉아도 돼?'],
  [/산책중/, '나도 걷는 중'], [/햇살/, '산책 중이야'],
  [/반씩/, '이쪽으로 와'], [/두그릇/, '김치도 같이'],
  ...phrases,
];
export function decide(view,dawn=false) {
  const words=dawn?luck:phrases;
  const {lines,w,h,pitch}=view;
  const mark=trail(view);
  if(view.rings && pitch) {
    for(const ring of view.rings) {
      // Only pair a legible row with a visible printed dot directly
      // underneath. Never seek or tap a marker in another browser.
      for(const row of [...(view.letters||[]),...lines]) {
        const y=(row.y+row.h/2)*h;
        if(Math.abs(y+pitch-ring.y)>pitch*.36 || Math.abs(ring.x-row.x*w)>1.5*pitch)continue;
        const phrase=words.find(([test])=>test.test(row.text.replace(/\s/g,'')));
        if(phrase)return {action:'reply',text:phrase[1],x:Math.round(ring.x),y:Math.round(ring.y),read:row.text,aim:'ring'};
      }
    }
  }
  const rows=lines.filter(line=>line.h*h>=10 && line.y*h>14 && line.y*h<h-30)
    .sort((a,b)=>b.y-a.y);
  for(const row of rows) {
    const phrase=words.find(([test])=>test.test(row.text.replace(/\s/g,'')));
    if(!phrase || !pitch) continue;
    const x=row.x*w+4,y=(row.y+row.h/2)*h+pitch;
    if(mark && mark.n===2 && (x<28 || (row.x+row.w)*w>w-16)) break;
    // If the next row starts right at an edge, pull it under a fingertip.
    if(x<21 || x>w-26 || y>h-35 || y<(view.rings?85:58)) {
      return {action:'sweep',angle:x<21?Math.PI:x>w-26?0:y<85?-Math.PI/2:Math.PI/2,n:2,reason:'margin'};
    }
    // Never knowingly stamp a row that already contains ink.
    if(rows.some(r=>r!==row && Math.abs((r.y+r.h/2)*h-y)<pitch*.6 &&
        r.x*w<x+90 && (r.x+r.w)*w>x-8)) return {action:'occupied'};
    return {action:'reply',text:phrase[1],x:Math.round(x),y:Math.round(y),read:row.text};
  }
  if(mark) return {action:'sweep',...mark};
  return {action:'lost'};
}
