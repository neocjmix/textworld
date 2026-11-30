// Each entry describes a dot that was actually visible outside the last
// received view. Its lattice coordinates stay attached to the map during pans.
import { wrap } from '../shared/world.js';

const duration = 220;
function coversAxis(start, end, origin, span, period) {
  return span >= period || wrap(start - origin, period) + end - start < span;
}

export function createFetchHalo() {
  let previous = new Map(), epoch;
  // Stamp one soft shadow under each square dot. Rasterize the gradient once.
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 32;
  const brush = stamp.getContext('2d');
  const softness = brush.createRadialGradient(16, 16, 0, 16, 16, 16);
  softness.addColorStop(0, 'rgba(0,0,0,0.20)');
  softness.addColorStop(.42, 'rgba(0,0,0,0.095)');
  softness.addColorStop(1, 'rgba(0,0,0,0)');
  brush.fillStyle = softness;
  brush.fillRect(0, 0, 32, 32);

  function sample({ world, camera, cell, baseCell, size, origin, view, now, reduced }) {
    if (epoch !== world.epoch) { previous.clear(); epoch = world.epoch; }
    const items = [];
    if (!view) { previous.clear(); return { items, fading: false }; }
    const spacing = cell.height, radius = 2.8 * spacing / baseCell.height;
    // On a covered, stationary map there are no shadow records or animation.
    if (!previous.size &&
        coversAxis(Math.floor(camera.x - radius / cell.width), Math.floor(camera.x + (size.width + radius) / cell.width), view.x, view.cols, world.width) &&
        coversAxis(Math.floor(camera.y - radius / cell.height), Math.floor(camera.y + (size.height + radius) / cell.height), view.y, view.rows, world.height))
      return { items, fading: false };

    const next = new Map();
    let fading = false;
    const left = (camera.x - origin.x) * cell.width;
    const top = (camera.y - origin.y) * cell.height;
    for (let row = Math.ceil((top - radius) / spacing); row * spacing <= top + size.height + radius; row++) {
      const outsideY = wrap(origin.y + row - view.y, world.height) >= view.rows;
      for (let col = Math.ceil((left - radius) / spacing); col * spacing <= left + size.width + radius; col++) {
        const x = Math.floor(origin.x + col * baseCell.height / baseCell.width);
        const outside = outsideY || wrap(x - view.x, world.width) >= view.cols;
        const key = 'halo:' + col + ',' + row;
        let start = null, alpha = 1;
        if (!outside) {
          if (reduced || !previous.has(key)) continue;
          start = previous.get(key) ?? now;
          const remaining = 1 - (now - start) / duration;
          if (remaining <= 0) continue;
          alpha = remaining * remaining;
          fading = true;
        }
        next.set(key, start);
        items.push({ key, paint: alpha, bounds: { x: col * spacing - left - radius,
          y: row * spacing - top - radius, width: radius * 2, height: radius * 2 } });
      }
    }
    previous = next;
    return { items, fading };
  }

  function draw(ctx, items, damage) {
    for (const { bounds, paint } of items) {
      if (!damage.includes(bounds)) continue;
      ctx.globalAlpha = paint;
      ctx.drawImage(stamp, bounds.x, bounds.y, bounds.width, bounds.height);
    }
    ctx.globalAlpha = 1;
  }
  return { sample, draw };
}
