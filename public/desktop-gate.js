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

export function watchPresence(host, { every = 15000, fetcher = fetch, onUpdate = () => {} } = {}) {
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
      if (response.ok) {
        const summary = await response.json(), lines = presenceLines(summary);
        show(lines);
        onUpdate(lines ? summary : null);
      }
    } catch { /* keep the last answer; the next tick tries again */ }
    if (!document.hidden) timer = setTimeout(tick, every);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); else clearTimeout(timer); });
  tick();
}

// Two ways in once there is company: from where you are (the plain link, or
// the shared place it already names) or beside the people gathered now. The
// QR follows the choice; the gathered place is the server's rough middle of
// the busiest neighbourhood, so it moves only when they do.
export function startCopy(choice, { crowd = 0, shared = false } = {}) {
  if (choice === 'crowd') return { title: `${crowd}명이 모인 곳으로 안내할게요.`,
    body: '카메라로 비추면 지금 이야기가 오가는 동네에서 바로 시작합니다. 가입 없이 들어가요.' };
  return shared
    ? { title: '휴대폰 카메라로 비춰 주세요.', body: '공유받은 그 자리에서 시작합니다. 지도는 휴대폰과 태블릿에서 열리고, 가입 없이 들어가요.' }
    : { title: '휴대폰 카메라로 비춰 주세요.', body: '지도는 휴대폰과 태블릿에서 열립니다. 가입 없이 들어가고, 위치를 허용하면 지금 있는 곳 근처에서 시작합니다.' };
}

export function setupGate(doc = document, here = location.href) {
  const qr = doc.getElementById('gate-qr'), text = doc.getElementById('gate-qr-text'), chooser = doc.getElementById('gate-start');
  const shared = /[#&]x=-?\d+/.test(new URL(here).hash);
  let choice = 'here', summary = null, drawn = '';
  const render = () => {
    const crowdOpen = Boolean(summary?.gather) && summary.crowd >= 2;
    chooser.hidden = !crowdOpen;
    if (!crowdOpen) choice = 'here';
    for (const button of chooser.querySelectorAll('[data-start]')) button.setAttribute('aria-checked', String(button.dataset.start === choice));
    const url = choice === 'crowd' ? `${new URL(here).origin}/#x=${summary.gather[0]}&y=${summary.gather[1]}` : here;
    if (url !== drawn) { drawQr(qr, url); drawn = url; }
    const copy = startCopy(choice, { crowd: summary?.crowd, shared });
    const strong = doc.createElement('strong'); strong.textContent = copy.title;
    text.replaceChildren(strong, doc.createElement('br'), copy.body);
  };
  chooser.addEventListener('click', event => {
    const button = event.target.closest('[data-start]');
    if (!button) return;
    choice = button.dataset.start; render();
  });
  chooser.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    choice = choice === 'here' ? 'crowd' : 'here'; render();
    chooser.querySelector(`[data-start="${choice}"]`).focus();
  });
  render();
  watchPresence(doc.getElementById('gate-live'), { onUpdate: next => { summary = next; render(); } });
}
