// World laws 3.1: event weathering. A side-effect-free policy that consumes
// normalized, accepted engine changes and answers which glyphs have aged out.
// It never mutates the world: the server turns its answers into conditional
// deletions (constitution §10, "policy belongs outside the engine").
//
// Time does not age text here. Only later public ink in the same window does.
// Rank R grows with the public ink written after a glyph in each of the eight
// overlapping windows that contain it; a heart (h) buys two steps once; the
// scavenger may add one (d). Visible age K = max(0, R - h + d): 0-4 full ink,
// 5-9 fading, 10 gone.
import { Forager } from './forager.js';

export const PHRASE = 16;
export const RULES_VERSION = '3.1';
// Experimental coefficients are frozen with the rules version.
export const PROFILE = Object.freeze({
  memoryLines: 10, writerHeadroom: .8, freePhrases: 2, careSteps: 2, forageEvery: 64,
  countSpan: 1, contextSpan: .75, relief: 2.5, elastic: .5, rowGuard: true, renewedGrace: true,
  limit: Math.floor(4096 * 2048 * .04),
});
export const OPACITY = Object.freeze([1, 1, 1, 1, 1, .86, .72, .58, .44, .3]);
export const ageOf = glyph => Math.max(0, glyph.r - glyph.h + glyph.d);
/** Display stage: 0 full ink, 1-5 the fading steps. Only stage changes are published. */
export const stageOf = glyph => Math.max(0, Math.min(5, ageOf(glyph) - 4));
export { STAGE_OPACITY } from '../../shared/freshness.js';
const mod = (n, size) => ((n % size) + size) % size;

export function validateProfile(profile) {
  const p = profile;
  const ok = Number.isSafeInteger(p.memoryLines) && p.memoryLines >= 8 && p.memoryLines <= 16
    && p.writerHeadroom >= .6 && p.writerHeadroom <= .95
    && Number.isSafeInteger(p.freePhrases) && p.freePhrases >= 1 && p.freePhrases <= 4
    && Number.isSafeInteger(p.careSteps) && p.careSteps >= 0 && p.careSteps <= 2
    && Number.isSafeInteger(p.forageEvery) && (p.forageEvery === 0 || p.forageEvery >= 32 && p.forageEvery <= 256)
    && p.countSpan > 0 && p.countSpan <= 2 && p.contextSpan >= .5 && p.contextSpan <= 1
    && p.relief >= 2 && p.relief <= 3 && p.elastic >= 0 && p.elastic <= 1
    && typeof p.rowGuard === 'boolean' && typeof p.renewedGrace === 'boolean'
    && Number.isSafeInteger(p.limit) && p.limit >= 1;
  if (!ok) throw new RangeError('Invalid weathering profile');
  return p;
}

export class Weathering {
  constructor({ width, height, epoch = 0, seq = 0, profile = {} } = {}) {
    this.profile = Object.freeze(validateProfile({ ...PROFILE, ...profile }));
    this.forager = new Forager(this.profile.forageEvery);
    // Glyphs whose stored state (r, h, d, warned, grace) changed; the caller drains it.
    this.mutated = new Set();
    this.reset(width, height, epoch, seq);
  }
  reset(width, height, epoch, seq) {
    this.width = width; this.height = height; this.epoch = epoch; this.seq = seq;
    this.grid = new Map();       // integer address -> glyph (both columns of a wide glyph)
    this.glyphs = new Set();
    this.latestVersion = 0; this.outOfOrder = false;
    this.windows = new Map();
    this.ink = 0; this.automatic = 0;
    this.forager.clear();
    this.stats = { written: 0, overwrite: 0, weather: 0, bite: 0, limit: 0, care: 0, blocked: 0 };
  }
  address(x, y) { return mod(y, this.height) * this.width + mod(x, this.width); }
  at(x, y) { return this.grid.get(this.address(x, y)); }
  alive(glyph) { return this.glyphs.has(glyph); }
  sector(x, y) { return Math.floor(x / 32) + ':' + Math.floor(y / 16); }

