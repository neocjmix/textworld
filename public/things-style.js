// How keyword things look: the isometric projection both renderers share, the
// adjustable style, and where the map reads it. No three.js here, so the
// map can choose the 2D renderer without loading it.

// Isometric: the ground's diamond lattice is 6 text columns wide and one row
// high (54 × 26 px), so the camera sits at asin(26/54) ≈ 28.8° above the ground.
export const AZIMUTH = -45 * Math.PI / 180, ELEVATION = Math.asin(26 / 54);
export const DIR = [Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(AZIMUTH) * Math.cos(ELEVATION)];
export const RIGHT = [Math.cos(AZIMUTH), 0, -Math.sin(AZIMUTH)];
export const UP = [DIR[1] * RIGHT[2] - DIR[2] * RIGHT[1], DIR[2] * RIGHT[0] - DIR[0] * RIGHT[2], DIR[0] * RIGHT[1] - DIR[1] * RIGHT[0]];
// Map pixels per model unit at zoom 1: a tree is about 1.5 lines of text.
export const UNIT = 11;

/** Screen offset (right, down) of a model-space point, in model units. */
export const project = (x, y, z) => [x * RIGHT[0] + z * RIGHT[2], -(x * UP[0] + y * UP[1] + z * UP[2])];
/** Ground direction (model units, x/z) whose projection is the screen offset (sx right, sy down). */
export function groundOf(sx, sy) {
  const p = sy / Math.sin(ELEVATION);
  return [sx * Math.cos(AZIMUTH) + p * Math.sin(AZIMUTH), -sx * Math.sin(AZIMUTH) + p * Math.cos(AZIMUTH)];
}
/** Yaw (about +y) that turns local +x onto a ground direction, as three.js rotates. */
export const yawOf = ([gx, gz]) => Math.atan2(-gz, gx);

export const MODES = [['3d', '3D 렌더링'], ['2d', '2D 일러스트']];
export const STYLE_DEFAULTS = {
  mode: '3d',
  color: '',        // line colour; empty follows the text colour (--ink)
  lineWidth: .4,    // CSS px at zoom 1
  lineInk: .65,     // share of the line colour over white (1 = as dark as the text)
  ripple: .45,      // water ripple dashes
  crease: .29,      // 3D: how sharp a fold must be to draw a line (lower = more lines)
  part: .37,        // 3D: how different two parts' colours must be
  depth: .47,       // 3D: how far apart in depth an overlap must be
  round: .6,        // 2D: corner roundness
  detail: 1,        // 2D: windows, tiles, petals, grass
};
// [key, label, min, max, step, modes]
export const STYLE_PARAMS = [
  ['lineWidth', '선 굵기(px)', .4, 2.4, .05, ['3d', '2d']],
  ['lineInk', '선 진하기', .15, 1, .01, ['3d', '2d']],
  ['ripple', '물결', 0, 1, .05, ['3d', '2d']],
  ['crease', '꺾임 선 문턱(낮을수록 많이)', .05, .8, .01, ['3d']],
  ['part', '부품 경계 문턱', .05, .8, .01, ['3d']],
  ['depth', '겹침 깊이 문턱', .04, .6, .01, ['3d']],
  ['round', '동글동글함', 0, 1, .05, ['2d']],
  ['detail', '디테일', 0, 1, .05, ['2d']],
];
// v2: the owner fixed the 3D values (2026-12-20); earlier per-device previews are dropped.
const KEY = 'textworld-things-style-v2';

/** The style the map uses: the defaults, or a preview the lab saved on this device. */
export function loadStyle() {
  try { return { ...STYLE_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...STYLE_DEFAULTS }; }
}
export function saveStyle(style) { try { localStorage.setItem(KEY, JSON.stringify(style)); return true; } catch { return false; } }
export function clearStyle() { try { localStorage.removeItem(KEY); } catch { /* unavailable */ } }
export const styleKey = style => JSON.stringify(Object.keys(STYLE_DEFAULTS).map(k => style[k]));

const hex = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); const n = m ? parseInt(m[1], 16) : 0x202020; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
/** The line colour as [r, g, b] 0–255: the chosen (or text) colour mixed over white. */
export function lineRGB(style, ink = '#202020') {
  const c = hex(style.color || ink), k = style.lineInk;
  return c.map(v => Math.round(255 + (v - 255) * k));
}
