// Sample once per painted frame. The map, camera and controls share the
// same keyboard geometry, including while WebKit reports conflicting sizes.
const median = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
const watchMs = 650;
const confirmStepMs = 240;

export function createKeyboardViewport() {
  let layoutWidth = 0, resting = 0, previousRaw = 0, olderRaw = 0;
  let previousHeight = 0, changedAt = 0, sameFrames = 0;
  let visible = false, openedAt = 0, openHeight = null, measuredInset = 0;
  let dockHeight = null, smallerSince = null;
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
        dockHeight = null; smallerSince = null;
        olderRaw = previousRaw = raw; closedAt = -Infinity;
      }
      const reported = reduced || docked || !pageScale ? raw : median(olderRaw, previousRaw, raw);
      olderRaw = previousRaw; previousRaw = raw;
      if (Math.abs(reported - previousHeight) > 1 || rotated) {
        previousHeight = reported; changedAt = now; sameFrames = 0;
      } else sameFrames++;
      const steady = sameFrames >= 3 && now - changedAt >= 80;
      const sinceClose = now - closedAt;
      if (pageScale && (reported > resting || (!visible && !focused && sinceClose >= watchMs))) resting = reported;
      const loss = resting - reported, wasVisible = visible;
      const entry = Math.max(90, resting * .17);
      // On dismissal Safari can restore its toolbar. The remaining loss may
      // be larger than the noise floor, but small compared to this keyboard.
      const exit = Math.min(entry, Math.max(60, resting * .09, openHeight === null ? 0 : (resting - openHeight) * .38));
      const threshold = visible ? exit : entry;
      visible = (focused || visible) && (pageScale ? docked || loss > threshold : visible);
      if (!wasVisible && visible) { openedAt = now; openingUntil = 0; }
      if (wasVisible && !visible) { openHeight = null; closedAt = now; }
      if (!visible && Number.isFinite(closedAt) && steady && now - closedAt >= 200 && pageScale && openingUntil <= now) {
        resting = reported; closedAt = -Infinity;
      }

      const knownHeight = resting - measuredInset;
      let height = reported, pending = false;
      if (visible && pageScale) {
        // Safari can report a much shorter viewport for several paints
        // after the first dock. Hold the bounds through that second step.
        // Count elapsed time even as the candidate varies by fractional pixels.
        const reference = dockHeight ?? (measuredInset ? knownHeight : reported);
        if (!docked && reference - reported > Math.max(90, (resting - reference) * .30)) {
          smallerSince ??= now;
          pending = now - smallerSince < confirmStepMs;
        }
        if (pending) height = reference;
        else { dockHeight = reported; smallerSince = null; }
      } else { dockHeight = null; smallerSince = null; }

      const typingY = h => Math.max(h / 2, h - margin);
      const restY = resting * .43;
      const lead = measuredInset ? Math.max(-13, Math.min(13, typingY(knownHeight) - restY)) : 0;
      let anchor = (focused || now - closedAt < watchMs) && pageScale ? restY : height * .43;
      let controlsHeight = height, measuring = false, inputReady = false;
      if (visible) {
        // An intermediate shelf can stay still for several paints. Only
        // travel below the resting cell once the opening slide has landed.
        const landed = openHeight !== null || now - openedAt >= 280 || typingY(height) <= restY;
        const largeRise = openHeight !== null && height - openHeight > Math.max(60, (resting - openHeight) * .30);
        const confirmed = !pending && (docked || reduced || (steady && landed && (!largeRise || now - changedAt >= confirmStepMs)));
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
        // Moving a focused DOM caret outside the physical viewport can make
        // Safari scroll the document. Active composition uses its own surface
        // immediately; release the invisible touch host only after a stable dock.
        inputReady = openHeight !== null && !pending && (docked || (steady && now - changedAt >= confirmStepMs));
        measuring = pending || (pageScale && focused && !inputReady);
      } else if (focused && openingUntil > now && measuredInset && pageScale && !reduced) {
        anchor = restY + lead;
        controlsHeight = Math.min(height, Math.max(knownHeight, resting - 88));
      }
      // Composition can wake just one frame without a resize event. A new
      // raw reading still needs a second sample to reach the median.
      return { height: pageScale && (focused || wasVisible) ? height : raw,
        anchor, controlsHeight, visible, resting, measuring: measuring || reported !== raw, inputReady };
    },
  };
}
