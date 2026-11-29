// A visualViewport resize can describe one frame of a slide or its final
// position. Only remember a docked keyboard after observing a settled size.
export function createKeyboardViewport() {
  let width = 0, resting = 0, previousHeight = 0, changedAt = 0, sameFrames = 0;
  let visible = false, measuredInset = 0, openingUntil = 0, closingUntil = 0;
  const watchMs = 650;
  return {
    watchMs,
    touch(now) {
      closingUntil = 0;
      if (!visible) openingUntil = now + watchMs;
    },
    focus() { closingUntil = 0; },
    blur(now) { openingUntil = 0; closingUntil = visible ? now + watchMs : 0; },
    sample({ width: w, height, layoutHeight, pageScale, focused, docked, margin, reduced }, now) {
      const rotated = w !== width;
      if (rotated) {
        resting = visible && pageScale ? Math.max(height, layoutHeight) : height;
        width = w; measuredInset = 0; openingUntil = 0; closingUntil = 0;
      }
      if (height !== previousHeight || rotated) { previousHeight = height; changedAt = now; sameFrames = 0; }
      else sameFrames++;
      const steady = sameFrames >= 3 && now - changedAt >= 80;
      if (pageScale && (height > resting || (!focused && !visible && closingUntil <= now))) resting = height;
      const loss = resting - height;
      const threshold = visible ? Math.max(60, resting * .09) : Math.max(90, resting * .17);
      visible = (focused || visible) && (pageScale ? docked || loss > threshold : visible);
      if (visible) openingUntil = 0;
      if (focused && visible && steady && pageScale) measuredInset = Math.max(0, loss);

      const typingY = h => Math.max(h / 2, h - margin);
      const restY = resting * .43;
      let anchor = visible ? typingY(height) : height * .43, controlsHeight = height;
      if (pageScale && (focused || closingUntil > now || visible)) {
        const anticipating = !reduced && focused && openingUntil > now && measuredInset > 0;
        if (closingUntil > now && !reduced) {
          anchor = restY; controlsHeight = resting;
        } else if (visible && (reduced || steady)) {
          anchor = typingY(height);
        } else if (visible || anticipating) {
          // Opening heights fall through many values. Chasing each one's
          // bottom would first send the map down and then back up. Approach
          // the edge as it reaches us. A different input language or an
          // attached keyboard can make the previous measurement stale.
          const knownHeight = resting - measuredInset;
          const lead = measuredInset ? Math.max(-13, Math.min(13, typingY(knownHeight) - restY)) : 0;
          anchor = Math.min(typingY(height), restY + lead);
          if (anticipating) controlsHeight = Math.min(height, Math.max(knownHeight, resting - 88));
        } else {
          anchor = restY;
        }
      }
      return { anchor, controlsHeight, visible, resting, measuring: visible && !steady && pageScale };
    },
  };
}
