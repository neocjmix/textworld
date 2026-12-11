// Browser protocol version. 3: binary region snapshots and per-tick frame
// batches (shared/regions.js); JSON text only for ACKs, errors, profile
// acknowledgements and subscription lists. Older clients are asked to reload.
export const WIRE_VERSION = 3;
