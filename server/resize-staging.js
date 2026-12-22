// Build the next layout in the same database. The only publication point is
// the transaction which also writes the topology event and advances the epoch.
import { residual } from './geographic-carry.js';
const shadow = 'resize_next_cells', retired = 'resize_old_cells';
const weatherShadow = 'resize_next_weathering', weatherRetired = 'resize_old_weathering';
const alternate = 'resize_shadow_';
const quote = name => '"' + name.replaceAll('"', '""') + '"';

function indices(db, table) {
  return db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name=? AND sql IS NOT NULL").all(table);
}
function indexOn(index, name, table) {
  const tail = index.sql.slice(index.sql.indexOf('('));
  const unique = /^CREATE UNIQUE/i.test(index.sql) ? 'UNIQUE ' : '';
  return `CREATE ${unique}INDEX ${quote(name)} ON ${quote(table)} ${tail}`;
}
export function recoverResizeTables(db) {
  for (const table of [shadow,retired,weatherShadow,weatherRetired]) db.exec(`DROP TABLE IF EXISTS ${table}`);
  // A completed cutover can leave the alternate names in place. Restore the
  // canonical names before the regular migrations check CREATE IF NOT EXISTS.
  const swapped = indices(db, 'cells').filter(index => index.name.startsWith(alternate));
  if (!swapped.length) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const index of swapped) {
      db.exec(`DROP INDEX ${quote(index.name)}`);
      db.exec(indexOn(index, index.name.slice(alternate.length), 'cells'));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export class ResizeStaging {
  constructor(db) {
    this.db = db;
    const definition = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='cells'").get().sql;
    db.exec(`CREATE TABLE ${shadow} ${definition.slice(definition.indexOf('('))}`);
    try {
      for (const index of indices(db, 'cells')) {
        const name = index.name.startsWith(alternate) ? index.name.slice(alternate.length) : alternate + index.name;
        db.exec(indexOn(index, name, shadow));
      }
      this.insert = db.prepare(`INSERT INTO ${shadow}(x,y,text,version,author,updatedAt,groupId,width,leadX,carryX,carryY) VALUES(?,?,?,?,?,0,?,?,?,?,?)`);
      this.remove = db.prepare(`DELETE FROM ${shadow} WHERE x=? AND y=?`);
    } catch (error) { db.exec(`DROP TABLE ${shadow}`); throw error; }
  }
  prepareWeather() {
    const definition = this.db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='weathering_glyphs'").get().sql;
    this.db.exec(`CREATE TABLE ${weatherShadow} ${definition.slice(definition.indexOf('('))}`);
    this.weather = {
      upsert:this.db.prepare(`INSERT OR REPLACE INTO ${weatherShadow} (x,y,version,source,r,h,d,warned,grace) VALUES (?,?,?,?,?,?,?,?,?)`),
      remove:this.db.prepare(`DELETE FROM ${weatherShadow} WHERE x=? AND y=?`),
    };
    return this.weather;
  }
  put(cell) {
    const d = residual.get(cell);
    this.insert.run(cell.x, cell.y, cell.text, cell.version, cell.author, cell.group, cell.width, cell.leadX, d?.x ?? null, d?.y ?? null);
  }
  install() {
    const triggers = this.db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='cells'").all();
    for (const { name } of triggers) this.db.exec(`DROP TRIGGER ${quote(name)}`);
    this.db.exec(`ALTER TABLE cells RENAME TO ${retired}; ALTER TABLE ${shadow} RENAME TO cells`);
    for (const { sql } of triggers) this.db.exec(sql);
    if (this.weather) this.db.exec(`ALTER TABLE weathering_glyphs RENAME TO ${weatherRetired}; ALTER TABLE ${weatherShadow} RENAME TO weathering_glyphs`);
  }
  async discard(pending, pause) {
    await releaseTable(this.db, shadow, pending, pause);
    await releaseTable(this.db, weatherShadow, pending, pause);
  }
}
export async function releaseRetired(db, pending, pause) {
  await releaseTable(db, retired, pending, pause);
  await releaseTable(db, weatherRetired, pending, pause);
}
async function releaseTable(db, table, pending, pause) {
  // Free large old tables in small transactions after publication; a process
  // restart drops the unreferenced table before opening the world.
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)) return;
  const remove = db.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} LIMIT 256)`);
  while (!pending.cancelled && remove.run().changes) await pause();
  db.exec(`DROP TABLE ${table}`);
}
