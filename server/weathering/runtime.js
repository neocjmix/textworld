// Connects the world-laws 3.1 policy to the live world without embedding the
// policy in the engine. The engine keeps evidence (versions, authors, groups,
// time markers) and performs version-conditional deletions; this runtime
// observes accepted commits, keeps the policy's own state in a separate table,
// and asks for deletions. Rank, hearts and scavenger state belong to the
// generation of rules a glyph was written under: glyphs written before the
// switch (or by automatic participants) keep the old wall-clock lifetime.
import { randomUUID } from 'node:crypto';
import { Weathering, RULES_VERSION, PROFILE, stageOf } from './policy.js';
import { WorldError } from '../world.js';
import { persistGlyph, prepareWeather } from './regional.js';

export const WEATHERING_MODES = Object.freeze(['event', 'ttl']);
// Safety net, not a tuning knob: event weathering never ages quiet places, so
// an old glyph nobody writes near still leaves after this wall-clock age.
export const BACKSTOP_HOURS = 24;
// Reach of a heart around the cursor: an ellipse of 6 columns by 3 rows.
export { HEART_REACH } from '../../shared/heart.js';
import { HEART_REACH } from '../../shared/heart.js';

const glyphKey = (x, y) => x + ',' + y;

export function weatheringConfig(env = process.env) {
  const mode = env.TEXTWORLD_WEATHERING || 'event';
  if (!WEATHERING_MODES.includes(mode)) throw new RangeError('TEXTWORLD_WEATHERING must be event or ttl');
  const hours = env.TEXTWORLD_WEATHERING_MAX_AGE_HOURS === undefined ? BACKSTOP_HOURS : Number(env.TEXTWORLD_WEATHERING_MAX_AGE_HOURS);
  if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) throw new RangeError('TEXTWORLD_WEATHERING_MAX_AGE_HOURS must be 1..720');
  // Zero disables an effect on its own (operator switches from the 3.1 handoff).
  const care = env.TEXTWORLD_CARE_STEPS === undefined ? PROFILE.careSteps : Number(env.TEXTWORLD_CARE_STEPS);
  const forage = env.TEXTWORLD_FORAGE_EVERY === undefined ? PROFILE.forageEvery : Number(env.TEXTWORLD_FORAGE_EVERY);
  return { mode, backstopMs: hours * 3600_000, profile: { careSteps: care, forageEvery: forage } };
}

export class WeatheringRuntime {
  constructor({ world, publishCells = () => {}, record = () => {}, config = weatheringConfig() }) {
    this.world = world; this.publishCells = publishCells; this.record = record; this.config = config;
    this.automaticAuthors = new Set();
    this.dirty = new Map();          // glyph key -> glyph | null (null: row removed)
    this.persistQueued = false;
    this.retiring = [];
    this.retireQueued = false;
    const db = world.db;
    db.exec(`CREATE TABLE IF NOT EXISTS weathering_glyphs (x INTEGER, y INTEGER, version INTEGER NOT NULL,
      source TEXT NOT NULL, r INTEGER NOT NULL, h INTEGER NOT NULL, d INTEGER NOT NULL, warned INTEGER NOT NULL,
      grace TEXT, PRIMARY KEY(x,y))`);
    const saved = db.prepare("SELECT value FROM meta WHERE key='weathering'").get();
    let meta = saved ? JSON.parse(saved.value) : null;
    if (!meta || meta.rules !== RULES_VERSION) {
      // Switch point: everything already written keeps the lifetime it was written under.
      meta = { rules: RULES_VERSION, fromSeq: world.seq + 1 };
      db.exec('DELETE FROM weathering_glyphs');
      db.prepare("INSERT OR REPLACE INTO meta (key,value) VALUES ('weathering',?)").run(JSON.stringify(meta));
    }
    this.fromSeq = meta.fromSeq;
    this.policy = new Weathering({ width: world.width, height: world.height, epoch: world.epoch, seq: world.seq, profile: config.profile });
    this.load();
  }
  get active() { return this.config.mode === 'event'; }

