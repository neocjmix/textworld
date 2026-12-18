// Browser protocol version. 3: binary region snapshots and per-tick frame
// batches (shared/regions.js); JSON text only for ACKs, errors, profile
// acknowledgements and subscription lists. Older clients are asked to reload.
// 4: cell rows may carry an event-weathering display stage (world laws 3.1).
export const WIRE_VERSION = 4;
