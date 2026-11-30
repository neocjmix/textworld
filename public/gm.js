const $ = id => document.getElementById(id);
let key = '', pending = false;
async function request(command, extra = {}) {
  const response = await fetch('/api/gm', { method: command ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + key, ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify({ command, ...extra }) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '연결할 수 없습니다.');
  return data;
}
function render(state) {
  $('activity').textContent = state.busy ? state.activity : '대기 중';
  if (!state.online) $('activity').textContent = '접속 중';
  $('last-action').textContent = state.online && !state.busy ? '직전 행동 · ' + state.activity.replace(/ 중$/, '') : '';
  $('position').textContent = state.cursor ? `${state.cursor.x}, ${state.cursor.y}` : '';
  $('mode').textContent = state.mode === 'auto' ? '자동 활동 중' : '직접 조종 중';
  if (state.cursor) $('visit').href = `/#x=${state.cursor.x}&y=${state.cursor.y}`;
}
async function run(command, extra) {
  if (pending && command !== 'cancel') return;
  pending = command !== 'cancel'; $('message').textContent = '';
  try { render(await request(command, extra)); }
  catch (error) { $('message').textContent = error.message; }
  finally { pending = false; }
}
$('connect').onclick = async () => {
  key = $('key').value; $('message').textContent = '';
  try { render(await request()); $('key').value = ''; $('login').hidden = true; $('panel').hidden = false; }
  catch { key = ''; $('message').textContent = '운영자 키를 확인해 주세요.'; }
};
document.querySelectorAll('[data-command]').forEach(button => button.onclick = () => run(button.dataset.command));
document.querySelectorAll('[data-move]').forEach(button => button.onclick = () => { const [dx, dy] = button.dataset.move.split(',').map(Number); run('move', { dx, dy }); });
$('say').onclick = () => run('type', { text: $('text').value });
setInterval(async () => { if (key && !pending) { try { render(await request()); } catch { $('message').textContent = '연결을 확인해 주세요.'; } } }, 5000);
