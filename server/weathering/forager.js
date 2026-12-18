// Scavenger policy for world laws 3.1. It never deletes anything: it earns a
// budget from glyphs that reached rank 7, announces one short fragment per
// 32x16 sector, and later grants a single extra step (d = 1) when separate
// public writing has carried every announced glyph to rank 9 together.
// The weathering pass asks for proposals; the server performs any deletion.
export class Forager {
  constructor(every) {
    this.every = every;
    this.sectors = new Map();   // sector key -> { credit, pending: { group, window } | null }
    this.warnings = 0;
    this.bites = 0;
  }
  clear() { this.sectors.clear(); }
  earn(sector, width) {
    if (!this.every) return;
    let state = this.sectors.get(sector);
    if (!state) this.sectors.set(sector, state = { credit: 0, pending: null });
    state.credit = Math.min(this.every, state.credit + width);
  }
  forget(glyph) {
    const state = this.sectors.get(glyph.sector);
    if (state?.pending?.group.includes(glyph)) state.pending = null;
  }
  eligible(glyph) {
    return glyph.source === 'public' && !glyph.warned && glyph.r >= 7 && glyph.r <= 8 && !glyph.protected;
  }
  /** Pending announcements whose group may now be bitten. */
  ready(policy, dirty) {
    const bites = [];
    for (const state of this.sectors.values()) {
      const pending = state.pending;
      if (!pending) continue;
      const { group, window } = pending;
      if (!dirty.has(window) && !group.some(glyph => glyph.r >= 9)) continue;
      const before = policy.room(window);
      if (before >= policy.profile.freePhrases || !group.every(glyph => policy.alive(glyph))
        || policy.room(window, group) <= before) { state.pending = null; continue; }
      if (group.every(glyph => glyph.r < 9)) continue;
      state.pending = null;
      if (group.some(glyph => glyph.r !== 9 || glyph.d || glyph.protected)) continue;
      bites.push(group);
    }
    return bites;
  }
  /** Announce at most one fragment per sector whose removal would open room. */
  announce(policy, dirty) {
    if (!this.every) return [];
    const picks = new Map();
    for (const window of dirty) {
      if (window.large) continue;
      const candidates = [];
      for (const glyph of window.live) {
        const state = this.sectors.get(glyph.sector);
        if (state && !state.pending && state.credit >= this.every && this.eligible(glyph)) candidates.push(glyph);
      }
      if (!candidates.length) continue;
      const before = policy.room(window);
      if (before >= policy.profile.freePhrases) continue;
      for (const first of candidates) {
        const group = [];
        let width = 0, glyph = first;
        while (glyph && glyph.sector === first.sector && this.eligible(glyph) && window.live.has(glyph)
          && width + glyph.width <= 8 && !group.includes(glyph)) {
          width += glyph.width;
          group.push(glyph);
          if (policy.room(window, group) > before) {
            const prior = picks.get(first.sector);
            if (!prior || width < prior.width || (width === prior.width && first.r > prior.group[0].r))
              picks.set(first.sector, { window, group: group.slice(), width });
            break;
          }
          glyph = policy.at(first.x + width, first.y);
        }
      }
    }
    const announced = [];
    for (const [sector, pick] of picks) {
      const state = this.sectors.get(sector);
      state.pending = { group: pick.group, window: pick.window };
      state.credit = 0;
      this.warnings++;
      for (const glyph of pick.group) { glyph.warned = true; announced.push(glyph); }
    }
    return announced;
  }
}
