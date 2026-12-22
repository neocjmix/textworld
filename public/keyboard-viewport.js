// The CSS containing block is independent of the visual viewport and of the
// clip we apply to the map. Compare their behaviour, not the browser name.
const median = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
const confirmationMs = 240;

export function createKeyboardViewport() {
  let widthBefore = 0, restLayout = 0, resting = 0, olderVisual = 0, previousVisual = 0;
  let visible = false, layoutFailed = false, mismatchSince = null, dropSince = null;
  let accepted = null, droppingLayout = false, blurHeight = null;
  let anchor = 0, lastCandidate = 0, changedAt = 0, placement = 'reading', rotatedDock = null;
  return {
    watchMs: 650,
    blur() { blurHeight = visible ? accepted : null; },
    sample({ width, height: raw, layoutHeight, pageScale, focused, docked, margin, room=margin, reduced }, now) {
      const rotated = width !== widthBefore;
      if (rotated || (!visible && !focused && pageScale)) {
        rotatedDock = rotated && focused && visible && placement === 'layout' && Math.abs(raw - layoutHeight) <= 1
          ? layoutHeight : null;
        restLayout = layoutHeight;
        resting = rotated && visible ? layoutHeight : Math.min(layoutHeight, raw);
        olderVisual = previousVisual = raw;
        accepted = null; dropSince = mismatchSince = blurHeight = null; layoutFailed = false;
        anchor = resting * .43; widthBefore = width;
      }
      if (pageScale && !docked) {
        restLayout = Math.max(restLayout, layoutHeight);
        resting = Math.max(resting, Math.min(raw, layoutHeight));
      }
      const visual = reduced || docked ? raw : median(olderVisual, previousVisual, raw);
      olderVisual = previousVisual; previousVisual = raw;
      if (!pageScale) return { height: raw, controlsHeight: raw, anchor: visible ? Math.max(raw * .5, raw - room) : raw * .43,
        resting, visible, placement: 'zoom', measuring: false, inputReady: false };

      const active = focused || visible;
      if (rotatedDock !== null && layoutHeight > rotatedDock + 1) rotatedDock = null;
      const layoutShrank = active && (layoutHeight < restLayout - 1 || rotatedDock !== null);
      const mismatch = layoutShrank && !layoutFailed && !docked && raw < layoutHeight - 1;
      mismatchSince = mismatch ? (mismatchSince ?? now) : null;
      const staleLayout = mismatchSince !== null && now - mismatchSince >= confirmationMs;
      const useLayout = layoutShrank && !layoutFailed && !staleLayout && !docked;
      let height = useLayout ? layoutHeight : Math.min(layoutHeight, visual);
      if (docked) height = Math.min(layoutHeight, raw);
      if (Math.abs(height - lastCandidate) > 1 || rotated) { lastCandidate = height; changedAt = now; }
      const quiet = now - changedAt;
      if (focused) blurHeight = null;
      const dismissed = !focused && blurHeight !== null && height > blurHeight + 1 && quiet >= 100;
      visible = active && !dismissed && (layoutShrank || docked || height < resting - 1);
      let pending = false, inputReady = false;
      placement = 'reading';
      if (visible) {
        // The first measured opening may be any size. Only corroborate an
        // abrupt *second* contraction; gradual slides and candidate rows pass.
        const abrupt = accepted !== null && accepted - height > Math.max(margin, (resting - accepted) * .30);
        if (!docked && !staleLayout && abrupt) {
          if (dropSince === null) { dropSince = now; droppingLayout = useLayout; }
          pending = now - dropSince < confirmationMs;
        } else if (dropSince !== null && droppingLayout && useLayout) {
          // The layout itself contracted and returned. Its bottom is no
          // longer a sound camera anchor for this opening.
          layoutFailed = true;
        }
        if (pending) height = accepted;
        else { accepted = height; dropSince = null; }
        placement = docked ? 'keyboard' : useLayout && !layoutFailed ? 'layout' : 'reveal';
        const bottom = Math.max(height / 2, height - room);
        const alignDelay = bottom - anchor > margin ? confirmationMs : reduced ? 0 : 100;
        if (placement === 'reveal') anchor = Math.min(anchor, bottom);
        // The layout clip applies immediately. Moving a readable cell down
        // can wait for the first size to settle; revealing a covered cell cannot.
        else if (!pending && focused && (bottom <= anchor || (!mismatch && quiet >= alignDelay))) anchor = bottom;
        inputReady = !pending && (docked || quiet >= confirmationMs) && height <= raw + 1;
      } else {
        if (dismissed || !focused) {
          restLayout = layoutHeight; resting = Math.min(layoutHeight, height);
        }
        anchor = resting * .43;
        accepted = null; layoutFailed = false; dropSince = mismatchSince = blurHeight = rotatedDock = null;
      }
      return { height, controlsHeight: height, anchor, resting, visible, placement, inputReady,
        measuring: pending || (mismatch && !staleLayout) || (!useLayout && visual !== raw)
          || (visible && ((focused && quiet < confirmationMs) || (!focused && blurHeight !== null && quiet < 100))) };
    },
  };
}