  // ---- restoring -------------------------------------------------------------
  load() {
    const rows = new Map(this.world.db.prepare('SELECT * FROM weathering_glyphs').all().map(row => [glyphKey(row.x, row.y), row]));
    const heads = [];
    for (const cell of this.world.cells.values()) {
      if (!cell.text?.trim() || (cell.width !== 1 && cell.width !== 2)) continue;
      const row = rows.get(glyphKey(cell.x, cell.y));
      heads.push({ cell, row: row && row.version === cell.version ? row : null });
    }
    // Acceptance order. Within one version the original order is not stored;
    // row-major order only affects a scavenger tie-break.
    heads.sort((a, b) => a.cell.version - b.cell.version || a.cell.y - b.cell.y || a.cell.x - b.cell.x);
    const graces = [];
    for (const { cell, row } of heads) {
      const source = row ? row.source : 'legacy';
      const glyph = this.glyph(cell, source, row);
      this.policy.place(glyph);
      if (row?.grace) graces.push([glyph, JSON.parse(row.grace)]);
    }
    for (const [glyph, grace] of graces) this.bindGrace(glyph, grace);
    for (const [key, row] of rows) {
      const glyph = this.policy.grid.get(this.policy.address(row.x, row.y));
      if (!glyph || glyph.version !== row.version || glyph.x !== row.x) this.dirty.set(key, null);
    }
    if (this.dirty.size) this.queuePersist();
  }
  glyph(cell, source, row = null) {
    const glyph = { x: cell.x, y: cell.y, text: cell.text, width: cell.width, version: cell.version, source, author: cell.author,
      r: row?.r ?? 0, h: row?.h ?? 0, d: row?.d ?? 0, warned: !!row?.warned, protected: false, grace: null, shown: 0, pass: 0, sector: null, windows: null };
    glyph.shown = source === 'public' ? stageOf(glyph) : 0;
    return glyph;
  }
  bindGrace(glyph, grace) {
    const window = glyph.windows?.[grace.ix];
    glyph.grace = window ? { raw: grace.raw, ix: grace.ix, seq: grace.seq, budget: grace.budget, window } : null;
  }

  // ---- persistence: policy state, coalesced into the world's journal ----------
  touch(glyph) {
    this.world.resizeJob?.weathered?.(glyph);
    this.dirty.set(glyphKey(glyph.x, glyph.y), glyph);
    this.queuePersist();
  }
  forget(glyph) {
    this.world.resizeJob?.weathered?.(glyph);
    const key = glyphKey(glyph.x, glyph.y);
    if (this.dirty.get(key) === glyph || !this.dirty.has(key)) this.dirty.set(key, null);
    this.queuePersist();
  }
  queuePersist() {
    if (this.persistQueued) return;
    this.persistQueued = true;
    this.world.enqueue(() => this.persist());
  }
  persist() {
    this.persistQueued = false;
    const upsert = this.world.statement('INSERT OR REPLACE INTO weathering_glyphs (x,y,version,source,r,h,d,warned,grace) VALUES (?,?,?,?,?,?,?,?,?)');
    const remove = this.world.statement('DELETE FROM weathering_glyphs WHERE x=? AND y=?');
    for (const [key, glyph] of this.dirty) {
      if (glyph && this.policy.alive(glyph) && glyph.source !== 'legacy') {
        persistGlyph(upsert,glyph);
      } else {
        const [x, y] = key.split(',').map(Number);
        remove.run(x, y);
      }
    }
    this.dirty.clear();
  }

