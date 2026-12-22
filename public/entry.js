import { supportsMobileMap } from '/shared/mobile-access.js';

const eligible = supportsMobileMap(navigator.userAgent, navigator.userAgentData?.mobile === true,
  navigator.maxTouchPoints > 1);
if (eligible) {
  document.getElementById('app').hidden = false;
  const assets = document.getElementById('map-assets');
  document.head.append(document.importNode(assets.content, true));
} else {
  document.getElementById('mobile-only').hidden = false;
  document.getElementById('gate-preview').src = '/images/gate-map.png';
  import('./desktop-gate.js').then(({ drawQr, watchPresence }) => {
    drawQr(document.getElementById('gate-qr'), location.href);
    watchPresence(document.getElementById('gate-live'));
  });
}
