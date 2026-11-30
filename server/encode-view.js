// Cells in incremental views have already been filtered by this participant's
// view and CJK closure. Their immutable projections are shared across observers.
// Only these public records may contribute reusable wire bytes.
import { sections, cellColumns, peerColumns } from '../shared/wire.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';
const paletteIndices = new Map(PROFILE_COLORS.map((color, index) => [color.ink, index]));
const wireColor = color => paletteIndices.get(color) ?? color;
const wireColors = colors => Object.fromEntries(Object.entries(colors).map(([version, color]) => [version, wireColor(color)]));
const encodedRecords = new WeakMap(), compactCells = new WeakMap(), compactPeers = new WeakMap(), compactPalettePeers = new WeakMap();
const compactWorlds = new WeakMap();
const counters = { records: 0, reused: 0, compactViews: 0 };
export const encodingCounters = () => ({ ...counters });
function encodeRecord(record) {
  if (!Object.isFrozen(record)) return JSON.stringify(record);
  let encoded = encodedRecords.get(record);
  if (encoded === undefined) {
    encoded = JSON.stringify(record);
    encodedRecords.set(record, encoded);
  }
  return encoded;
}

function compactRecord(record, columns, cache, palette = false) {
  let encoded = Object.isFrozen(record) ? cache.get(record) : undefined;
  if (encoded !== undefined) { counters.reused++; return encoded; }
  encoded = JSON.stringify(columns.map(key => palette && key === 'color' ? wireColor(record[key]) : record[key]));
  counters.records++;
  if (Object.isFrozen(record)) cache.set(record, encoded);
  return encoded;
}
const compactCellList = cells => '[' + cells.map(cell => compactRecord(cell, cellColumns, compactCells)).join(',') + ']';
const compactPeerList = (peers, palette = false) => '[' + peers.map(peer => compactRecord(peer, peerColumns, palette ? compactPalettePeers : compactPeers, palette)).join(',') + ']';
const pointList = points => JSON.stringify(points.map(({ x, y }) => [x, y]));
const markList = marks => JSON.stringify(marks.map(({ x, y, version }) => [x, y, version]));

function compactObservation(o, palette = false) {
  const values = [];
  let mask = 0;
  for (let i = 0; i < sections.length; i++) {
    const key = sections[i], value = o[key];
    if (!value || !(Array.isArray(value) ? value.length : Object.keys(value).length)) continue;
    mask |= 1 << i;
    values.push(key === 'cells' ? compactCellList(value) : key === 'peers' ? compactPeerList(value, palette)
      : key === 'colors' && palette ? JSON.stringify(wireColors(value))
      : key === 'forget' || key === 'unmark' ? pointList(value) : key === 'marks' ? markList(value) : JSON.stringify(value));
  }
  const { x, y, cols, rows } = o.view;
  return `[${o.revision},${o.partial ? 1 : 0},${o.reset ? 1 : 0},${JSON.stringify([x, y, cols, rows])},${mask}`
    + (values.length ? ',' + values.join(',') : '') + ']';
}

export function encodeCompactView(message, palette = false) {
  counters.compactViews++;
  const w = message.world;
  let metadata = Object.isFrozen(w) ? compactWorlds.get(w) : undefined;
  if (metadata === undefined) {
    metadata = JSON.stringify([w.width, w.height, w.epoch, w.textLayout]);
    if (Object.isFrozen(w)) compactWorlds.set(w, metadata);
  }
  return '[' + metadata + ',' + compactObservation(message.observation, palette) + ']';
}

export function encodeCompactSnapshot(message, palette = false) {
  const { type, cells, peers, marks, patch, ...metadata } = message;
  if (palette && metadata.colors) metadata.colors = wireColors(metadata.colors);
  const contents = patch ? 'null,' + compactObservation(patch, palette)
    : compactCellList(cells) + ',' + compactPeerList(peers, palette) + ',' + markList(marks || []);
  return '["tw1","s",' + JSON.stringify(metadata) + ',' + contents + ']';
}

export function encodeView(message) {
  if (!message.observation?.partial || !message.observation.cells.length) return JSON.stringify(message);
  const { observation, ...envelope } = message;
  const { cells, ...metadata } = observation;
  // Encode keys, text, peer names and every other value with JSON.stringify.
  // Only the fixed structural punctuation is assembled here.
  const fields = JSON.stringify(envelope).slice(0, -1);
  const contents = JSON.stringify(metadata).slice(0, -1);
  return fields + ',"observation":' + contents + ',"cells":[' + cells.map(encodeRecord).join(',') + ']}}';
}


// A simultaneous resize sends different rectangles of the same cell and cursor records.
export function encodeSnapshot(message) {
  const { cells, peers, ...metadata } = message;
  return JSON.stringify(metadata).slice(0, -1)
    + ',"cells":[' + cells.map(encodeRecord).join(',') + '],"peers":[' + peers.map(encodeRecord).join(',') + ']}';
}