  /** The eight windows (four 32x16, four 64x32, each overlapping by half) holding a head. */
  windowsAt(x, y) {
    const out = [];
    for (const step of [16, 32]) {
      const nx = Math.max(2, Math.round(this.width / step)), ny = Math.max(2, Math.round(this.height / (step / 2)));
      const i = Math.floor(x * nx / this.width), j = Math.floor(y * ny / this.height);
      for (let a = i; a >= i - 1; a--) for (let b = j; b >= j - 1; b--) {
        const u = mod(a, nx), v = mod(b, ny), id = step * 0x40000000 + u * 0x8000 + v;
        let window = this.windows.get(id);
        if (!window) {
          const x0 = Math.ceil(u * this.width / nx), y0 = Math.ceil(v * this.height / ny);
          const width = Math.ceil((u + 2) * this.width / nx) - x0, height = Math.ceil((v + 2) * this.height / ny) - y0;
          window = { id, x: x0, y: y0, width, height, large: step === 32, live: new Set(),
            B: Math.round(this.profile.memoryLines * PHRASE * Math.sqrt(width * height / 512)), relief: this.profile.relief };
          this.windows.set(id, window);
        }
        out.push(window);
      }
    }
    return out;
  }
  /** Number of disjoint runs of `length` free columns, row by row. */
  room(window, ignore = null, length = PHRASE, publicOnly = false, stop = Infinity) {
    let count = 0;
    for (let row = 0; row < window.height; row++) {
      const base = mod(window.y + row, this.height) * this.width;
      let run = 0;
      for (let col = 0; col < window.width; col++) {
        const glyph = this.grid.get(base + mod(window.x + col, this.width));
        if (glyph && (!publicOnly || glyph.source === 'public') && !ignore?.includes(glyph)) run = 0;
        else if (++run === length) { count++; if (count >= stop) return count; run = 0; }
      }
    }
    return count;
  }
  /** Room guidance. J is advice only: never a permission or an admission rule. */
  view(x, y, large = false, online = null) {
    const window = this.windowsAt(mod(x, this.width), mod(y, this.height)).find(w => w.large === large);
    const V = this.room(window), B = window.B, seen = new Set(), list = [...window.live];
    let n = 0;
    for (let j = list.length - 1; j >= 0 && n < this.profile.countSpan * B;) {
      const version = list[j].version;
      do {
        const glyph = list[j--];
        if (!online || online.has(glyph.author)) seen.add(glyph.author);
        n += glyph.width;
      } while (j >= 0 && list[j].version === version);
    }
    const A = seen.size;
    const J = Math.max(0, Math.min(Math.floor(V / this.profile.freePhrases), Math.floor(this.profile.writerHeadroom * B / PHRASE) - A));
    return { V, A, B, J };
  }

  place(glyph) {
    if (glyph.version < this.latestVersion) this.outOfOrder = true;
    this.latestVersion = Math.max(this.latestVersion, glyph.version);
    this.glyphs.add(glyph);
    for (let column = 0; column < glyph.width; column++) this.grid.set(this.address(glyph.x + column, glyph.y), glyph);
    if (glyph.source === 'public') {
      this.ink += glyph.width;
      glyph.sector = this.sector(glyph.x, glyph.y);
      glyph.windows = this.windowsAt(glyph.x, glyph.y);
      for (const window of glyph.windows) {
        window.live.add(glyph);
        if (glyph.version < (window.latest ?? 0)) {
          window.live = new Set([...window.live].sort((a,b) => a.version - b.version));
        } else window.latest = glyph.version;
      }
    } else this.automatic += glyph.width;
  }
  drop(glyph, reason) {
    if (!this.glyphs.delete(glyph)) return false;
    for (let column = 0; column < glyph.width; column++) {
      const address = this.address(glyph.x + column, glyph.y);
      if (this.grid.get(address) === glyph) this.grid.delete(address);
    }
    if (glyph.source === 'public') {
      this.forager.forget(glyph);
      this.ink -= glyph.width;
      for (const window of glyph.windows) window.live.delete(glyph);
      if (reason) this.stats[reason] += glyph.width;
    } else this.automatic -= glyph.width;
    return true;
  }
  footprint(cells) {
    const touched = new Set();
    for (const cell of cells) {
      const width = cell.width ?? 1;
      for (let i = 0; i < Math.max(1, width); i++) {
        const old = this.at(cell.x + i, cell.y);
        if (old) touched.add(old);
      }
    }
    return touched;
  }
  /** An automatic participant may not touch public text, not even with a space. */
  yields(cells, source) {
    if (source === 'public') return false;
    for (const glyph of this.footprint(cells)) if (glyph.source === 'public') return true;
    return false;
  }

