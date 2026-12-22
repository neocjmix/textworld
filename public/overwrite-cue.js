import { cellKey, wrap } from '../shared/world.js';

// Look only at the next few columns in the locally projected row. A Korean
// syllable can overwrite a neighbour even with the caret on an empty column.
// This is a preview, never a lock or a claim about what the server will accept.
export function nearbyInk(cells, cursor, width) {
  for (let offset = 0; offset < Math.min(6, width); offset++) {
    const x = wrap(cursor.x + offset, width);
    const cell = cells.get(cellKey(x, cursor.y));
    if (!cell) continue;
    if (cell.width === 0) {
      const lead = cells.get(cellKey(wrap(x - 1, width), cursor.y));
      if (lead?.width === 2 && lead.text?.trim() && cell.leadX === lead.x)
        return { start: offset - 1, columns: 2, direct: !offset };
    } else if (cell.text?.trim()) {
      return { start: offset, columns: cell.width === 2 ? 2 : 1, direct: !offset };
    }
  }
  return null;
}

// The underline stays on the first glyph at risk. The brief label lives
// outside the blended cursor layer and never intercepts a gesture.
export function createOverwriteCue(host) {
  const label = host.querySelector('span');
  let shown = null;
  return function update(next) {
    if (!next) {
      if (shown) { host.hidden = true; label.textContent = ''; shown = null; }
      return;
    }
    if (next.start !== shown?.start) host.style.setProperty('--ink-offset', next.start);
    if (next.columns !== shown?.columns) host.style.setProperty('--ink-span', next.columns);
    if (next.direct !== shown?.direct) {
      label.textContent = next.direct ? '여기 쓰면 덮어써요' : '옆 글이 덮일 수 있어요';
      host.hidden = false;
    }
    shown = next;
  };
}
