// One short tap. Android and other browsers with the Vibration API vibrate; iOS
// Safari (17.4+) has no such API but plays the system tick when a native switch
// toggles, so a hidden switch is toggled through its label.
let label = null;
function iosSwitch() {
  if (label) return label;
  label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
  const input = document.createElement('input');
  input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
  label.append(input); document.body.append(label);
  return label;
}
export function haptic() {
  try {
    if (typeof navigator.vibrate === 'function') { navigator.vibrate(12); return; }
    // Toggling may move focus to the switch; never take it from active typing.
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.isContentEditable) return;
    iosSwitch().click();
    if (focused && document.activeElement !== focused) focused.focus?.({ preventScroll: true });
  } catch {}
}
