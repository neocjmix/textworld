// Renders the app icons from one drawing: the wordmark's two carets (hot pink,
// mint) and the period, on a dark tile. Run after changing the drawing:
//   node scripts/build-icons.mjs
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const BG = '#17181c', A = '#ff4fa3', B = '#2fd3a7', ME = '#8f91ff';

// 512 grid. Proportions follow .wordmark: caret .15em × .72em, .06em apart,
// period .135em; the period sits .1em after the second caret (a little looser than the wordmark, so its halo clears the bar). One em is 360 units.
export function iconSvg({ rounded = false } = {}) {
  const em = 360, w = .15 * em, h = .72 * em, gap = .06 * em, dot = .135 * em, lead = .1 * em;
  const width = w * 2 + gap + lead + dot, x = (512 - width) / 2, base = 256 + h / 2;
  const cx = x + 2 * w + gap + lead + dot / 2, cy = base - dot / 2;
  const r = n => +n.toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">` +
    `<rect width="512" height="512"${rounded ? ' rx="112"' : ''} fill="${BG}"/>` +
    `<rect x="${r(x)}" y="${r(base - h)}" width="${r(w)}" height="${r(h)}" fill="${A}"/>` +
    `<rect x="${r(x + w + gap)}" y="${r(base - h)}" width="${r(w)}" height="${r(h)}" fill="${B}"/>` +
    `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(dot / 2 + .075 * em)}" fill="${ME}" fill-opacity=".22"/>` +
    `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(dot / 2 + .028 * em)}" fill="${BG}"/>` +
    `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(dot / 2)}" fill="${ME}"/></svg>\n`;
}

// An .ico holding one PNG image (supported by every current browser).
function ico(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  header.writeUInt8(size, 6); header.writeUInt8(size, 7); header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18);
  return Buffer.concat([header, png]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const square = iconSvg(), rounded = iconSvg({ rounded: true });
  await writeFile(resolve(root, 'public/favicon.svg'), rounded);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  const page = await browser.newPage();
  const render = async (svg, size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    return page.screenshot({ omitBackground: true, type: 'png' });
  };
  // iOS and Android masks round the tile themselves: give them the full square.
  await writeFile(resolve(root, 'public/icons/apple-touch-icon.png'), await render(square, 180));
  await writeFile(resolve(root, 'public/icons/maskable-512.png'), await render(square, 512));
  await writeFile(resolve(root, 'public/icons/icon-192.png'), await render(rounded, 192));
  await writeFile(resolve(root, 'public/icons/icon-512.png'), await render(rounded, 512));
  await writeFile(resolve(root, 'public/favicon.ico'), ico(await render(rounded, 32), 32));
  await browser.close();
  console.log('icons written');
}