  /**
   * One accepted change: final normalized cells (heads, tails, clears).
   * Returns the glyphs born, the glyphs the policy retires, and the glyphs
   * whose display stage changed without a change of content.
   */
  commit(author, cells, { source = 'public', version = this.seq + 1, epoch = this.epoch } = {}) {
    if (epoch !== this.epoch || version <= this.seq) return { ignored: true, born: [], gone: [], restaged: [] };
    const touched = this.footprint(cells), arrivals = [], claimed = new Set();
    for (const cell of cells) {
      const width = cell.width ?? 1;
      if (!width || !cell.text?.trim()) continue;
      if (width !== 1 && width !== 2) throw new RangeError('Unsupported width');
      const x = mod(cell.x, this.width), y = mod(cell.y, this.height);
      for (let i = 0; i < width; i++) {
        const address = this.address(x + i, y);
        if (claimed.has(address)) throw new RangeError('Supply the final, normalized atomic write plan');
        claimed.add(address);
      }
      arrivals.push({ x, y, text: cell.text, width, version, source, author, r: 0, h: 0, d: 0, warned: false, protected: false, grace: null, shown: 0, pass: 0, sector: null, windows: null });
    }
    if (source !== 'public') for (const glyph of touched) if (glyph.source === 'public') {
      this.stats.blocked++;
      return { blocked: true, born: [], gone: [], restaged: [] };
    }
    this.seq = version;
    for (const glyph of touched) this.drop(glyph, 'overwrite');
    const dirty = new Set();
    for (const glyph of arrivals) {
      this.place(glyph);
      if (glyph.source !== 'public') continue;
      this.stats.written += glyph.width;
      for (const window of glyph.windows) dirty.add(window);
    }
    const { gone, restaged } = dirty.size ? this.weather(dirty) : { gone: [], restaged: [] };
    return { born: arrivals, gone, restaged };
  }
  /** Engine-originated removals (cleanup, legacy expiry, retirement echo). Never ages anything. */
  remove(cells) {
    const gone = [];
    for (const glyph of this.footprint(cells)) if (this.drop(glyph)) gone.push(glyph);
    return gone;
  }

  heart(x, y, actor, version, epoch = this.epoch) {
    const glyph = this.at(x, y);
    if (!glyph || glyph.source !== 'public' || glyph.h || !this.profile.careSteps
      || this.epoch !== epoch || glyph.version !== version) return false;
    glyph.h = this.profile.careSteps;
    this.mutated.add(glyph);
    this.stats.care += glyph.width;
    return true;
  }
  /** Hearts for a confirmed stretch of up to eight columns on one row. */
  careRun(x, y, actor, preview, epoch = this.epoch) {
    if (this.epoch !== epoch || !Array.isArray(preview) || !preview.length) return false;
    let span = 0;
    const targets = [];
    for (const version of preview) {
      const glyph = this.at(x + span, y);
      if (!glyph || glyph.x !== mod(x + span, this.width) || glyph.version !== version
        || glyph.source !== 'public' || (span += glyph.width) > 8) return false;
      targets.push(glyph);
    }
    for (const glyph of targets) this.heart(glyph.x, y, actor, glyph.version, epoch);
    return targets;
  }

  // A window may borrow up to elastic x B when six or more recent writing
  // sessions left plenty of public-only free runs. Never for the large window.
  budget(window, list) {
    window.relief = this.profile.relief;
    if (!this.profile.elastic || window.large || list.length < 6) return window.B;
    let n = 0;
    const authors = new Set();
    for (let i = list.length - 1; i >= 0 && n < window.B;) {
      const version = list[i].version;
      do { const glyph = list[i--]; n += glyph.width; authors.add(glyph.author); }
      while (i >= 0 && list[i].version === version);
      if (authors.size >= 6) break;
    }
    if (authors.size < 6) return window.B;
    const reserve = this.profile.freePhrases;
    const free = this.room(window, null, PHRASE, true, reserve + 8);
    return Math.round(window.B * (1 + this.profile.elastic * Math.max(0, free - reserve) / 8));
  }

