import { randomUUID } from 'node:crypto';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
import { firstFreshVersion } from './retention.js';
import { readAcrostic } from './acrostic.js';
import { browserInk, caller } from './traces.js';
import { isolatedEnd } from '../shared/short-line.js';

export const EXPIRY_BATCH = 64;

// Shared timestamps may precede a write by up to five seconds. Wait that
// additional interval so no glyph expires before its actual lifetime ends.
export function expire(world, publish = () => {}, limit = EXPIRY_BATCH, recordLag, sweep) {
  const cutoff = world.now() - EXPIRY_AGE_MS - 5000;
  const weathering = world.weathering?.active ? world.weathering.expiryQuery() : null;
  const candidates = weathering ? wallClockCandidates(world, cutoff, weathering, limit, sweep) : world.expiredCandidates(cutoff, limit);
  if (!candidates.length) return 0;
  if (recordLag) {
    const oldest = Math.min(...candidates.map(({x, y}) => world.getCell(x, y).updatedAt));
    recordLag(cutoff - oldest);
  }
  const result = world.conditionalDelete({ id: randomUUID(), epoch: world.epoch, candidates });
  if (result.cells.length) publish(result);
  return result.cells.length;
}

// A shared word can need its initials, and a short reply can need the
// question between two visitors. Keep only that original, fading ink.
// Find the attribution once per version via the existing author/group index.
function sharedInk(world,candidate) {
  const c=world.getCell(candidate.x,candidate.y);
  if (!c || c.version!==candidate.version) return false;
  const prefix=c.author+':invitation:';
  const reply=c.group?.startsWith(prefix+'reply:');
  if (!reply && !c.group?.startsWith(prefix+'verse:')) return false;
  const at=world.statement("SELECT x,y FROM cells WHERE author=? AND groupId=? AND version=? AND text='봇' LIMIT 1")
    .get(c.author,c.group,c.version);
  if (!at) return false;
  if (reply) {
    const bot=world.getCell(at.x,at.y);
    const first=caller(world,bot);
    const next=world.getCell(at.x,at.y+1);
    // Do not prolong an idle monologue, ambiguous offset, drawing list or
    // a new line someone places in a vacated row much later on.
    return !!(first && next && next.author!==first.author && next.version>bot.version &&
      next.updatedAt<=bot.updatedAt+EXPIRY_AGE_MS && isolatedEnd(world,next,browserInk,true));
  }
  const poem=readAcrostic(world,world.getCell(at.x,at.y+1),browserInk);
  return !!(poem?.label && poem.hands>0 && poem.heads[0].version===c.version);
}

// Under event weathering (world laws 3.1) the wall clock still ends three
// kinds of glyph: those written before the switch (they were promised the
// fifteen-minute life), automatic participants' glyphs, and, as a safety net,
// any glyph older than the backstop. The filter runs before LIMIT, so old
// event-weathered glyphs can never crowd legacy ones out of a batch.
export function wallClockCandidates(world, cutoff, { fromSeq, backstopMs }, limit = EXPIRY_BATCH, sweep) {
  // The live scheduler yields between slices, including when nothing in
  // the slice may be erased. Always finish the version crossing the cut.
  // Otherwise the retained first page can block all later work. A direct
  // call without a sweep still searches for a full batch in one go.
  const resume=sweep?.epoch===world.epoch && sweep.from!=null;
  const ttlFence = resume ? sweep.ttl : firstFreshVersion(world, cutoff);
  const backstopFence = resume ? sweep.backstop : firstFreshVersion(world, world.now() - backstopMs - 5000);
  // FirstFreshVersion flushes on entry. Later slices also need to see
  // overwrites and deletions committed while the event loop was free.
  if (resume) world.flush();
  const start=resume ? sweep.from : 0;
  let end=Math.max(ttlFence,backstopFence);
  if (sweep) {
    const last=world.statement(`SELECT version FROM cells WHERE text!='' AND version>=? AND version<?
      ORDER BY version LIMIT 1 OFFSET 255`).get(start,end);
    const through=last ? last.version+1 : end;
    Object.assign(sweep,{epoch:world.epoch,ttl:ttlFence,backstop:backstopFence,from:through<end?through:null});
    end=through;
  }
  const rows=world.statement(`SELECT x,y,version FROM cells c WHERE text!='' AND version>=? AND version<?
      AND (version<? OR (version<? AND (version<?
      OR EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version AND w.source!='public')
      OR NOT EXISTS (SELECT 1 FROM weathering_glyphs w WHERE w.x=c.x AND w.y=c.y AND w.version=c.version))))
    ORDER BY version`).iterate(start,end,backstopFence,ttlFence,fromSeq);
  // Iterate in index order, once per version, until the *deletable*
  // batch is full. A page of answered words must not starve later expiry.
  const candidates=[];
  let version,held;
  for (const row of rows) {
    if (row.version!==version) {
      version=row.version;
      held=version>=fromSeq && version>=backstopFence && sharedInk(world,row);
    }
    if (held) continue;
    candidates.push(row);
    if (candidates.length>=limit) {
      // A batch can end inside a version. Restart at its surviving ink,
      // even if some of the prior candidates failed their version check.
      if (sweep) sweep.from=version;
      break;
    }
  }
  return candidates;
}
