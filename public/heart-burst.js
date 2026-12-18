// A heart radiates from a cursor over the shared HEART_REACH ellipse. Each burst
// is anchored to a world cell and re-projected every frame, so it stays on the
// text it touched while the camera moves.
import { HEART_REACH } from '../shared/heart.js';

export const HEART_BURST_MS = 900;
const SPOKES = 10;

export function createHeartBursts(host, { project, cell, reducedMotion }) {
  const bursts = new Set();
  let frame = null;
  function place(burst) {
    const point = project(burst.x, burst.y);
    if (!point) { burst.element.style.visibility = 'hidden'; return; }
    burst.element.style.visibility = '';
    burst.element.style.transform = `translate(${point.x}px, ${point.y}px)`;
  }
  function tick() {
    frame = null;
    const now = performance.now();
    for (const burst of bursts) {
      if (now - burst.started >= HEART_BURST_MS) { burst.element.remove(); bursts.delete(burst); }
      else place(burst);
    }
    if (bursts.size) frame = requestAnimationFrame(tick);
  }
  return {
    burst(x, y, color) {
      const { width, height } = cell();
      const element = document.createElement('div');
      element.className = 'heart-burst';
      element.style.setProperty('--heart', color);
      element.style.setProperty('--reach-x', `${HEART_REACH.cols * width}px`);
      element.style.setProperty('--reach-y', `${HEART_REACH.rows * height}px`);
      const ring = document.createElement('i');
      ring.className = 'heart-ring';
      element.append(ring);
      if (!reducedMotion()) {
        for (let index = 0; index < SPOKES; index++) {
          const angle = (index / SPOKES) * Math.PI * 2 + Math.PI / SPOKES;
          const heart = document.createElement('i');
          heart.className = 'heart-spark';
          heart.textContent = '♥';
          heart.style.setProperty('--dx', `${Math.cos(angle) * HEART_REACH.cols * width}px`);
          heart.style.setProperty('--dy', `${Math.sin(angle) * HEART_REACH.rows * height}px`);
          element.append(heart);
        }
      }
      host.append(element);
      const burst = { x, y, element, started: performance.now() };
      bursts.add(burst);
      place(burst);
      if (!frame) frame = requestAnimationFrame(tick);
      return element;
    },
    get count() { return bursts.size; },
  };
}
