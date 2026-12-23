// The action button (formerly the jump button). A tap runs the pinned action.
// A long press opens a menu of actions above it. Sliding the same finger onto
// an action and lifting chooses it, pins it to the button and runs it at once.
// Lifting on the button itself leaves the menu open for a separate tap;
// lifting anywhere else closes it without acting.
export const ACTION_HOLD_MS = 420;
export function createActionButton({ button, menu, actions, initial, onChoose = () => {}, onOpen = () => {}, onRun }) {
  let current = actions[initial] ? initial : Object.keys(actions)[0];
  let press = null, timer = null, open = false, highlighted = null, offer = null;
  const items = [...menu.querySelectorAll('[data-action]')];
  const render = () => {
    button.dataset.action = offer?.action ?? current;
    button.toggleAttribute('data-heart-cue', offer?.action === 'heart');
    const label = offer?.label ?? actions[current].label;
    button.setAttribute('aria-label', `${label} (길게 눌러 행동 바꾸기)`);
    button.title = label;
    for (const item of items) item.setAttribute('aria-checked', String(item.dataset.action === current));
  };
  const highlight = item => {
    if (highlighted === item) return;
    highlighted?.classList.remove('highlighted');
    highlighted = item;
    item?.classList.add('highlighted');
  };
  const show = () => {
    open = true; menu.hidden = false; button.setAttribute('aria-expanded', 'true'); onOpen();
  };
  const close = () => {
    open = false; menu.hidden = true; button.setAttribute('aria-expanded', 'false'); highlight(null);
  };
  const itemAt = (x, y) => items.find(item => {
    const r = item.getBoundingClientRect();
    return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 4 && y <= r.bottom + 4;
  }) ?? null;
  const choose = action => {
    offer = null;
    if (action !== current) { current = action; onChoose(action); }
    render();
  };
  // A contextual action never changes the pinned menu item. If its subject
  // vanishes under a held finger, don't substitute an unrelated action.
  const run = () => onRun(offer?.action ?? current, offer?.target);

  button.addEventListener('pointerdown', event => {
    // Keep the map's gesture and the text input's focus untouched.
    event.preventDefault(); event.stopPropagation();
    if (press) return;
    try { button.setPointerCapture(event.pointerId); } catch {}
    press = { id: event.pointerId, wasOpen: open, offered: offer };
    clearTimeout(timer);
    if (!open) timer = setTimeout(() => { timer = null; if (press) show(); }, ACTION_HOLD_MS);
  });
  // Listen on the window: the finger leaves the button to reach the menu, and
  // pointer capture is not guaranteed on every touch engine.
  addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id || !open) return;
    highlight(itemAt(event.clientX, event.clientY));
  });
  const finish = (event, cancelled) => {
    if (!press || event.pointerId !== press.id) return;
    clearTimeout(timer); timer = null;
    const { wasOpen, offered } = press;
    press = null;
    if (cancelled) { if (!wasOpen) close(); return; }
    if (!open) { if (offered === offer) run(); return; }
    const item = itemAt(event.clientX, event.clientY);
    const r = button.getBoundingClientRect();
    const onButton = event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    if (item) { choose(item.dataset.action); close(); run(); }
    else if (onButton && !wasOpen) highlight(null); // stays open: choose with a separate tap
    else close();
  };
  addEventListener('pointerup', event => finish(event, false), true);
  addEventListener('pointercancel', event => finish(event, true), true);
  // Keyboard activation runs the pinned action; a long press is touch/mouse only.
  button.addEventListener('click', event => { if (event.detail === 0) run(); });
  button.addEventListener('contextmenu', event => event.preventDefault());
  for (const item of items) {
    item.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); });
    item.addEventListener('click', event => {
      event.stopPropagation();
      if (!open) return;
      const action = item.dataset.action;
      choose(action); close(); run();
    });
  }
  // A tap anywhere else closes an open menu.
  document.addEventListener('pointerdown', event => {
    if (open && !menu.contains(event.target) && !button.contains(event.target)) close();
  }, true);
  document.addEventListener('keydown', event => { if (open && event.key === 'Escape') { close(); button.focus({ preventScroll: true }); } });
  render(); close();
  return { get current() { return current; }, get open() { return open; }, run, close,
    offerHeart(target) {
      if (target === offer?.target) return;
      offer = target ? { action:'heart', target, label:'스캐빈저에게 하트 날리기' } : null;
      render();
    }
  };
}
