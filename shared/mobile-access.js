// iPadOS Safari often sends the same Macintosh UA as macOS. Only the
// browser can observe its multi-touch hardware when it opens the map.
export const ipadProtocol = 'textworld.ipados';
export function supportsMobileMap(userAgent, mobileHint, touchMac) {
  if (/Android TV|Smart-TV|HbbTV|PlayStation|Xbox/i.test(userAgent)) return false;
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || mobileHint
    || (/Macintosh/i.test(userAgent) && touchMac);
}
