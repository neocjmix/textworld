// Opt-in device evidence. Keep changed frames in this tab and export only
// when the participant presses the copy button. Values are screen geometry.
export function enableKeyboardTrace({ input, field, cursor, layout, getAnchor, getPlacement, notice }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'surface icon-button keyboard-trace-button';
  button.textContent = '기록 복사';
  button.setAttribute('aria-label', '키보드 움직임 기록 복사');
  const rows = [], events = new Set(), started = performance.now();
  const placements = ['reading', 'layout', 'keyboard', 'reveal', 'zoom'];
  let frame = null, until = 0, last = '';
  const rounded = n => Math.round(n * 100) / 100;
  function sample() {
    frame = null;
    const now = performance.now(), v = visualViewport;
    const caret = cursor.getBoundingClientRect(), host = input.getBoundingClientRect();
    const values = [document.documentElement.clientWidth, document.documentElement.clientHeight, v.width, v.height,
      v.scale, v.pageTop, v.offsetTop, scrollY, field.getBoundingClientRect().top,
      caret.top + caret.height / 2, getAnchor(), host.top + host.height / 2,
      Number(document.activeElement === input), Number(input.hasAttribute('data-native-preview')),
      layout.clientHeight, field.getBoundingClientRect().height, placements.indexOf(getPlacement())].map(rounded);
    const key = values.join(',');
    if (key !== last || events.size) {
      rows.push([Math.round(now - started), [...events].join('+'), ...values]);
      if (rows.length > 240) rows.shift();
      last = key; events.clear();
    }
    if (now < until && !document.hidden) frame = requestAnimationFrame(sample);
  }
  function wake(label) {
    events.add(label); until = performance.now() + 900;
    if (frame === null) frame = requestAnimationFrame(sample);
  }
  for (const name of ['focus', 'blur', 'compositionstart', 'compositionend']) input.addEventListener(name, () => wake(name));
  field.addEventListener('pointerup', () => wake('map-release'));
  for (const name of ['resize', 'scroll']) {
    visualViewport.addEventListener(name, () => wake('visual-' + name));
    window.addEventListener(name, () => wake('window-' + name));
  }
  navigator.virtualKeyboard?.addEventListener('geometrychange', () => wake('keyboard-geometry'));
  new ResizeObserver(() => wake('layout-resize')).observe(layout);
  // Preserve keyboard focus and the trace that led to the report.
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', async () => {
    const report = JSON.stringify({ format: 2, placements, release: document.querySelector('meta[name="textworld-assets"]')?.content,
      columns: ['ms', 'events', 'layoutWidth', 'layoutHeight', 'visualWidth', 'visualHeight', 'scale', 'pageTop', 'offsetTop',
        'scrollY', 'fieldTop', 'cursorY', 'targetY', 'hostY', 'focused', 'composing', 'domHeight', 'fieldHeight', 'placement'], rows });
    try {
      await navigator.clipboard.writeText(report);
      notice('키보드 움직임 기록을 복사했습니다.');
    } catch {
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
      link.href = url; link.download = 'textworld-keyboard.json'; link.className = button.className;
      link.textContent = '기록 저장'; link.setAttribute('aria-label', '키보드 움직임 기록 저장');
      button.replaceWith(link);
      link.addEventListener('click', () => {
        setTimeout(() => { URL.revokeObjectURL(url); link.replaceWith(button); }, 1000);
      }, { once: true });
      notice('기록 저장을 누르면 파일을 받을 수 있습니다.');
    }
  });
  document.querySelector('.map-actions').prepend(button);
  wake('start');
}