  // One simultaneous pass: every dirty window reads the same post-edit snapshot.
  weather(dirty) {
    const { contextSpan, renewedGrace, rowGuard } = this.profile;
    const changed = [], firstRank7 = [], anchors = new Map(), pass = this.pass = (this.pass ?? 0) + 1;
    for (const window of dirty) {
      const list = [...window.live], B = this.budget(window, list), relief = window.relief;
      const reach = contextSpan * B;
      // One record per author for this window: ink written after, recency, rows.
      const authors = new Map();
      // Ink newer than a version, for the renewal floor: built only when needed.
      let newer = null;
      const inkAfter = seq => {
        if (!newer) {
          newer = { versions: [], totals: [] };
          let total = 0;
          for (let i = list.length - 1; i >= 0; i--) {
            total += list[i].width;
            const last = newer.versions.length - 1;
            if (last >= 0 && newer.versions[last] === list[i].version) newer.totals[last] = total;
            else { newer.versions.push(list[i].version); newer.totals.push(total); }
          }
        }
        // versions descend; find the last index whose version is still > seq.
        let low = 0, high = newer.versions.length;
        while (low < high) { const mid = (low + high) >> 1; if (newer.versions[mid] > seq) low = mid + 1; else high = mid; }
        return low ? newer.totals[low - 1] : 0;
      };
      let n = 0;
      for (let j = list.length - 1; j >= 0;) {
        const end = j, version = list[j].version;
        while (j >= 0 && list[j].version === version) j--;
        for (let k = end; k > j; k--) {
          const glyph = list[k];
          let state = authors.get(glyph.author);
          if (!state) authors.set(glyph.author, state = { own: 0, recent: false, rows: null, cut: -1 });
          if (n < reach) state.recent = true;
          const mine = state.own, active = state.recent;
          const shielded = active && mine < PHRASE;
          const ys = state.rows;
          const priorRow = !ys || ys.length < 2 || ys.includes(glyph.y);
          let r = shielded ? 0 : Math.floor(10 * n / (B * (active && mine < 2 * PHRASE && priorRow ? relief : 1)));
          const grace = glyph.grace;
          if (grace !== null && grace.window === window && r < 12) r = Math.max(r, grace.raw + Math.floor(10 * inkAfter(grace.seq) / grace.budget));
          if (renewedGrace && glyph.h && !glyph.grace && r >= 10) {
            const ix = glyph.windows.indexOf(window), best = anchors.get(glyph);
            if (!best || r > best.raw || (r === best.raw && ix < best.ix)) anchors.set(glyph, { raw: r, ix, window, seq: this.seq, budget: B });
          }
          if (glyph.pass !== pass) { glyph.pass = pass; glyph.protected = false; changed.push(glyph); }
          if (shielded) glyph.protected = true;
          if (r > glyph.r) {
            if (glyph.r < 7 && r >= 7) firstRank7.push(glyph);
            glyph.r = r;
            this.mutated.add(glyph);
          }
        }
        for (let k = end; k > j; k--) {
          const glyph = list[k], state = authors.get(glyph.author);
          if (rowGuard) {
            const ys = state.rows ??= [];
            // Rows tied within one version count together.
            if (ys.length < 2 || state.cut === version) {
              if (!ys.includes(glyph.y)) ys.push(glyph.y);
              if (ys.length === 2) state.cut = version;
            }
          }
          n += glyph.width;
          state.own += glyph.width;
        }
      }
    }
    for (const [glyph, anchor] of anchors) if (ageOf(glyph) < 10) { glyph.grace = anchor; this.mutated.add(glyph); }
    for (const group of this.forager.ready(this, dirty)) {
      if (!group.every(glyph => this.alive(glyph) && glyph.r === 9 && !glyph.d && glyph.warned)) continue;
      this.forager.bites++;
      for (const glyph of group) { glyph.d = 1; this.mutated.add(glyph); if (glyph.pass !== pass) { glyph.pass = pass; changed.push(glyph); } }
    }
    const gone = [];
    for (const glyph of changed) if (ageOf(glyph) >= 10) {
      this.drop(glyph, glyph.d && glyph.r - glyph.h < 10 ? 'bite' : 'weather');
      gone.push(glyph);
    }
    // Storage ceiling: the oldest whole public version goes first.
    if (this.outOfOrder && this.ink > this.profile.limit) {
      this.glyphs = new Set([...this.glyphs].sort((a,b) => a.version - b.version));
      this.outOfOrder = false;
    }
    while (this.ink > this.profile.limit) {
      let version;
      for (const glyph of this.glyphs) {
        if (glyph.source !== 'public') continue;
        if (version !== undefined && glyph.version !== version) break;
        version = glyph.version;
        this.drop(glyph, 'limit');
        gone.push(glyph);
      }
    }
    if (this.profile.forageEvery) {
      for (const glyph of firstRank7) if (this.alive(glyph)) this.forager.earn(glyph.sector, glyph.width);
      for (const glyph of this.forager.announce(this, dirty)) this.mutated.add(glyph);
    }
    const restaged = [];
    for (const glyph of changed) if (this.alive(glyph)) {
      const stage = stageOf(glyph);
      if (stage !== glyph.shown) { glyph.shown = stage; restaged.push(glyph); }
    }
    return { gone, restaged };
  }
}
