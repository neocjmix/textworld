// Policy, deliberately separate from topology and character expiration.
// Production floor: the overview places everyone by GPS, so a palm-sized world
// would pile the whole planet onto one screen and leave nothing to explore.
const PRODUCTION = { lower: .02, target: .04, upper: .065,
  intervalMs: 1000, shrinkDelayMs: 30000, shrinkIntervalMs: 5000,
  forecastSeconds: 10, smoothingSeconds: 5, stepFraction: 1 / 8,
  // 2026-12-21: 16x the area (owner). GPS places people by where they are, so
  // a larger floor spreads one city over neighbourhoods (~10 km a column at
  // the equator) instead of piling it onto one cell; empty land costs nothing.
  minWidth: 4096, minHeight: 2048,
  maxWidth: Number(process.env.TEXTWORLD_MAX_WIDTH) || 16384, maxHeight: Number(process.env.TEXTWORLD_MAX_HEIGHT) || 8192 };
// Mechanism tests drive the same controller on small worlds; only numbers differ.
const COMPACT = { lower: .04, target: .08, upper: .125, minWidth: 128, minHeight: 48, maxWidth: 1024, maxHeight: 512 };
export const DENSITY = Object.freeze({ ...PRODUCTION,
  ...(process.env.TEXTWORLD_DENSITY_PROFILE === 'compact' ? COMPACT : {}) });

// Count displayed columns, not UTF-16 bytes, tombstones, written whitespace,
// or a fixed allowance for idle connections. Wide heads account for both cells.
export const inkArea = cell => cell?.width !== 0 && cell?.text?.trim() ? (cell.width ?? 1) : 0;

export class DensityController {
  constructor(now, occupied) {
    this.sampleAt = now; this.occupied = occupied; this.rate = 0;
    this.mode = null; this.lowSince = null;
  }

  decide({ now, occupied, width, height, lastResize, cooldown, floor }) {
    const dt = Math.max(0, (now - this.sampleAt) / 1000);
    if (dt > 0) {
      const weight = 1 - Math.exp(-dt / DENSITY.smoothingSeconds);
      this.rate += weight * ((occupied - this.occupied) / dt - this.rate);
      this.sampleAt = now; this.occupied = occupied;
    }
    const area = width * height, density = occupied / area;
    const projected = occupied + Math.max(0, this.rate) * DENSITY.forecastSeconds;
    const projectedDensity = projected / area;
    // Older persisted worlds may need one axis enlarged even at zero density.
    const minWidth = floor?.width ?? DENSITY.minWidth, minHeight = floor?.height ?? DENSITY.minHeight;
    const belowFloor = width < minWidth || height < minHeight;
    if (belowFloor || projectedDensity > DENSITY.upper) this.mode = 'grow';
    else if (this.mode === 'grow' && projectedDensity <= DENSITY.target) this.mode = null;
    if (projectedDensity < DENSITY.lower) this.lowSince ??= now;
    else this.lowSince = null;
    if (this.mode === 'shrink' && projectedDensity >= DENSITY.target) this.mode = null;
    if (!this.mode && this.lowSince !== null && now - this.lowSince >= DENSITY.shrinkDelayMs) this.mode = 'shrink';
    const targetArea = Math.max(belowFloor ? Math.max(width, minWidth) * Math.max(height, minHeight)
      : minWidth * minHeight,
      Math.min(DENSITY.maxWidth * DENSITY.maxHeight, Math.ceil(projected / DENSITY.target)));
    this.goalArea = targetArea;
    const result = { density, projectedDensity, occupied, netCellsPerSecond: this.rate,
      targetArea, mode: this.mode, changed: false, ...(floor ? { floor } : {}) };
    const interval = cooldown ?? (this.mode === 'shrink' ? DENSITY.shrinkIntervalMs : DENSITY.intervalMs);
    if (now - lastResize < interval) return { ...result, reason: 'cooldown' };
    if (!this.mode) return { ...result, reason: this.lowSince === null ? 'stable' : 'settling' };
    if (this.mode === 'grow' ? area >= targetArea : area <= targetArea) {
      this.mode = null;
      return { ...result, mode: null, reason: density > DENSITY.upper || density < DENSITY.lower ? 'limit' : 'stable' };
    }
    return { ...result, reason: 'due' };
  }

  resized(occupied, area) {
    // Geometry losses are not negative writing traffic.
    this.occupied = occupied;
    // Finish on the successful commit, not on the next sample: otherwise new
    // arrivals move the target before we can ever leave the growth mode.
    if (this.mode === 'grow' && area >= this.goalArea || this.mode === 'shrink' && area <= this.goalArea) this.mode = null;
  }
}
