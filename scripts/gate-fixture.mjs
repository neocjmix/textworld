// A small conversation for the desktop notice's phone still: four people, one
// line that happens to hold a house and a tree. Run a local server on an empty
// database at :3313, then this (it holds the people for four minutes), then
//   node scripts/gate-images.mjs http://localhost:3313 2000 1000
import { chromium, devices } from 'playwright';
const site = 'http://localhost:3313', [cx, cy] = [2000, 1000];
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const people = [[-12, -9, ['누구 있어요?', '방금 들어왔어요'], 8], [-1, -5, ['여기요 ㅎㅎ', '저도 처음이에요'], 0],
  [-18, 4, ['우리 집 앞에 나무 한 그루 심었어요'], 5], [-6, 9, ['지도 끝은', '반대편과 이어져 있대'], 10]];
for (const [n, [dx, dy, lines, palette]] of people.entries()) {
  const c = await b.newContext({ ...devices['iPhone 13'] });
  await c.addInitScript(([name, palette]) => { sessionStorage.setItem('textworld-intro-seen', '1'); localStorage.setItem('textworld-profile', JSON.stringify({ name, palette })); }, ['여행자 ' + (n + 1), palette]);
  const p = await c.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(`${site}/#x=${cx + dx}&y=${cy + dy}`);
  await p.waitForFunction(() => window.textworld?.inspect().connected && window.textworld.inspect().fontReady);
  await p.waitForTimeout(800);
  await p.touchscreen.tap(195, 300);
  const cdp = await c.newCDPSession(p);
  for (const [i, line] of lines.entries()) {
    if (i) await p.keyboard.press('Enter');
    for (const ch of line) { await cdp.send('Input.insertText', { text: ch }); await p.waitForTimeout(40); }
    await p.waitForFunction(() => window.textworld.inspect().pending === 0);
  }
  await p.evaluate(() => document.activeElement.blur());
}
console.log('written; holding');
await new Promise(r => setTimeout(r, 240000));
await b.close();
