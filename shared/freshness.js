/** Relative last-change age; no wall-clock timestamps leave the server. */
// Ink stays full for the first half of a glyph's fifteen-minute life, then
// fades in even 90-second steps. A client recomputes bands every second, so a
// step is a repaint, not a packet.
export const FRESHNESS = Object.freeze([
  { name: 'now', until: 450000, opacity: 1 },
  { name: 'recent', until: 540000, opacity: .86 },
  { name: 'minutes', until: 630000, opacity: .72 },
  { name: 'earlier', until: 720000, opacity: .58 },
  { name: 'late', until: 810000, opacity: .44 },
  { name: 'old', until: Infinity, opacity: .3 },
]);
// Public ink uses the fainter of its event stage and its final clock fade.
export const STAGE_OPACITY = Object.freeze([1, .86, .72, .58, .44, .3]);
// The last five half-hours, shortened for worlds whose entire life is
// under five hours. No clock overlay on older servers without a backstop.
export function expiryStage(stamp, now, backstopMs) {
  if (!Number.isFinite(stamp) || !Number.isFinite(backstopMs) || backstopMs <= 0) return 0;
  const step = Math.min(30 * 60_000, backstopMs / 10);
  const last = STAGE_OPACITY.length - 1;
  const left = Math.ceil((stamp + backstopMs - now) / step);
  return Math.max(0, Math.min(last, last + 1 - left));
}
// Erased cells show a faint mark for three minutes, whatever the ink bands are.
export const MARK_VISIBLE_MS = 180000;
export const markVisibleAt = (updatedAt, now) => Number.isFinite(updatedAt) && now - updatedAt < MARK_VISIBLE_MS;
// Glyphs live for fifteen minutes (three during early testing).
export const EXPIRY_AGE_MS = 15 * 60_000;
export function freshness(updatedAt, now) {
  if (!Number.isFinite(updatedAt)) return 'old';
  const age = Math.max(0, now - updatedAt);
  return FRESHNESS.find(band => age < band.until).name;
}
export function freshnessStyle(name) { return FRESHNESS.find(band => band.name === name) || FRESHNESS.at(-1); }
