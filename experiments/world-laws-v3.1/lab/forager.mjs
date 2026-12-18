// External reference policy. A bite is only a proposal, never a delete operation.
// One pending request per nonoverlapping sector. Budget is spent on a warning.
export class Forager {
  constructor(step) {
    this.step = step;
    this.zones = new Map();
    this.warned = 0;
    this.bites = 0;
    this.charged = 0;
    this.bitWidth = 0;
    this.opened = 0;
    this.saved = 0;
  }
  earned(zone, width) {
    if (!this.step) return;
    let z = this.zones.get(zone);
    if (!z) this.zones.set(zone, z = {credit:0, pending:null});
    this.charged += width;
    z.credit = Math.min(this.step, z.credit + width);
  }
  invalidate(g) {
    const z = this.zones.get(g.zone);
    if (z?.pending?.group.includes(g)) z.pending = null;
  }
  clear() { this.zones.clear(); }
  resolve(world, changed) {
    const accepted = [];
    for (const z of this.zones.values()) {
      if (!z.pending) continue;
      const {group, w} = z.pending;
      if (!changed.has(w) && !group.some(g => g.r >= 9)) continue;
      const before = world.slots(w);
      if (before >= world.cfg.freePhrases || !group.every(g => world.has(g)) ||
          world.slots(w, group) <= before) { z.pending = null; continue; }
      if (group.every(g => g.r < 9)) continue;
      z.pending = null;
      if (group.some(g => g.r !== 9 || g.d || g.protected)) continue;
      accepted.push({group,w,before});
    }
    return accepted;
  }
  // Search only horizontal fragments whose disappearance would open a real slot.
  propose(world, changed) {
    if (!this.step) return;
    const picks = new Map();
    for (const w of changed) {
      if (w.large) continue;
      const candidates = [];
      for (const g of w.live) {
        const z = this.zones.get(g.zone);
        if (z && !z.pending && z.credit >= this.step && this.ok(g)) candidates.push(g);
      }
      if (!candidates.length) continue;
      const before = world.slots(w);
      if (before >= world.cfg.freePhrases) continue;
      for (const first of candidates) {
        const group = [];
        let width = 0, g = first;
        while (g && g.zone === first.zone && this.ok(g) && w.live.has(g) &&
               width + g.width <= 8 && !group.includes(g)) {
          width += g.width;
          group.push(g);
          if (world.slots(w, group) > before) {
            const prior = picks.get(first.zone);
            if (!prior || width < prior.width || (width === prior.width && first.r > prior.group[0].r))
              picks.set(first.zone, {w, group:group.slice(), width});
            break;
          }
          g = world.at(first.x + width, first.y);
        }
      }
    }
    for (const [zone, proposal] of picks) {
      const z = this.zones.get(zone);
      z.pending = proposal;
      z.credit = 0;
      this.warned++;
      for (const g of proposal.group) g.warned = true;
    }
  }
  ok(g) {
    return g.source === 'public' && !g.warned && g.r >= 7 && g.r <= 8 && !g.protected;
  }
}
