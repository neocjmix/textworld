import { firstFreshVersion, indexMaintenance } from './retention.js';
import { remesh } from './topology.js';
import { selectResize } from './resize-plan.js';
import { recoverResizeTables } from './resize-staging.js';
import { residual } from './geographic-carry.js';
import { regionalFloor } from './regional-density.js';
import { DensityController, inkArea } from './density.js';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomInt } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { profileColor } from '../shared/profile-colors.js';
/** Hard ceiling for any resize; the density policy chooses within it. */
export const WORLD_EXTENT = Object.freeze({ maxWidth: Number(process.env.TEXTWORLD_MAX_WIDTH) || 16384, maxHeight: Number(process.env.TEXTWORLD_MAX_HEIGHT) || 8192 });
import { cellKey, cellSpan, occupiedCell, graphemes, wrap, writePlan } from '../shared/world.js';

export class WorldError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * Single-writer authority held in memory. Accepted changes are visible and
 * acknowledged at once; SQLite receives them as a journal, one transaction per
 * flush interval. Any direct database access through `world.db` first drains
 * the journal, so readers of the store always see every accepted change. A
 * crash can lose at most one interval of public text (constitution §9).
 */
export class World {
  constructor({ width = 128, height = 64, storagePath = ':memory:', now = Date.now, resetWorld = false, flushMs = 50 } = {}) {
    if (storagePath !== ':memory:') mkdirSync(dirname(storagePath), { recursive: true });
    this.journal = [];
    this.pendingOperations = new Map();
    this.flushMs = flushMs;
    this.flushTimer = null;
    this.store = new DatabaseSync(storagePath);
    this.statements = new Map();
    recoverResizeTables(this.db);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS author_colors (author TEXT PRIMARY KEY, color INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS author_color_changes (author TEXT NOT NULL, version INTEGER NOT NULL, palette INTEGER NOT NULL, PRIMARY KEY(author,version));
      CREATE TABLE IF NOT EXISTS cells (x INTEGER, y INTEGER, text TEXT NOT NULL,
        version INTEGER NOT NULL, author TEXT NOT NULL, updatedAt INTEGER NOT NULL,
        groupId TEXT NOT NULL, PRIMARY KEY(x,y));
      CREATE TABLE IF NOT EXISTS history (seq INTEGER, x INTEGER, y INTEGER,
        text TEXT, author TEXT, updatedAt INTEGER, groupId TEXT, reason TEXT);
      CREATE TABLE IF NOT EXISTS operations (author TEXT, id TEXT, result TEXT, PRIMARY KEY(author,id));
      CREATE INDEX IF NOT EXISTS history_cell ON history(x,y);
      CREATE INDEX IF NOT EXISTS history_group ON history(author,groupId);
      CREATE INDEX IF NOT EXISTS cells_group ON cells(author,groupId);`);
    // Owner-authorized one-time reset. The marker and all deletions commit
    // together, so restarts never erase subsequent writing.
    if (resetWorld && !this.db.prepare("SELECT 1 FROM meta WHERE key='palette_world_reset_v1'").get()) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(`DELETE FROM cells; DELETE FROM history; DELETE FROM operations;
          DELETE FROM author_color_changes; DELETE FROM author_colors;
          DROP TABLE author_colors;
          CREATE TABLE author_colors (author TEXT PRIMARY KEY, color INTEGER NOT NULL);
          DELETE FROM meta WHERE key='world';`);
        for (const table of ['change_times', 'topology_events', 'scavenger_meals']) {
          if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) this.db.exec(`DELETE FROM ${table}`);
        }
        this.db.prepare("INSERT INTO meta(key,value) VALUES ('palette_world_reset_v1','done')").run();
        this.db.exec('COMMIT');
      } catch (error) { this.db.exec('ROLLBACK'); this.db.close(); throw error; }
    }
    // Existing cells retain their exact addresses and one-column footprint.
    // Retyping upgrades their width; migration never overwrites a neighbour.
    const saved = this.db.prepare("SELECT value FROM meta WHERE key='world'").get();
    const columnsByTable = new Map(['cells', 'history'].map(table => [table,
      new Set(this.db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name)),
    ]));
    const needsMigration = [...columnsByTable.values()].some(columns => !columns.has('width') || !columns.has('leadX'));
    const needsTimeMigration = !this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='change_times'").get();
    this.migrationBackupPath = null;
    if (storagePath !== ':memory:' && saved && (needsMigration || needsTimeMigration)) {
      // VACUUM INTO captures the complete committed WAL state. A unique path
      // preserves any failed/previous backup; SQLite also refuses overwrites.
      const backupPath = `${storagePath}.${needsMigration ? "pre-width-v2" : "pre-change-times-v3"}-${Date.now()}-${randomUUID()}.sqlite`;
      try {
        this.db.prepare('VACUUM INTO ?').run(backupPath);
        // SQLite VACUUM INTO does not fsync its output before returning.
        // Persist the backup before changing the only live database schema.
        const backupFile = openSync(backupPath, 'r');
        try { fsyncSync(backupFile); } finally { closeSync(backupFile); }
        if (process.platform !== 'win32') {
          const backupDirectory = openSync(dirname(backupPath), 'r');
          try { fsyncSync(backupDirectory); } finally { closeSync(backupDirectory); }
        }
        this.migrationBackupPath = backupPath;
        console.info(`Saved pre-width migration backup: ${backupPath}`);
      } catch (error) {
        this.db.close();
        throw new Error('Width migration backup failed; schema was not changed.', { cause: error });
      }
    }
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const [table, columns] of columnsByTable) {
        if (!columns.has('width')) this.db.exec(`ALTER TABLE ${table} ADD COLUMN width INTEGER NOT NULL DEFAULT 1`);
        if (!columns.has('leadX')) this.db.exec(`ALTER TABLE ${table} ADD COLUMN leadX INTEGER`);
      }
      for (const name of ['carryX','carryY']) {
        if (!columnsByTable.get('cells').has(name)) this.db.exec(`ALTER TABLE cells ADD COLUMN ${name} REAL`);
      }
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); this.db.close(); throw error; }
    // Time belongs to a committed change, not to each addressed cell.
    // Keep legacy columns as zero-valued compatibility slots (SQLite stores 0
    // without a numeric payload); their removal can be a separate migration.
    if (needsTimeMigration) this.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS change_times (version INTEGER PRIMARY KEY, updatedAt INTEGER NOT NULL);
      INSERT OR IGNORE INTO change_times SELECT seq, MAX(updatedAt) FROM history GROUP BY seq;
      INSERT OR IGNORE INTO change_times SELECT version, MAX(updatedAt) FROM cells GROUP BY version;
      UPDATE cells SET updatedAt=0 WHERE updatedAt!=0;
      UPDATE history SET updatedAt=0 WHERE updatedAt!=0;
      COMMIT;`);
    indexMaintenance(this.db);
    this.now = now;
    this.reservedAuthors = new Set();
    // A crash can leave the choice of an active but unwritten participant
    // after housekeeping discarded its unused author record.
    this.db.exec(`DELETE FROM author_color_changes WHERE
      NOT EXISTS (SELECT 1 FROM author_colors a WHERE a.author=author_color_changes.author)
      AND NOT EXISTS (SELECT 1 FROM cells c WHERE c.author=author_color_changes.author)`);
    this.authorColors = new Map(this.db.prepare("SELECT author,color FROM author_colors").all().map(row => [row.author,row.color]));
    this.colorChanges = new Map();
    for (const row of this.db.prepare('SELECT author,version,palette FROM author_color_changes ORDER BY author,version').all()) {
      const changes = this.colorChanges.get(row.author) || [];
      changes.push({ version: row.version, palette: row.palette });
      this.colorChanges.set(row.author, changes);
    }
    this.usedColors = new Set(this.authorColors.values());
    this.persistedAuthors = new Set(this.authorColors.keys());
    const meta = saved ? JSON.parse(saved.value) : { width, height, epoch: 1, seq: 0 };
    Object.assign(this, meta);
    // Older saves contain tiles already placed on the two-axis chart.
    // Keep interpreting them there until a successful atomic re-layout.
    if(this.geography?.length && this.projection==null)this.projection=1;
    // Cells read back are built like the ones a write makes: one shape, and the
    // author, group and glyph strings shared between cells instead of a fresh
    // copy per row (676 -> ~200 heap bytes a cell; experiments/cell-memory.mjs).
    this.cells = new Map();
    const strings = new Map(), share = value => {
      if (typeof value !== 'string') return value;
      const known = strings.get(value);
      if (known !== undefined) return known;
      strings.set(value, value); return value;
    };
    for (const row of this.db.prepare('SELECT c.x,c.y,c.text,c.width,c.leadX,c.carryX,c.carryY,c.version,c.author,t.updatedAt,c.groupId AS "group" FROM cells c JOIN change_times t ON t.version=(SELECT MAX(version) FROM change_times WHERE version<=c.version)').iterate()) {
      const cell = { x: row.x, y: row.y, text: share(row.text), width: row.width, leadX: row.leadX, version: row.version,
        author: share(row.author), updatedAt: row.updatedAt, group: share(row.group) };
      this.cells.set(cellKey(row.x, row.y), cell);
      if (row.carryX != null && row.carryY != null) residual.set(cell,{x:row.carryX,y:row.carryY});
    }
    strings.clear();
    this.lastAuthorVersion = new Map();
    for (const cell of this.cells.values()) {
      this.lastAuthorVersion.set(cell.author, Math.max(this.lastAuthorVersion.get(cell.author) || 0, cell.version));
    }
    this.lastTime = this.db.prepare('SELECT version,updatedAt FROM change_times ORDER BY version DESC LIMIT 1').get() ?? null;
    this.lastResize = this.now();
    this.ink = [...this.cells.values()].reduce((sum, cell) => sum + inkArea(cell), 0);
    this.densityController = new DensityController(this.now(), this.ink);
    this.saveMeta();
  }
  get db() { this.flush(); return this.store; }
  statement(sql) {
    let prepared = this.statements.get(sql);
    if (!prepared) this.statements.set(sql, prepared = this.store.prepare(sql));
    return prepared;
  }
  enqueue(step) {
    this.journal.push(step);
    this.flushTimer ??= setTimeout(() => { this.flushTimer = null; this.flush(); }, this.flushMs);
    this.flushTimer.unref?.();
  }
  /** Commit the journal as one transaction (or join an open one). */
  flush() {
    if (!this.journal.length) return 0;
    const steps = this.journal;
    this.journal = [];
    const own = !this.store.isTransaction;
    if (own) this.store.exec('BEGIN IMMEDIATE');
    try {
      for (const step of steps) step();
      this.statement("INSERT OR REPLACE INTO meta (key,value) VALUES ('world',?)").run(JSON.stringify(this.metadata()));
      if (own) this.store.exec('COMMIT');
    } catch (error) {
      if (own) this.store.exec('ROLLBACK');
      this.journal = steps.concat(this.journal);
      this.flushFailures = (this.flushFailures || 0) + 1;
      if (this.flushFailures === 1) console.error('World journal flush failed; retrying.', error);
      this.flushTimer ??= setTimeout(() => { this.flushTimer = null; this.flush(); }, Math.max(this.flushMs, 1000));
      this.flushTimer.unref?.();
      return 0;
    }
    this.flushFailures = 0;
    this.pendingOperations.clear();
    this.flushed = (this.flushed || 0) + steps.length;
    return steps.length;
  }
  metadata() { return { width: this.width, height: this.height, epoch: this.epoch, seq: this.seq, textLayout: 2,
    ...(this.geography?.length ? { geography:this.geography,projection:this.projection??2 } : {}) }; }
  snapshot() { return { world: this.metadata(), seq: this.seq, cells: [...this.cells.values()].filter(occupiedCell) }; }
  getCell(x, y) { return this.cells.get(cellKey(wrap(x, this.width), wrap(y, this.height))); }
  saveMeta() { this.db.prepare("INSERT OR REPLACE INTO meta (key,value) VALUES ('world',?)").run(JSON.stringify(this.metadata())); }
  assertEpoch(epoch) {
    if (epoch !== this.epoch) throw new WorldError('STALE_EPOCH', '세계 크기가 바뀌었습니다. 새 지도를 확인하고 다시 입력하세요.');
  }
  assertPosition(x, y) {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new WorldError('BAD_POSITION', '셀 좌표는 정수여야 합니다.');
  }
  // Recent result cache. The public transports also fence retries at their
  // session boundary, including after housekeeping has reclaimed a result.
  prior(author, id) {
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new WorldError('BAD_ID', '입력 식별자가 필요합니다.');
    const pending = this.pendingOperations.get(author + '\u0000' + id);
    if (pending) return { ...pending, cells: pending.cells.map(cell => ({ ...cell })), duplicate: true };
    const previous = this.statement('SELECT result FROM operations WHERE author=? AND id=?').get(author, id);
    if (!previous) return null;
    const result = JSON.parse(previous.result);
    const stamp = this.statement('SELECT updatedAt FROM change_times WHERE version<=? ORDER BY version DESC LIMIT 1').get(result.seq);
    if (stamp) for (const cell of result.cells) cell.updatedAt ??= stamp.updatedAt;
    return { ...result, duplicate: true };
  }
  applyWrite({ author, id, epoch, x, y, text, lineStartX, clear = [], trail, backward }) {
    const previous = this.prior(author, id);
    if (previous) return previous;
    this.assertEpoch(epoch);
    this.assertPosition(x, y);
    if (lineStartX !== undefined && !Number.isSafeInteger(lineStartX)) {
      throw new WorldError('BAD_POSITION', '줄 시작 좌표는 정수여야 합니다.');
    }
    if (typeof text !== 'string' || text.length > 4096 || graphemes(text).length > 512 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)) {
      throw new WorldError('BAD_TEXT', '한 번에 512자 이내의 텍스트를 입력하세요.');
    }
    if (!Array.isArray(clear) || clear.length > 2048) {
      throw new WorldError('BAD_CLEAR', '교체할 셀은 최대 2048개 주소여야 합니다.');
    }
    // A native range update is one spatial operation. Validate the entire
    // footprint before calculating any changes, never erase then validate.
    for (const address of clear) {
      if (!address || typeof address !== 'object' || Array.isArray(address)) {
        throw new WorldError('BAD_CLEAR', '교체할 셀 주소가 잘못되었습니다.');
      }
      this.assertPosition(address.x, address.y);
      if (address.x < 0 || address.x >= this.width || address.y < 0 || address.y >= this.height) {
        throw new WorldError('BAD_POSITION', '교체할 셀 주소는 현재 세계 안에 있어야 합니다.');
      }
    }
    const plan = writePlan(text, x, y, this, { lineStartX });
    const changes = new Map();
    for (const address of clear) {
      const span = this.spanAt(address.x, address.y);
      for (const old of span.length ? span : [address]) changes.set(cellKey(old.x, old.y), { x: old.x, y: old.y, text: '' });
    }
    for (const cell of plan.cells) {
      for (const old of this.spanAt(cell.x, cell.y)) changes.set(cellKey(old.x, old.y), { x: old.x, y: old.y, text: '' });
    }
    for (const cell of plan.cells) changes.set(cellKey(cell.x, cell.y), cell);
    const context = { author, id, cursor: plan.cursor, reason: 'write' };
    if (trail) return trail.commit(changes.values(), context, backward);
    return this.commit([...changes.values()], context);
  }
  spanAt(x, y) { return cellSpan((a, b) => this.getCell(a, b), x, y, this); }
  erase({ author, id, epoch, x, y, trail }) {
    const previous = this.prior(author, id);
    if (previous) return previous;
    this.assertEpoch(epoch);
    this.assertPosition(x, y);
    x = wrap(x, this.width); y = wrap(y, this.height);
    const span = this.spanAt(x, y);
    const changes = (span.length ? span : [{ x, y }]).map(cell => ({ x: cell.x, y: cell.y, text: '' }));
    const context = { author, id, cursor: { x, y }, reason: 'erase' };
    if (trail) return trail.commit(changes, context, true);
    return this.commit(changes, context);
  }
  commit(changes, { author, id, cursor, reason, restored }) {
    // Optional policy hook (server/weathering): may refuse before anything changes.
    this.guard?.(changes, { author, reason });
    const seq = this.seq + 1;
    const time = this.now();
    const previousTime = this.lastTime;
    // A sparse sequence-to-time index: all writes within a five-second
    // interval share one marker; cells already carry the sequence reference.
    const newTime = !previousTime || time < previousTime.updatedAt || time - previousTime.updatedAt >= 5000;
    const updatedAt = newTime ? time : previousTime.updatedAt;
    // The operation gets a new sequence. Restored ink retains its original
    // identity for palette lookup, time fences, attribution and shared links.
    const cells = changes.map(cell => restored?.has(cell) ? cell : ({ ...cell, width: cell.width ?? 1, leadX: cell.leadX ?? null, version: seq, author, updatedAt, group: id }));
    const result = { seq, epoch: this.epoch, cells, cursor, id, author };
    if (newTime) this.lastTime = { version: seq, updatedAt };
    const receipt = JSON.stringify({ ...result, cells: result.cells.map(({ updatedAt, ...cell }) => cell.version === seq ? cell : {...cell,updatedAt}) });
    this.pendingOperations.set(author + '\u0000' + id, { ...result, cells: cells.map(cell => ({ ...cell })) });
    this.enqueue(() => {
      if (newTime) this.statement('INSERT INTO change_times VALUES (?,?)').run(seq, updatedAt);
      const upsert = this.statement('INSERT OR REPLACE INTO cells (x,y,text,version,author,updatedAt,groupId,width,leadX,carryX,carryY) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      const history = this.statement('INSERT INTO history (seq,x,y,text,author,updatedAt,groupId,reason,width,leadX) VALUES (?,?,?,?,?,?,?,?,?,?)');
      for (const cell of cells) {
        const carry = residual.get(cell);
        upsert.run(cell.x, cell.y, cell.text, cell.version, cell.author, 0, cell.group, cell.width, cell.leadX, carry?.x ?? null, carry?.y ?? null);
        history.run(seq, cell.x, cell.y, cell.text, author, 0, id, reason, cell.width, cell.leadX);
      }
      this.statement('INSERT INTO operations VALUES (?,?,?)').run(author, id, receipt);
    });
    this.seq = seq;
    this.lastAuthorVersion.set(author, seq);
    for (const cell of cells) {
      const key = cellKey(cell.x, cell.y);
      this.ink += inkArea(cell) - inkArea(this.cells.get(key));
      this.cells.set(key, cell);
    }
    this.resizeJob?.capture(cells);
    return result;
  }
  authorColorAt(author, version) {
    const changes = this.colorChanges.get(author);
    if (changes) {
      let low = 0, high = changes.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (changes[middle].version <= version) low = middle + 1; else high = middle;
      }
      if (low) return changes[low - 1].palette;
    }
    return this.authorColors.get(author) ?? 0;
  }
  setAuthorPalette(author, palette) {
    const color = profileColor(palette);
    if (!color) throw new WorldError('BAD_COLOR', '색상을 선택해 주세요.');
    this.persistAuthor(author);
    const version = this.seq + 1;
    const changes = this.colorChanges.get(author) || [];
    const previous = changes.at(-1);
    // Repeated selections before this participant writes need only the latest.
    const replace = previous && previous.version > (this.lastAuthorVersion.get(author) || 0);
    const dropped = replace ? previous.version : null;
    this.enqueue(() => {
      if (dropped !== null) this.statement('DELETE FROM author_color_changes WHERE author=? AND version=?').run(author, dropped);
      this.statement('INSERT OR REPLACE INTO author_color_changes(author,version,palette) VALUES (?,?,?)').run(author, version, palette);
    });
    if (replace) changes.pop();
    changes.push({ version, palette });
    this.colorChanges.set(author, changes);
    return palette;
  }
  reserveAuthor(author, color) {
    if (!profileColor(color)) throw new WorldError('BAD_COLOR', '색상을 선택해 주세요.');
    this.reservedAuthors.add(author);
    this.authorColors.set(author, color);
    this.usedColors.add(color);
  }
  releaseAuthor(author) {
    this.reservedAuthors.delete(author);
    if (!this.persistedAuthors.has(author)) {
      this.enqueue(() => this.statement('DELETE FROM author_color_changes WHERE author=?').run(author));
      this.colorChanges.delete(author);
      this.lastAuthorVersion.delete(author);
      const color = this.authorColors.get(author);
      this.authorColors.delete(author);
      if (![...this.authorColors.values()].includes(color)) this.usedColors.delete(color);
    }
  }
  persistAuthor(author) {
    if (!this.persistedAuthors.has(author) && this.authorColors.has(author)) this.registerAuthor(author, this.authorColors.get(author));
  }
  registerAuthor(author, color) {
    if (!profileColor(color)) throw new WorldError('BAD_COLOR', '색상을 선택해 주세요.');
    if (this.persistedAuthors.has(author)) throw new WorldError('AUTHOR_EXISTS', '이미 등록된 작성자입니다.');
    this.enqueue(() => this.statement('INSERT INTO author_colors (author,color) VALUES (?,?)').run(author, color));
    this.authorColors.set(author, color);
    this.usedColors.add(color);
    this.persistedAuthors.add(author);
  }
  expiredCandidates(before, limit = 500) {
    const fence = firstFreshVersion(this, before);
    return this.db.prepare(`SELECT x,y,version FROM cells
      WHERE version<? AND text!='' ORDER BY version LIMIT ?`).all(fence, limit);
  }
  evidence({ before = this.now(), limit = 500 } = {}) {
    return this.db.prepare(`SELECT c.x,c.y,c.text,c.width,c.leadX,c.version,c.author,t.updatedAt,c.groupId AS "group",
      (SELECT count(*) FROM history h WHERE h.x=c.x AND h.y=c.y) AS revisions,
      (SELECT count(*) FROM history h WHERE h.seq=c.version) AS originalGroupCells,
      (SELECT count(*) FROM cells g WHERE g.version=c.version AND (g.text!='' OR g.width=0)) AS survivingGroupCells
      FROM cells c JOIN change_times t ON t.version=(SELECT MAX(version) FROM change_times WHERE version<=c.version) WHERE c.text!='' AND t.updatedAt<=? ORDER BY t.updatedAt LIMIT ?`).all(before, Math.min(500, Math.max(1, limit)));
  }
  conditionalDelete({ id, epoch, candidates, reason = 'expire' }) {
    const author = 'expiry';
    const previous = this.prior(author, id);
    if (previous) return previous;
    this.assertEpoch(epoch);
    if (!Array.isArray(candidates) || candidates.length > 500) throw new WorldError('BAD_CANDIDATES', '최대 500개 셀을 정리할 수 있습니다.');
    const changes = new Map();
    for (const candidate of candidates) {
      this.assertPosition(candidate.x, candidate.y);
      const key = cellKey(candidate.x, candidate.y);
      const current = this.cells.get(key);
      if (current?.text && current.version === candidate.version) {
        const span = this.spanAt(current.x, current.y);
        if (current.width === 2 && (span.length !== 2 || span.some(cell => cell.version !== candidate.version || cell.author !== current.author || cell.group !== current.group))) continue;
        for (const cell of span) changes.set(cellKey(cell.x, cell.y), { x: cell.x, y: cell.y, text: '' });
      }
    }
    return this.commit([...changes.values()], { author, id, reason, cursor: null });
  }
  resize(width, height, peers = [], { seed = randomInt(0, 4294967296), seams, prepared } = {}) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 32 || height < 16 || width > WORLD_EXTENT.maxWidth || height > WORLD_EXTENT.maxHeight) {
      throw new WorldError('BAD_EXTENT', '세계 크기가 실험 범위를 벗어났습니다.');
    }
    if (width === this.width && height === this.height) return { changed: false, reason: 'unchanged' };
    if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw new WorldError('BAD_SEED','Invalid topology seed.');
    const from = { width: this.width, height: this.height };
    const plan = prepared ?? remesh(this.cells, from, { width, height }, seed, { seams });
    const next = { width, height, epoch: this.epoch + 1, seq: this.seq + 1 };
    const areas = prepared?.geography ?? this.geography;
    if (areas?.length && areas.reduce((n,b)=>n+b[2],0) < width && areas.reduce((n,b)=>n+b[3],0) < height) {
      next.geography=areas;
      next.projection=prepared?.geography ? 2 : (this.projection??2);
    }
    const relocated = peers.map(peer => plan.cursor(peer));
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`CREATE TABLE IF NOT EXISTS topology_events (seq INTEGER PRIMARY KEY, fromWidth INTEGER, fromHeight INTEGER, toWidth INTEGER, toHeight INTEGER, seed INTEGER, summary TEXT)`);
      this.db.prepare('INSERT INTO topology_events VALUES (?,?,?,?,?,?,?)').run(next.seq, from.width, from.height, width, height, seed, JSON.stringify({ ...plan.summary, ...(seams ? { seams } : {}) }));
      if (prepared) prepared.install();
      else {
        this.db.exec('DELETE FROM cells');
        const insert = this.db.prepare('INSERT INTO cells (x,y,text,version,author,updatedAt,groupId,width,leadX) VALUES (?,?,?,?,?,?,?,?,?)');
        for (const cell of plan.cells.values()) insert.run(cell.x, cell.y, cell.text, cell.version, cell.author, 0, cell.group, cell.width, cell.leadX);
      }
      this.db.prepare("INSERT OR REPLACE INTO meta (key,value) VALUES ('world',?)").run(JSON.stringify(next));
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    this.cells = plan.cells;
    this.ink = plan.ink ?? [...this.cells.values()].reduce((sum, cell) => sum + inkArea(cell), 0);
    this.densityController.resized(this.ink, width * height);
    Object.assign(this, next);
    this.geography = next.geography;
    this.projection = next.projection;
    peers.forEach((peer, index) => Object.assign(peer, relocated[index]));
    this.lastResize = this.now();
    const result = { changed: true, reason: 'density', preservesAddresses: false, from, ...this.metadata(), ...plan.summary };
    // Internal proof of local continuity. Never expose the world's seam paths
    // or a map of unseen addresses through the participant interface.
    Object.defineProperty(result, 'mapping', { value: plan.point });
    Object.defineProperty(result, 'cursorMapping', { value: plan.cursor });
    if (prepared?.translates) Object.defineProperty(result, 'translates', { value: prepared.translates });
    return result;
  }
  adapt(peers = [], { cooldown, seed = randomInt(0, 4294967296) } = {}) {
    const floor = this.geography?.length ? regionalFloor(this.geography) : undefined;
    const control = this.densityController.decide({ floor, now: this.now(), occupied: this.ink,
      width: this.width, height: this.height, lastResize: this.lastResize, cooldown });
    if (control.reason !== 'due') return control;
    const selected = selectResize(this.cells, this.metadata(), control, seed);
    if (!selected) return { ...control, reason: 'limit' };
    const { to, preservation } = selected;
    return { ...control, ...this.resize(to.width, to.height, peers, selected), preservation };
  }
  close() {
    clearTimeout(this.flushTimer); this.flushTimer = null;
    this.flush();
    this.store.close();
  }
}
