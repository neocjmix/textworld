import { randomUUID } from 'node:crypto';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
import { firstFreshVersion } from './retention.js';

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

// Under event weathering (world laws 3.1) the wall clock still ends three
// kinds of glyph: those written before the switch (they were promised the
// fifteen-minute life), automatic participants' glyphs, and, as a safety net,
// any glyph older than the backstop. The filter runs before LIMIT, so old
// event-weathered glyphs can never crowd legacy ones out of a batch.
export function wallClockCandidates(world, cutoff, { fromSeq, backstopMs }, limit = EXPIRY_BATCH) {
  const ttlFence = firstFreshVersion(world, cutoff);
  const backstopFence = firstFreshVersion(world, world.now() - backstopMs - 5000);
  return world.db.prepare(`SELECT x,y,version FROM cells c WHERE text!='' AND (version<? OR (version<? AND (version<?
      OR EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version AND w.source!='public')
      OR NOT EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version))))
    ORDER BY version LIMIT ?`).all(backstopFence, ttlFence, fromSeq, limit);
}
