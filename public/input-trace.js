// Opt-in device evidence for native text input (?input-trace=1). Records the
// editing host's events, what the app sent and what the server answered, in
// this tab only; exported when the participant presses the copy button.
// Text typed on the shared map is public anyway; nothing else is recorded.
export function enableInputTrace({ input, state, notice }) {
  const rows = [], started = performance.now();
  const short = s => (typeof s === 'string' && s.length > 40 ? s.slice(-40) : s);
  function push(kind, detail = {}) {
    const s = state();
    rows.push({ t: Math.round(performance.now() - started), kind, ...detail, dom: short(input.textContent), cursor: `${s.cursor.x},${s.cursor.y}`,
      composing: s.composing ? 1 : 0, pending: s.pending, ctx: s.nativeContext, lead: s.lead ? [...s.lead].map(c => c.codePointAt(0).toString(16)).join(' ') : undefined });
    if (rows.length > 600) rows.shift();
  }
  const ranges = event => (event.getTargetRanges?.() || []).map(r => {
    const range = document.createRange(); range.selectNodeContents(input);
    try { range.setEnd(r.startContainer, r.startOffset); } catch { return '?'; }
    const start = range.toString().length;
    try { range.setEnd(r.endContainer, r.endOffset); } catch { return start + '-?'; }
    return start + '-' + range.toString().length;
  }).join(' ');
  input.addEventListener('beforeinput', e => push('before', { type: e.inputType, data: e.data, range: ranges(e), isComposing: e.isComposing ? 1 : 0, cancelable: e.cancelable ? 1 : 0 }), true);
  input.addEventListener('input', e => push('input', { type: e.inputType, data: e.data, isComposing: e.isComposing ? 1 : 0 }), true);
  for (const name of ['compositionstart', 'compositionupdate', 'compositionend']) input.addEventListener(name, e => push(name, { data: e.data }), true);
  input.addEventListener('keydown', e => push('keydown', { key: e.key, code: e.code, isComposing: e.isComposing ? 1 : 0 }), true);
  for (const name of ['focus', 'blur']) input.addEventListener(name, () => push(name));
  document.addEventListener('selectionchange', () => { const s = getSelection(); if (input.contains(s.anchorNode) || s.anchorNode === input) push('selection', { at: s.anchorOffset + '-' + s.focusOffset }); });
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'surface icon-button keyboard-trace-button'; button.textContent = '입력 기록';
  button.setAttribute('aria-label', '입력 기록 복사');
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('pointerdown', event => event.preventDefault());
  button.addEventListener('click', async () => {
    const report = JSON.stringify({ format: 'input-1', release: document.querySelector('meta[name="textworld-assets"]')?.content, ua: navigator.userAgent, rows });
    try { await navigator.clipboard.writeText(report); notice(`입력 기록 ${rows.length}줄을 복사했습니다.`); }
    catch {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([report], { type: 'application/json' })); link.download = 'textworld-input.json';
      link.click(); notice('입력 기록 파일을 저장했습니다.');
    }
  });
  document.querySelector('.map-actions').prepend(button);
  push('start');
  return {
    sent(message) { if (['native', 'type', 'backspace', 'delete', 'move', 'goto', 'home'].includes(message.action?.kind || message.type))
      push('send', { msg: JSON.stringify(message).slice(0, 220) }); },
    received(message) { if (message.type === 'error' || message.type === 'ack' || message.code)
      push('recv', { msg: JSON.stringify({ type: message.type, code: message.code, id: message.id, requestType: message.requestType, cursor: message.cursor }).slice(0, 220) }); },
    note(kind, detail) { push(kind, detail); },
  };
}
