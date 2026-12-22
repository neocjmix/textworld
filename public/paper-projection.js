import { wrap } from '../shared/world.js';

// The ray follows the nearest copy in each axis of the torus. Its angle is
// measured on the paper, whose rows are much taller than its columns.
const delta = (a, b, n) => wrap(a - b + n / 2, n) - n / 2;
export function project(point, world, camera, cell, size) {
  const cx = size.width / 2, cy = size.height / 2;
  const dx = delta(point.x + .5, camera.x + cx / cell.width, world.width) * cell.width;
  const dy = delta(point.y + .5, camera.y + cy / cell.height, world.height) * cell.height;
  return { x: cx + dx, y: cy + dy, dx, dy, inside: Math.abs(dx) < cx && Math.abs(dy) < cy };
}

// Clip the ray just short of a control or the rim, whichever it reaches first.
// The cap stays on its bearing even when the keyboard clips the map in half.
export function edgePosition({ dx, dy }, { width, height }, holes = [], rx = 17, ry = 17) {
  const cx = width / 2, cy = height / 2;
  if (cx <= rx || cy <= ry || !(dx || dy)) return null;
  let t = Math.min((cx - rx) / Math.abs(dx), (cy - ry) / Math.abs(dy));
  for (const box of holes) {
    const ax = box.left - rx - cx, bx = box.right + rx - cx;
    const ay = box.top - ry - cy, by = box.bottom + ry - cy;
    if (!dx && (ax > 0 || bx < 0) || !dy && (ay > 0 || by < 0)) continue;
    const tx = dx ? (dx > 0 ? ax : bx) / dx : -Infinity;
    const ty = dy ? (dy > 0 ? ay : by) / dy : -Infinity;
    const exitX = dx ? (dx > 0 ? bx : ax) / dx : Infinity;
    const exitY = dy ? (dy > 0 ? by : ay) / dy : Infinity;
    const entry = Math.max(tx, ty);
    if (entry >= 0 && entry < t && entry < Math.min(exitX, exitY)) t = entry;
  }
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}
