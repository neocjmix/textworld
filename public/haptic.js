// One short tap. Browsers with the Vibration API (Android) vibrate. iOS Safari
// has none, but plays the system tick when a native switch toggles (iOS 18):
// a throwaway hidden switch is clicked through its label. Safari only plays it
// inside a user activation (a tap, a finger lifting), never while a finger is
// moving, so a tick requested mid-gesture waits for the next lift.
let pending = false;
function tick() {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
  label.append(input); document.head.append(label);
  try { label.click(); } finally { label.remove(); }
}
const flush = () => { if (!pending) return; pending = false; try { tick(); } catch {} };
for (const type of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(type, flush, { capture: true, passive: true });
export function haptic() {
  try {
    if (typeof navigator.vibrate === 'function') { navigator.vibrate(12); return; }
    if (navigator.userActivation && !navigator.userActivation.isActive) { pending = true; return; }
    tick();
  } catch {}
}
