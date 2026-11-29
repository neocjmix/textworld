// Sample once per painted frame. The visible clip can follow the raw OS
// geometry; only a corroborated movement should change the camera destination.
const median = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
const watchMs = 650;

export function createKeyboardViewport() {
  let layoutWidth = 0, resting = 0, previousRaw = 0, olderRaw = 0;
  let previousHeight = 0, changedAt = 0, sameFrames = 0;
  let visible = false, openedAt = 0, openHeight = null, measuredInset = 0;
  let openingUntil = 0, closedAt = -Infinity;
  return {
    watchMs,
    touch(now) { if (!visible) openingUntil = now + watchMs; },
    blur() { openingUntil = 0; },
    sample({ width, height: raw, layoutHeight, pageScale, focused, docked, margin, reduced }, now) {
      const rotated = width !== layoutWidth;
      if (rotated) {
        resting = visible && pageScale ? Math.max(raw, layoutHeight) : raw;
        layoutWidth = width; openHeight = null; measuredInset = 0; openingUntil = 0;
        olderRaw = previousRaw = raw; closedAt = -Infinity;
      }
      const height = reduced ? raw : median(olderRaw, previousRaw, raw);
      olderRaw = previousRaw; previousRaw = raw;
      if (height !== previousHeight || rotated) {
        previousHeight = height; changedAt = now; sameFrames = 0;
      } else sameFrames++;
      const steady = sameFrames >= 3 && now - changedAt >= 80;
      const sinceClose = now - closedAt;
      if (pageScale && (height > resting || (!visible && !focused && sinceClose >= watchMs))) resting = height;
      const loss = resting - height, wasVisible = visible;
      const entry = Math.max(90, resting * .17);
      // On dismissal Safari can restore its toolbar. The remaining loss may
      // be larger than the noise floor, but small compared to this keyboard.
      const exit = Math.min(entry, Math.max(60, resting * .09, openHeight === null ? 0 : (resting - openHeight) * .38));
      const threshold = visible ? exit : entry;
      visible = (focused || visible) && (pageScale ? docked || loss > threshold : visible);
      if (!wasVisible && visible) { openedAt = now; openingUntil = 0; }
      if (wasVisible && !visible) { openHeight = null; closedAt = now; }
      if (!visible && Number.isFinite(closedAt) && steady && now - closedAt >= 200 && pageScale && openingUntil <= now) {
        resting = height; closedAt = -Infinity;
      }

      const typingY = h => Math.max(h / 2, h - margin);
      const restY = resting * .43;
      const knownHeight = resting - measuredInset;
      const lead = measuredInset ? Math.max(-13, Math.min(13, typingY(knownHeight) - restY)) : 0;
      let anchor = (focused || now - closedAt < watchMs) && pageScale ? restY : height * .43;
      let controlsHeight = height, measuring = false;
      if (visible) {
        // An intermediate shelf can stay still for several paints. Only
        // travel below the resting cell once the opening slide has landed.
        const landed = openHeight !== null || now - openedAt >= 280 || height === knownHeight || typingY(height) <= restY;
        const largeRise = openHeight !== null && height - openHeight > Math.max(60, (resting - openHeight) * .30);
        const confirmed = reduced || (steady && landed && (!largeRise || now - changedAt >= 240));
        if (confirmed && focused && pageScale) { openHeight = height; measuredInset = Math.max(0, loss); }
        const base = openHeight === null ? restY + lead : typingY(openHeight);
        if (!pageScale || reduced) anchor = typingY(height);
        else if (openHeight !== null && !focused && height > openHeight) {
          // Blur alone also happens during a focus handoff with the keyboard
          // still up. Follow dismissal only by the distance it actually uncovers.
          const progress = Math.min(1, (height - openHeight) / Math.max(1, resting - openHeight));
          anchor = base + (restY - base) * progress;
        } else {
          anchor = Math.min(base, typingY(height));
        }
        measuring = pageScale && focused && !confirmed;
      } else if (focused && openingUntil > now && measuredInset && pageScale && !reduced) {
        anchor = restY + lead;
        controlsHeight = Math.min(height, Math.max(knownHeight, resting - 88));
      }
      return { anchor, controlsHeight, visible, resting, measuring, open: visible && openHeight !== null };
    },
  };
}