  // ---- observing accepted changes ------------------------------------------
  sourceOf(author) { return this.automaticAuthors.has(author) ? 'automatic' : 'public'; }
  /** Engine guard: an automatic participant yields to public text, whitespace included. */
  guard(changes, { author, reason }) {
    if (!this.active || (reason !== 'write' && reason !== 'erase') || !this.automaticAuthors.has(author)) return;
    if (this.policy.yields(changes, 'automatic')) {
      this.record('weathering.automatic_yielded');
      throw new WorldError('AUTOMATIC_YIELD', '사람이 쓴 글 위에는 자동 참여자가 쓰지 않습니다.');
    }
  }
  observe(result, { author, reason, restored }) {
    if (result.duplicate || !result.cells?.length) return;
    const policy = this.policy;
    if (result.epoch !== policy.epoch) return; // the resize path rebuilds the policy
    if (reason === 'write' || reason === 'erase') {
      const started = performance.now();
      const source = this.sourceOf(author);
      const touched = policy.footprint(result.cells);
      if (restored?.size) {
        // This batch only retracts input. Do not count a second birth, award
        // a new lifetime or age the surroundings for the recovered letters.
        policy.seq = result.seq;
        for (const glyph of policy.remove(result.cells)) this.forget(glyph);
        const dirty = new Set();
        for (const [cell, old] of restored) {
          if (!cell.width || !cell.text.trim()) continue;
          const glyph = this.glyph(cell, old?.source ?? 'legacy', old);
          policy.place(glyph);
          if (old?.grace) this.bindGrace(glyph, old.grace);
          for (const window of glyph.windows ?? []) dirty.add(window);
          this.touch(glyph);
        }
        // Account for newer nearby writing while the original was covered.
        if (dirty.size) this.afterWeather(policy.weather(dirty));
        return;
      }
      const outcome = policy.commit(author, result.cells, { source, version: result.seq, epoch: result.epoch });
      if (outcome.ignored || outcome.blocked) {
        // The engine already accepted it; keep the policy's map faithful anyway.
        policy.seq = Math.max(policy.seq, result.seq);
        for (const glyph of policy.remove(result.cells)) this.forget(glyph);
        for (const cell of result.cells) if (cell.text?.trim() && cell.width) policy.place(this.glyph(cell, 'legacy'));
        this.record('weathering.desync');
        return;
      }
      for (const glyph of touched) if (!policy.alive(glyph)) this.forget(glyph);
      for (const glyph of outcome.born) this.touch(glyph);
      this.afterWeather(outcome);
      this.record('weathering.ms', performance.now() - started);
    } else {
      // Deletions by the engine (cleanup, retirements, legacy expiry).
      policy.seq = Math.max(policy.seq, result.seq);
      for (const glyph of policy.remove(result.cells)) this.forget(glyph);
    }
  }
  afterWeather({ gone, restaged }) {
    for (const glyph of this.policy.mutated) if (this.policy.alive(glyph)) this.touch(glyph);
    this.policy.mutated.clear();
    for (const glyph of restaged) this.republish(glyph);
    if (gone.length) {
      for (const glyph of gone) this.forget(glyph);
      this.record('weathering.retired_cells', gone.reduce((n, g) => n + g.width, 0));
      if (this.active) this.retire(gone);
    }
  }
  republish(glyph) {
    const cells = [this.world.getCell(glyph.x, glyph.y)];
    if (glyph.width === 2) cells.push(this.world.getCell(glyph.x + 1, glyph.y));
    this.publishCells(cells.filter(cell => cell && cell.version === glyph.version));
  }
  // Retired glyphs are removed with the engine's version-conditional delete,
  // right after the current change, never inside it.
  retire(glyphs) {
    for (const glyph of glyphs) this.retiring.push({ x: glyph.x, y: glyph.y, version: glyph.version });
    if (this.retireQueued) return;
    this.retireQueued = true;
    queueMicrotask(() => {
      this.retireQueued = false;
      const epoch = this.world.epoch;
      while (this.retiring.length) {
        const candidates = this.retiring.splice(0, 500);
        try { this.world.conditionalDelete({ id: randomUUID(), epoch, candidates, reason: 'weather' }); }
        catch (error) { this.record('weathering.retire_failed'); if (error.code !== 'STALE_EPOCH') console.error('Weathering retirement failed:', error.message); }
      }
    });
  }

