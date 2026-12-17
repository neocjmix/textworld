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
