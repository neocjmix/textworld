import {cellKey} from '../../shared/world.js';
import {Weathering} from './policy.js';

export function persistGlyph(upsert,glyph) {
  const g = glyph.grace;
  upsert.run(glyph.x, glyph.y, glyph.version, glyph.source, glyph.r, glyph.h, glyph.d, glyph.warned ? 1 : 0,
    g ? JSON.stringify({raw:g.raw, ix:g.ix, seq:g.seq, budget:g.budget}) : null);
}

const matches = (cell,glyph) => cell?.version === glyph.version && cell.width === glyph.width && cell.text === glyph.text;

// Build the next set of windows in acceptance order. The published policy
// keeps running on the old map, including hearts which do not increment seq.
// Only a bounded number of changed heads have to be revisited at cutover.
export function prepareWeather(runtime,plan,from,to,job,staging) {
  const {policy:current,world}=runtime;
  const policy=new Weathering({...to,epoch:from.epoch+1,profile:current.profile});
  const {upsert,remove}=staging.prepareWeather();
  const touched=new Set(), deletes=[], updates=[];
  job.weathered=glyph=>{
    if (world.epoch!==from.epoch || glyph.version>from.seq || job.cancelled) return;
    touched.add(glyph);
    if (touched.size>2048) job.cancelled=true;
  };
  const mapped=g=>{
    const p=plan.point(g.x,g.y);
    return plan.cells.get(cellKey(p.x,p.y));
  };
  function move(glyph,cell,late=false) {
    const moved=runtime.glyph(cell,glyph.source,glyph);
    policy.place(moved);
    if (glyph.grace) runtime.bindGrace(moved,glyph.grace);
    if (glyph.source!=='legacy') {
      if (late) updates.push(moved);
      else persistGlyph(upsert,moved);
    }
  }
  function fallback(cell) {
    if (cell.width && cell.text?.trim() && !policy.at(cell.x,cell.y)) policy.place(runtime.glyph(cell,'legacy'));
  }
  return {
    *stage() {
      for (const glyph of current.glyphs) {
        // Newly accepted writes follow in the final patch. Deletion while
        // iterating a Set is safe: any old row already copied is removed there.
        if (glyph.version>from.seq) break;
        const cell=mapped(glyph);
        if (matches(cell,glyph)) move(glyph,cell);
        yield;
      }
    },
    fallback,
    revise(patch,dirty) {
      if (runtime.retiring.length || current.epoch!==from.epoch) return false;
      if (patch) {
        for (const old of policy.remove(patch.removals.values())) deletes.push(old);
        const arrivals=[...dirty.values()].filter(c=>c.width && c.text?.trim()).sort((a,b)=>a.version-b.version);
        for (const c of arrivals) {
          const cell=mapped(c), glyph=current.at(c.x,c.y);
          if (!matches(cell,c) || policy.at(cell.x,cell.y)) return false;
          if (glyph && matches(c,glyph)) move(glyph,cell,true);
          else fallback(cell);
        }
      }
      for (const glyph of touched) {
        if (!matches(world.getCell(glyph.x,glyph.y),glyph)) continue;
        const cell=mapped(glyph);
        if (!matches(cell,glyph)) continue;
        const moved=policy.at(cell.x,cell.y);
        if (!current.alive(glyph)) {
          // In TTL mode the text can outlive a retired policy entry.
          if (moved) { policy.drop(moved); deletes.push(moved); }
          fallback(cell);
          continue;
        }
        if (!moved || !matches(cell,moved) || moved.source!==glyph.source) return false;
        // Retain set order when only the score, warning or grace changed.
        const {r,h,d,shown,warned}=glyph;
        Object.assign(moved,{r,h,d,shown,warned,grace:null});
        if (glyph.grace) runtime.bindGrace(moved,glyph.grace);
        if (moved.source!=='legacy') updates.push(moved);
      }
      return true;
    },
    install() {
      for (const glyph of deletes) remove.run(glyph.x,glyph.y);
      for (const glyph of updates) persistGlyph(upsert,glyph);
    },
    publish() {
      policy.seq=world.seq;
      Object.assign(current,policy);
      runtime.record('weathering.remapped',policy.glyphs.size);
    },
  };
}
