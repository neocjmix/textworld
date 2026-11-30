import { visibleInstances } from './paint-damage.js';
import { jumpPose, JUMP_DURATION } from './jump-motion.js';
import { PROFILE_COLORS } from '/shared/profile-colors.js';

// Each swatch leaves even the lightest fresh author ink (#707070) readable
// when multiplied over it. The assigned ink also identifies the same hue on
// every participant's screen, including after moving through a torus seam.
const swatches = ['#ffd5bb', '#ffdb75', '#f4ed58', '#bced70', '#72f4bf', '#a4e8ff', '#ded9ff', '#ffd2e8'];
const hueEnds = [22, 48, 68, 145, 179, 253, 300, 345];
export function cursorFill(ink) {
  const chosen = PROFILE_COLORS.find(color => color.ink === ink);
  if (chosen) return chosen.cursor;
  const rgb = parseInt(ink?.slice(1), 16), r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
  const high = Math.max(r, g, b), span = high - Math.min(r, g, b);
  if (!span) return swatches[r % swatches.length];
  let sector;
  if (high === r) sector = (g - b) / span;
  else if (high === g) sector = 2 + (b - r) / span;
  else sector = 4 + (r - g) / span;
  const hue = (sector * 60 + 360) % 360;
  const index = hueEnds.findIndex(end => hue < end);
  return swatches[index < 0 ? 0 : index];
}

// One opaque pixel per visible world cell. Scale this small bitmap with the
// map; the DOM cursor sits above it in the same multiply layer. Overlapping
// participants therefore tint the underlying text just once.
export function createPeerCursorLayer(canvas) {
  const context = canvas.getContext('2d');
  let left, top, dirty = true, args, animation;
  const jumps = new Map();
  function animate() {
    animation = null;
    if (!args) return;
    dirty = true;
    layer.draw(...args);
    if (jumps.size) animation = requestAnimationFrame(animate);
  }
  const layer = {
    invalidate() { dirty = true; },
    jump(id) {
      jumps.set(id, performance.now());
      if (!animation) animation = requestAnimationFrame(animate);
    },
    draw(peers, selfId, world, camera, view, cell) {
      args = [peers, selfId, world, camera, view, cell];
      const now = performance.now();
      for (const [id, started] of jumps) if (now - started >= JUMP_DURATION) jumps.delete(id);
      const scale = jumps.size ? 8 : 1;
      const x = Math.floor(camera.x), y = Math.floor(camera.y);
      const cols = Math.ceil(view.cols) + 1, rows = Math.ceil(view.rows) + 1;
      if (canvas.width !== cols * scale) { canvas.width = cols * scale; dirty = true; }
      if (canvas.height !== rows * scale) { canvas.height = rows * scale; dirty = true; }
      canvas.style.width = `${cols * cell.width}px`;
      canvas.style.height = `${rows * cell.height}px`;
      canvas.style.transform = `translate(${(x - camera.x) * cell.width}px, ${(y - camera.y) * cell.height}px)`;
      if (!dirty && left === x && top === y) return;
      dirty = false; left = x; top = y;
      context.clearRect(0, 0, cols * scale, rows * scale);
      for (const peer of peers.values()) {
        if (peer.id === selfId) continue;
        context.fillStyle = cursorFill(peer.color);
        const pose = jumps.has(peer.id) ? jumpPose(now - jumps.get(peer.id)) : { rise: 0, width: 1, height: 1 };
        for (const py of visibleInstances(peer.y, world.height, y, y + rows - 1)) {
          for (const px of visibleInstances(peer.x, world.width, x, x + cols - 1)) {
            context.fillRect((px - x + (1 - pose.width) / 2) * scale,
              (py - y - pose.rise + 1 - pose.height) * scale, pose.width * scale, pose.height * scale);
          }
        }
      }
    },
  };
  return layer;
}