  // ---- hearts ----------------------------------------------------------------
  /**
   * A heart spreads from a cursor: every event-weathered public glyph whose head
   * lies inside the ellipse (cells are about twice as tall as wide, so it looks
   * round) gets its first heart. Nothing is aimed; empty space only shows the gesture.
   */
  spread({ actor, x, y, epoch }) {
    const { cols, rows } = HEART_REACH, policy = this.policy;
    if (!this.active || !policy.profile.careSteps || epoch !== policy.epoch) return { hearted: 0, glyphs: 0 };
    const cared = policy.stats.care, seen = new Set();
    let glyphs = 0;
    const inside = (dx, dy) => (dx / cols) ** 2 + (dy / rows) ** 2 <= 1 + 1e-9;
    for (let dy = -rows; dy <= rows; dy++) for (let dx = -cols; dx <= cols; dx++) {
      if (!inside(dx, dy)) continue;
      const glyph = policy.at(x + dx, y + dy);
      if (!glyph || seen.has(glyph) || glyph.source !== 'public') continue;
      // A glyph counts when its head is inside (a tail inside alone does not).
      const hx = ((glyph.x - x + policy.width / 2) % policy.width + policy.width) % policy.width - policy.width / 2;
      const hy = ((glyph.y - y + policy.height / 2) % policy.height + policy.height) % policy.height - policy.height / 2;
      if (!inside(hx, hy)) continue;
      seen.add(glyph); glyphs++;
      if (!policy.heart(glyph.x, glyph.y, actor, glyph.version, epoch)) continue;
      this.touch(glyph);
      const stage = stageOf(glyph);
      if (stage !== glyph.shown) { glyph.shown = stage; this.republish(glyph); }
    }
    policy.mutated.clear();
    const hearted = policy.stats.care - cared;
    this.record('weathering.heart_spreads');
    if (hearted) this.record('weathering.hearted_cells', hearted);
    return { hearted, glyphs };
  }
  // ---- reading ---------------------------------------------------------------
  /** Display stage for a cell row, or null when the glyph follows wall-clock fading. */
  stage(cell) {
    if (!this.active || !cell) return null;
    const x = cell.width === 0 ? cell.leadX : cell.x;
    if (x === null || x === undefined) return null;
    const glyph = this.policy.grid.get(this.policy.address(x, cell.y));
    if (!glyph || glyph.version !== cell.version || glyph.source !== 'public') return null;
    return stageOf(glyph);
  }
  room(x, y) {
    const small = this.policy.view(x, y, false), large = this.policy.view(x, y, true);
    return { J: Math.min(small.J, large.J), V: small.V, B: small.B };
  }
  /** Fence for wall-clock expiry: legacy and automatic glyphs, and the backstop for all. */
  expiryQuery() {
    return { fromSeq: this.fromSeq, backstopMs: this.config.backstopMs };
  }

  // ---- topology ----------------------------------------------------------------
  prepareRegional(plan,from,to,job,staging) {
    return prepareWeather(this,plan,from,to,job,staging);
  }
  /** After a resize: keep each glyph whose content arrived intact at its mapped address. */
  remap(result) {
    const old = [...this.policy.glyphs];
    const mapping = result.mapping;
    const policy = this.policy;
    policy.reset(this.world.width, this.world.height, this.world.epoch, this.world.seq);
    const graces = [];
    const kept = new Set();
    for (const glyph of old) {
      const point = mapping?.(glyph.x, glyph.y);
      const cell = point && this.world.getCell(point.x, point.y);
      if (!cell || cell.version !== glyph.version || cell.width !== glyph.width || cell.text !== glyph.text) continue;
      const moved = { ...glyph, x: point.x, y: point.y, windows: null, sector: null, protected: false, pass: 0 };
      const grace = glyph.grace;
      moved.grace = null;
      policy.place(moved);
      kept.add(glyphKey(moved.x, moved.y));
      if (grace) graces.push([moved, grace]);
    }
    for (const [glyph, grace] of graces) this.bindGrace(glyph, grace);
    // Any surviving glyph the mapping did not account for follows wall-clock rules.
    for (const cell of this.world.cells.values()) {
      if (!cell.text?.trim() || (cell.width !== 1 && cell.width !== 2) || kept.has(glyphKey(cell.x, cell.y))) continue;
      policy.place(this.glyph(cell, 'legacy'));
    }
    // Rows are addressed by position: rewrite the whole table in the resize's wake.
    this.dirty.clear();
    this.world.enqueue(() => {
      this.world.statement('DELETE FROM weathering_glyphs').run();
      for (const glyph of policy.glyphs) if (glyph.source !== 'legacy') this.dirty.set(glyphKey(glyph.x, glyph.y), glyph);
      this.persist();
    });
    this.record('weathering.remapped', kept.size);
  }
}

/**
 * Install the runtime around an engine: observe every accepted commit, guard
 * automatic writes, and follow topology changes. Returns the runtime.
 */
export function attachWeathering(world, options = {}) {
  const runtime = new WeatheringRuntime({ world, ...options });
  world.weathering = runtime;
  world.guard = (changes, context) => runtime.guard(changes, context);
  const commit = world.commit.bind(world);
  world.commit = (changes, context) => {
    const result = commit(changes, context);
    runtime.observe(result, context);
    return result;
  };
  const resize = world.resize.bind(world);
  world.resize = (...args) => {
    const result = resize(...args);
    if (result.changed) {
      const weather=args[3]?.regionalWeather;
      if (weather) weather.publish();
      else runtime.remap(result);
    }
    return result;
  };
  return runtime;
}
