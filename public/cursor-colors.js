import { visibleInstances } from './paint-damage.js';
import { jumpPose, JUMP_DURATION } from './jump-motion.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';

// Cursor and ink use the same palette hue with a light cursor surface.
export function cursorFill(ink) {
  return PROFILE_COLORS.find(color => color.ink === ink)?.cursor || PROFILE_COLORS[0].cursor;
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
