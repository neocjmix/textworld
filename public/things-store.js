// Thing sprites kept between visits. Building a 3D model is the expensive
// part of drawing a thing (tens of milliseconds of geometry per building),
// and the result is a pure function of the model, its options, the style and
// the scale. The first render of each sprite (black lines; colour is a tint)
// is stored in Cache Storage under the asset version and style, so a later
// visit blits it at once. A new deploy or style starts a new store and the old
// one is dropped, so a changed model is never shown stale.
const PREFIX = 'textworld-things-', MAX = 1500;

// A short, stable name for a long sprite key (64-bit FNV-1a as two halves).
function digest(text) {
  let a = 0x811c9dc5, b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519) ^ (b >>> 15); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Opens the store for this version; null where Cache Storage is unavailable. */
export async function openSpriteStore(version) {
  try {
    if (!version || typeof caches === 'undefined' || typeof createImageBitmap !== 'function') return null;
    const name = PREFIX + digest(version);
    for (const old of await caches.keys()) if (old.startsWith(PREFIX) && old !== name) caches.delete(old).catch(() => {});
    const cache = await caches.open(name);
    const url = id => `/__things/${digest(id)}`;
    const known = new Set((await cache.keys()).map(r => new URL(r.url).pathname));
    return {
      has: id => known.has(url(id)),
      get size() { return known.size; },
      /** The stored sprite, or null if it went missing (the caller renders it again). */
      async get(id) {
        try {
          const response = await cache.match(url(id));
          if (!response) { known.delete(url(id)); return null; }
          const meta = JSON.parse(response.headers.get('x-sprite'));
          return { ...meta, canvas: await createImageBitmap(await response.blob()) };
        } catch { known.delete(url(id)); return null; }
      },
      put(id, sp) {
        if (known.size >= MAX || known.has(url(id)) || !sp.canvas.toBlob) return;
        known.add(url(id));
        sp.canvas.toBlob(blob => {
          if (!blob) { known.delete(url(id)); return; }
          cache.put(url(id), new Response(blob, { headers: { 'content-type': 'image/png', 'x-sprite': JSON.stringify({ ox: sp.ox, oy: sp.oy, ppu: sp.ppu }) } }))
            .catch(() => known.delete(url(id)));
        }, 'image/png');
      },
    };
  } catch { return null; }
}
