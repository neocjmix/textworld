// A heart: red hearts float up from the cursor while a wave of energy ripples
// out through the map's dot grid over the shared HEART_REACH ellipse (the area
// the server touches). Each burst is anchored to a world cell and re-projected
// every frame, so it stays on the text it touched while the camera moves.
import { HEART_REACH } from '../shared/heart.js';

export const HEART_BURST_MS = 1300;
const RIPPLE_MS = 1000, FLOAT_MS = 1200, FLOATERS = 6;
const REDS = ['#e8364f', '#ff5a6e', '#d81b3c', '#f0475f', '#ff7a8a', '#c9183a'];
const RIPPLE = [232, 54, 79];

// project(x, y) → viewport pixel of a world cell's centre (or null);
// cell() → cell size in pixels; grid() → { spacing, size, originX, originY } of the dot grid.
export function createHeartBursts(host, { project, cell, grid, reducedMotion }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'heart-ripple';
  host.append(canvas);
  const context = canvas.getContext('2d');
  const bursts = new Set();
  let frame = null;

  function fit() {
    const ratio = devicePixelRatio || 1, width = host.clientWidth, height = host.clientHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
  }
  // Light the grid dots the wave front is passing through and nudge them outward.
  function ripple(point, age, reduced) {
    const { width, height } = cell(), g = grid();
    const rx = HEART_REACH.cols * width, ry = HEART_REACH.rows * height;
    const progress = age / RIPPLE_MS;
    if (progress >= 1) return;
    const fade = 1 - progress;
    // A main wave and a fainter echo behind it.
    const waves = reduced ? [] : [[progress * 1.2, 1], [progress * 1.2 - .32, .55]];
    const left = point.x - rx * 1.2, right = point.x + rx * 1.2, top = point.y - ry * 1.2, bottom = point.y + ry * 1.2;
    const startX = Math.ceil((left + g.originX) / g.spacing) * g.spacing - g.originX;
    const startY = Math.ceil((top + g.originY) / g.spacing) * g.spacing - g.originY;
    // The wave front itself, faintly, so the energy reads between sparse dots.
    if (!reduced && progress * 1.2 <= 1.15) {
      context.strokeStyle = `rgb(${RIPPLE.join(' ')} / ${(.22 * fade).toFixed(3)})`;
      context.lineWidth = 1.5;
      context.beginPath();
      context.ellipse(point.x, point.y, Math.max(.1, rx * progress * 1.2), Math.max(.1, ry * progress * 1.2), 0, 0, Math.PI * 2);
      context.stroke();
    }
    for (let y = startY; y <= bottom; y += g.spacing) {
      for (let x = startX; x <= right; x += g.spacing) {
        const dx = (x - point.x) / rx, dy = (y - point.y) / ry, r = Math.hypot(dx, dy);
        if (r > 1.15) continue;
        // Reduced motion: one soft glow over the area instead of a moving front.
        const energy = reduced ? (1 - r / 1.15) * fade * .7
          : waves.reduce((sum, [front, gain]) => sum + gain * Math.exp(-(((r - front) / .15) ** 2)), 0) * fade;
        if (energy < .03) continue;
        const push = reduced || !r ? 0 : energy * g.spacing * .18;
        const px = x + (dx / r || 0) * push, py = y + (dy / r || 0) * push;
        const size = g.size * (1 + Math.min(1.3, energy) * 3);
        context.fillStyle = `rgb(${RIPPLE.join(' ')} / ${Math.min(1, energy * 1.1)})`;
        context.beginPath();
        context.arc(px, py, size / 2 + .4, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  function tick() {
    frame = null;
    fit();
    const now = performance.now(), reduced = reducedMotion();
    for (const burst of bursts) {
      const age = now - burst.started;
      if (age >= HEART_BURST_MS) { burst.element.remove(); bursts.delete(burst); continue; }
      const point = project(burst.x, burst.y);
      burst.element.style.visibility = point ? '' : 'hidden';
      if (!point) continue;
      burst.element.style.transform = `translate(${point.x}px, ${point.y}px)`;
      ripple(point, age, reduced);
    }
    if (bursts.size) frame = requestAnimationFrame(tick);
  }
  return {
    burst(x, y) {
      const { height } = cell(), reduced = reducedMotion();
      const element = document.createElement('div');
      element.className = 'heart-burst';
      element.style.setProperty('--lift', `${height / 2}px`);
      const count = reduced ? 1 : FLOATERS;
      // Hearts leave one after another in a shuffled order, not as a row.
      const order = [...Array(count).keys()].sort(() => Math.random() - .5);
      for (let index = 0; index < count; index++) {
        const heart = document.createElement('i');
        heart.className = 'heart-float';
        heart.textContent = '♥';
        const spread = reduced ? 0 : (index - (count - 1) / 2) / ((count - 1) / 2); // −1 … 1
        heart.style.setProperty('--color', REDS[index % REDS.length]);
        heart.style.setProperty('--x', `${(spread * .8 + (Math.random() - .5) * .4) * height}px`);
        heart.style.setProperty('--drift', `${(spread * .6 + (Math.random() - .5) * 1.2) * height}px`);
        heart.style.setProperty('--rise', `${(3 + Math.random() * 2.2) * height}px`);
        heart.style.setProperty('--size', `${(reduced ? 18 : 10 + Math.random() * 11).toFixed(1)}px`);
        heart.style.setProperty('--delay', `${reduced ? 0 : Math.round(order[index] * 90 + Math.random() * 60)}ms`);
        heart.style.setProperty('--duration', `${reduced ? 700 : FLOAT_MS - Math.round(Math.random() * 250)}ms`);
        element.append(heart);
      }
      host.append(element);
      bursts.add({ x, y, element, started: performance.now() });
      if (!frame) frame = requestAnimationFrame(tick);
      return element;
    },
    get count() { return bursts.size; },
  };
}
