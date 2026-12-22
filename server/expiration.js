import { randomUUID } from 'node:crypto';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
import { firstFreshVersion } from './retention.js';
import { readAcrostic } from './acrostic.js';
import { browserInk } from './traces.js';

export const EXPIRY_BATCH = 64;

// Shared timestamps may precede a write by up to five seconds. Wait that
// additional interval so no glyph expires before its actual lifetime ends.
export function expire(world, publish = () => {}, limit = EXPIRY_BATCH, recordLag) {
  const cutoff = world.now() - EXPIRY_AGE_MS - 5000;
  const weathering = world.weathering?.active ? world.weathering.expiryQuery() : null;
  const candidates = weathering ? wallClockCandidates(world, cutoff, weathering, limit) : world.expiredCandidates(cutoff, limit);
  if (!candidates.length) return 0;
  if (recordLag) {
    const oldest = Math.min(...candidates.map(({x, y}) => world.getCell(x, y).updatedAt));
    recordLag(cutoff - oldest);
  }
  const result = world.conditionalDelete({ id: randomUUID(), epoch: world.epoch, candidates });
  if (result.cells.length) publish(result);
  return result.cells.length;
}

// Only the three initials of an intact resident word are part of what
// visitors wrote. Keep their attribution with them. Never make a new
// copy or reset their age. A missing caption or last answer removes the
// exception. Finding the first cell uses the existing author/group index.
function partOfVerse(world,candidate) {
  const c=world.getCell(candidate.x,candidate.y);
  if (!c || c.version!==candidate.version || !c.group?.startsWith(c.author+':invitation:verse:')) return false;
  const at=world.statement("SELECT x,y FROM cells WHERE author=? AND groupId=? AND version=? AND text='봇' LIMIT 1")
    .get(c.author,c.group,c.version);
  if (!at) return false;
  const poem=readAcrostic(world,world.getCell(at.x,at.y+1),browserInk);
  return !!(poem?.label && poem.hands>0 && poem.heads[0].version===c.version);
}

// Under event weathering (world laws 3.1) the wall clock still ends three
// kinds of glyph: those written before the switch (they were promised the
// fifteen-minute life), automatic participants' glyphs, and, as a safety net,
// any glyph older than the backstop. The filter runs before LIMIT, so old
// event-weathered glyphs can never crowd legacy ones out of a batch.
export function wallClockCandidates(world, cutoff, { fromSeq, backstopMs }, limit = EXPIRY_BATCH) {
  const ttlFence = firstFreshVersion(world, cutoff);
  const backstopFence = firstFreshVersion(world, world.now() - backstopMs - 5000);
  const rows=world.statement(`SELECT x,y,version FROM cells c WHERE text!='' AND (version<? OR (version<? AND (version<?
      OR EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version AND w.source!='public')
      OR NOT EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version))))
    ORDER BY version`).iterate(backstopFence, ttlFence, fromSeq);
  // Iterate in index order, once per version, until the *deletable*
  // batch is full. A page of answered words must not starve later expiry.
  const candidates=[];
  let version,held;
  for (const row of rows) {
    if (row.version!==version) {
      version=row.version;
      held=version>=fromSeq && version>=backstopFence && partOfVerse(world,row);
    }
    if (held) continue;
    candidates.push(row);
    if (candidates.length>=limit) break;
  }
  return candidates;
}
