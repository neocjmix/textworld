// Builds keyword-thing models off the main thread. Making a model's geometry
// is the expensive part of drawing a thing (tens of milliseconds for a
// building); here it costs the page no frames. The geometry's arrays are
// transferred back and turned into a BufferGeometry for rendering
// (things-render-3d.js), which falls back to building in place without a worker.
import { KINDS, PIECES } from './things-3d.js';

self.onmessage = ({ data: { key, kind, seed, opts } }) => {
  try {
    const { geometry } = (PIECES[kind] ?? KINDS[kind].make)(seed, opts ?? {});
    const attributes = {}, buffers = new Set();
    for (const [name, a] of Object.entries(geometry.attributes)) {
      attributes[name] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
      buffers.add(a.array.buffer);
    }
    const index = geometry.index ? geometry.index.array : null;
    if (index) buffers.add(index.buffer);
    self.postMessage({ key, attributes, index }, [...buffers]);
  } catch (error) {
    self.postMessage({ key, error: String(error?.message || error) });
  }
};
