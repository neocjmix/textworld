import qrcode from 'qrcode-generator';

// The desktop notice is the first thing a shared link shows on a computer.
// The QR carries the exact URL, so a coordinate link still opens that place.
export function drawQr(host, url) {
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte');
  qr.make();
  const size = qr.getModuleCount(), quiet = 2, span = size + quiet * 2;
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
    if (qr.isDark(y, x)) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${span} ${span}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const modules = document.createElementNS(ns, 'path');
  modules.setAttribute('d', path);
  svg.append(modules);
  host.replaceChildren(svg);
}

// Live company on the notice: shown only once three or more people are on the
// map, so an empty or near-empty world never reads as a ghost town. Counts
// only; the server sends no places or names.
export const PRESENCE_MIN = 3;
export function presenceLines({ people = 0, crowd = 0, glyphs = 0 } = {}) {
  if (!(people >= PRESENCE_MIN)) return null;
  const more = [];
  if (crowd >= people) more.push('모두 한 동네에 모여 있어요');
  else if (crowd >= 2) more.push(`그중 ${crowd}명은 한 동네에 모여 있어요`);
  if (glyphs > 0) more.push(`남아 있는 글자 ${glyphs.toLocaleString('ko-KR')}자`);
  return { now: `지금 ${people.toLocaleString('ko-KR')}명이 지도 위에 있어요`, more: more.join(' · ') };
}

export function watchPresence(host, { every = 15000, fetcher = fetch } = {}) {
  const people = host.querySelector('#gate-live-people'), more = host.querySelector('#gate-live-more');
  let timer = 0;
  const show = lines => {
    host.hidden = !lines;
    if (!lines) return;
    people.textContent = lines.now;
    more.textContent = lines.more;
    more.hidden = !lines.more;
  };
  const tick = async () => {
    clearTimeout(timer);
    try {
      const response = await fetcher('/api/presence', { cache: 'no-store' });
      if (response.ok) show(presenceLines(await response.json()));
    } catch { /* keep the last answer; the next tick tries again */ }
    if (!document.hidden) timer = setTimeout(tick, every);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); else clearTimeout(timer); });
  tick();
}
