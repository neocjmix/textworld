// No route, scene, page state or target coordinates enter a decision.
// A hypothetical reader who knows the circle and likes acrostics. This
// measures visibility, not recognition by a human player or motivation.
const phrases = new Map(Object.entries({
  소:'리가 들려', 나:'도 창문을 열었어', 기:'다리던 비야',
  밤:'기차를 타자', 바:'람 소린가 봐', 다:'음 역은 파도',
  눈:'이 내린다', 사:'라지기 전에', 람:'보처럼 달려',
  자:'꾸 생각나', 전:'화해 볼까', 거:'기엔 비가 와',
  여:'기서 만날까', 우:'산을 쓰고', 비:'가 그치기 전에',
  손:'끝에 묶어', 편:'지를 보냈어', 지:'금 하늘 봐',
}));
export function rightOfWord({lines,letters,rings,w,h,pitch}) {
  if (!pitch || !rings) return;
  for (const ring of rings) for (const row of [...(letters||[]),...lines]) {
    if (Math.abs(ring.y-(row.y+row.h/2)*h)>.34*pitch ||
        row.x*w>ring.x-.22*pitch || row.x*w<ring.x-2.1*pitch ||
        (row.x+row.w)*w<ring.x-1.22*pitch) continue;
    const initial=[...row.text].find(c=>/[가-힣]/u.test(c));
    if (phrases.has(initial))return {action:'append',initial,read:row.text,text:phrases.get(initial),x:Math.round(ring.x),y:Math.round(ring.y)};
  }
}
