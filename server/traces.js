import { cellKey, wrap } from '../shared/world.js';
import { readAcrostic, packAcrostic, missingPart, offeredTo, residentInitial } from './acrostic.js';
import { isolatedEnd, shortLine } from '../shared/short-line.js';
import { wordChainReader } from './word-chain.js';
import { chunkOf } from '../shared/regions.js';
import { inkRange } from './ink-range.js';

// The WebSocket authority assigns these operation ids. Keep the distinction
// across restarts without sending an author token or storing another history.
export function browserInk(cell) {
  return !!cell?.author && cell.group?.startsWith(cell.author + ':input:') === true;
}
export const residentInk = cell => !!cell?.author && cell.group?.startsWith(cell.author + ':invitation:') === true;
export const terminal = cell => (cell?.text === '?' || cell?.text === '？' || cell?.text === '…') &&
  (browserInk(cell) || residentInk(cell));
// Ordinary keyboards often produce three full stops instead of U+2026.
export const ending = (c,world) => terminal(c) || c?.text==='.' && browserInk(c) && [1,2].every(dx=>{
  const prev=world.getCell(c.x-dx,c.y);
  return prev?.text==='.' && prev.author===c.author;
});
const ink = c => c && (c.width === 0 || !!c.text?.trim());
const packed = c => [c.x, c.y, c.version];
const blooms = line => line.length >= 3 && new Set(line.map(c=>c.author)).size >= 3;
const MAX_EXTRA_FLOWERS = 16;
// At a boundary, give the previously selected drawing eight columns
// (about three rows) of slack. Only compete among intact subscribed lines.
const retained = (at,c) => at && at[0]===c.x && at[1]===c.y && at[2]===c.version ? 8 : 0;

// Infer a spatial association, not the meaning of anyone's words. A question
// needs at least one glyph before its punctuation. Across a wrap or a CJK
// tail, measure gaps in columns, and allow an ordinary word space in a line.
export function readTrace(world, end) {
  const at = (dx, dy) => world.getCell(end.x + dx, end.y + dy);
  if (!ending(end,world) || ink(at(end.width,0)) && at(end.width,0).author === end.author) return null;
  let anchor = end, len = 0, gap = 0;
  for (let dx = 1; dx < Math.min(44, world.width); dx++) {
    const c = at(-dx, 0);
    if (!ink(c)) { if (++gap > 1) break; continue; }
    if (c.author !== end.author) break;
    gap = 0;
    if (c.width && !terminal(c) && c.text!=='.') { anchor = c; len = dx; }
  }
  if (!len) return null;
  const other = c => c?.width && c.text?.trim() && c.version > end.version && c.author !== end.author && browserInk(c);
  // If the author is still writing on this line, leave the line alone.
  let reply = null;
  for (let dx = end.width; dx <= end.width + 5; dx++) {
    const c = at(dx, 0);
    if (!ink(c)) continue;
    if (other(c)) reply = c;
    else if (c.author === end.author) return null;
    break;
  }
  for (let dy = 1; dy <= 2 && !reply; dy++) {
    for (let dx = -len - 3; dx <= Math.min(-len + 10, 2); dx++) {
      const c = at(dx, dy);
      if (other(c)) { reply = c; break; }
    }
  }
  return { anchor, end, reply, resident:residentInk(end), index:chunkOf(end.x,end.y,world.width) };
}

// Keep a few beginnings with a two-column margin. A sequence of hands
// can form without anybody knowing a keyword or using punctuation.
function beginning(world,c) {
  return c?.width && browserInk(c) && ink(c) && !ink(world.getCell(c.x-1,c.y)) && !ink(world.getCell(c.x-2,c.y));
}
// A question at the start has its own brace. A question in response
// can be *both* an answer and the next opening. Accept very short replies
// only directly under an intact short line, never a neighbouring column.
function plainPair(world,[a,b]) {
  const above=world.getCell(a.x,a.y-1);
  if ((ink(above) && !residentInk(above)) || ink(world.getCell(b.x,b.y+1))) return false;
  for (const c of [a,b]) {
    let letters=0,gap=0,asked=false;
    for(let i=0;i<Math.min(44,world.width);i++) {
      const g=world.getCell(c.x+i,c.y);
      if (!ink(g)) { if (++gap>=2) break; continue; }
      if (g.author!==c.author || !browserInk(g)) return false;
      if (ending(g,world)) asked=true;
      if (g.width && /[\p{L}\p{N}]/u.test(g.text)) letters++;
      gap=0;
    }
    if (asked || letters<2) {
      if (c!==b || b.x!==a.x || !letters || !/\p{L}/u.test(b.text) ||
          !isolatedEnd(world,a,browserInk,true)) return false;
    }
  }
  return true;
}
// A passing resident may have answered a greeting. The resident can
// connect the hands above and below, never count as a third human hand.
// Verify both original spans from surviving cells on every read. Even a
// single missing letter or a later replacement turns it back into paper.
export function caller(world,bot) {
  if (!residentInk(bot) || bot.text!=='봇') return;
  const parts=/:invitation:reply:(\d{1,2}):(\d{1,2}):/.exec(bot.group);
  if (!parts) return;
  const head=world.getCell(bot.x,bot.y-1);
  if (!beginning(world,head) || !beginningOfReply(world,bot)) return;
  const from=Number(parts[1]),to=Number(parts[2]);
  if (from<2 || from>21 || to<3 || to>21) return;
  for(let i=0;i<from;i++) {
    const c=world.getCell(head.x+i,head.y);
    if (!browserInk(c) || c.author!==head.author || c.version>=bot.version || c.text==='' && c.width!==0) return;
  }
  for(let i=0;i<to;i++) if (world.getCell(bot.x+i,bot.y)?.version!==bot.version) return;
  return head;
}

function beginningOfReply(world,c) {
  return !ink(world.getCell(c.x-1,c.y)) && !ink(world.getCell(c.x-2,c.y));
}

// Two or three answers can start together and finish out of order. Accept
// this only below an older opening, in the exact same column, with distinct
// hands and within one step of the existing five-second ink clock. We never
// store who tapped a dot or change the direction of a word-chain link.
function atOnce(line,next,bridge) {
  if(line.length<2 || next.x!==line.at(-1).x)return false;
  for(let count=1;count<=2 && count<line.length;count++) {
    const leader=line.at(-1-count);
    const source=bridge && leader===line[0] ? bridge : leader;
    if(source.x!==next.x || next.version<=source.version)continue;
    const responses=[...line.slice(-count),next];
    if(!responses.every(c=>c.x===next.x && c.version>source.version))continue;
    if(new Set([leader,...responses].map(c=>c.author)).size!==responses.length+1)continue;
    const times=responses.map(c=>c.updatedAt);
    if(Math.max(...times)-Math.min(...times)<=5000)return true;
  }
  return false;
}

function gathering(world,head) {
  const line=[head];
  const middle=world.getCell(head.x,head.y+1);
  const bridge=!!middle && caller(world,middle)?.version===head.version;
  // Stay in a single narrow lane. A column of a drawing left by one hand,
  // an older line underneath, an empty row or an agent breaks the sequence.
  for(let row=bridge?2:1;row<Math.min(world.height,6);row++) {
    let next;
    for(const dx of [0,-1,1,-2,2,-3,3]) {
      const c=world.getCell(head.x+dx,head.y+row);
      if(beginning(world,c)) {next=c;break;}
    }
    const last=line.at(-1);
    if(!next || next.author===last.author || next.version<=head.version ||
        bridge && next.version<=middle.version ||
        next.version<=last.version && !atOnce(line,next,bridge && middle)) break;
    line.push(next);
  }
  return line.length>=3 || line.length===2 && (bridge || plainPair(world,line)) ? line : null;
}

// The first human line below an automatic prompt belongs to the reader
// who wrote it. If they leave, offer *their* words, never the bot's colour.
// A greeting the resident answered has its own path via caller().
function leftUnder(world,t,active) {
  const {anchor:label,end:stop,reply:head}=t;
  if (!t.resident || !head || active.has(head.author) || label.text!=='봇' ||
      stop.version!==label.version || label.group.includes(':invitation:reply:') ||
      ![1,2].includes(wrap(head.y-label.y,world.height))) return;
  const length=wrap(stop.x-label.x,world.width);
  if (length>44 || world.getCell(label.x+2,label.y)?.text!=='·') return;
  for(let i=0;i<length;i++) if(world.getCell(label.x+i,label.y)?.version!==label.version)return;
  for(let dx=-3;dx<=3;dx++) {
    const above=world.getCell(head.x+dx,head.y-1);
    if (ink(above) && above.version!==label.version || ink(world.getCell(head.x+dx,head.y+1))) return;
  }
  const end=shortLine(world,head,browserInk,true);
  if (end) return {anchor:head,end,index:chunkOf(end.x,end.y,world.width)};
}

// Both indexes are derived from surviving ink. Work per visible chunk and
// the amount sent over the wire are bounded even for densely dotted paper.
export class TraceIndex {
  constructor(world) { this.world = world; this.reset(); }
  reset() {
    this.epoch = this.world.epoch;
    this.bins = new Map();
    this.selected = new WeakMap();
    this.starts = new Map();
    this.headCount=0;
    this.changed(this.world.cells.values(),true);
  }
  track(c) {
    if (!c) return;
    const index=chunkOf(c.x,c.y,this.world.width);
    const bin=this.starts.get(index);
    if (!c.width && !bin) return;
    const key=cellKey(c.x,c.y);
    if (bin?.delete(key)) this.headCount--;
    if (beginning(this.world,c) || residentInitial(c) && beginningOfReply(this.world,c)) {
      const heads=bin || new Map();
      heads.set(key,c);
      this.headCount++;
      if (heads.size>48) { heads.delete(heads.keys().next().value); this.headCount--; }
      if (!bin) this.starts.set(index,heads);
    } else if (bin && !bin.size) this.starts.delete(index);
  }
  changed(cells, rebuilding=false) {
    const { world } = this;
    for (const c of cells) {
      this.track(c);
      if (!rebuilding) for (let dx=1;dx<=2;dx++) {
        // A space or erasure can expose another head on the right or
        // complete ASCII '...' across two operations.
        const right=world.getCell(c.x+dx,c.y);
        if (!right?.width) continue;
        this.track(right);
        if (right.text==='.') this.trackPunctuation(right);
      }
      this.trackPunctuation(c);
    }
  }
  trackPunctuation(c) {
    const {world,bins}=this;
    const index = chunkOf(c.x, c.y, world.width);
    const bin = bins.get(index);
    const possible=ending(c,world);
    if (!possible && !bin) return;
    const key = cellKey(c.x, c.y);
    const entry = bin || new Map();
    entry.delete(key);
    if (possible) entry.set(key,c);
    if (entry.size) bins.set(index,entry); else bins.delete(index);
  }
  sample(active) {
    if (this.epoch !== this.world.epoch) this.reset();
    const { world, bins } = this;
    if (!bins.size && this.headCount < (active?1:2)) return null;
    if (!active && !bins.size && this.headCount === 2) {
      const candidates=[...this.starts.values()].flatMap(chunk=>[...chunk.values()]);
      if (!candidates.some(head=>gathering(world,head))) return null;
    }
    const rows = new Map(), groups = new Map(), chain=wordChainReader(world,browserInk);
    const freshest=new Map(), poems=new Map();
    const compare=(a,b)=>freshest.get(b)-freshest.get(a) || b.length-a.length;
    const together = index=>{
      if (groups.has(index)) return groups.get(index);
      const heads=this.starts.get(index);
      if (!heads || this.headCount<2) return [];
      const endings=new Map();
      for (const c of [...heads.values()].reverse()) {
        const automatic=residentInitial(c);
        if (world.getCell(c.x,c.y)?.version!==c.version || !automatic && !beginning(world,c)) continue;
        const poem=this.headCount>=3 && readAcrostic(world,c,browserInk,active);
        if (poem) {
          if (!poems.has(index)) poems.set(index,[]);
          poems.get(index).push(poem);
        }
        if (automatic) continue;
        const line=gathering(world,c);
        if (line && line.length>(endings.get(line.at(-1))?.length || 0)) {
          freshest.set(line,Math.max(...line.map(c=>c.version)));
          endings.set(line.at(-1),line);
        }
      }
      const found=[...endings.values()];
      groups.set(index,found);
      return found;
    };
    // Share the derived pairs between viewers, but send a mark's cell and
    // version only to a participant already subscribed to both endpoints.
    const inChunk = index => {
      if (rows.has(index)) return rows.get(index);
      const bin = bins.get(index);
      if (!bin) return [];
      const hits = [];
      let bot;
      for (const c of [...bin.values()].slice(-10).reverse()) {
        // A tombstone or replacement wins over a stale copy of the index.
        if (world.getCell(c.x,c.y)?.version !== c.version) continue;
        const t = readTrace(world,c);
        if (t?.resident && !t.reply) bot??=t;
        else if (t) hits.push(t);
        if (hits.length === 2) break;
      }
      if(hits.length<2 && bot)hits.push(bot);
      rows.set(index,hits);
      return hits;
    };
    // A stranger can follow the colours of a recent verse or a relay.
    // Run the costly word check once per sampled group, never per spectator.
    const invitations=new Map();
    function invites(line) {
      if (!invitations.has(line)) {
        const recent=world.now()-Math.max(...line.map(c=>c.updatedAt))<45*60000;
        invitations.set(line,recent && (new Set(line.map(c=>c.author)).size>=3 ||
          wrap(line[1].y-line[0].y,world.height)===2 ||
          !!chain.adjacent(line.at(-2),line.at(-1))));
      }
      return invitations.get(line);
    }
    // A short ordinary pair can be found by one later reader even without
    // a punctuation mark or repeated syllable. Only on deserted paper,
    // with both writers gone and both complete starts still fresh.
    const pairs=new Map();
    function leftTogether(line) {
      if(!active || line.length!==2)return false;
      if(!pairs.has(line)) pairs.set(line,
        line[0].x===line[1].x && wrap(line[1].y-line[0].y,world.height)===1 &&
        line.every(c=>!active.has(c.author) && !!shortLine(world,c,browserInk,true)));
      return pairs.get(line);
    }
    // A traveller who has just stopped typing needn't log out before the
    // other hand can answer. Reuse the same surviving short-line check once
    // per observed chunk. A passing cursor or a drawing doesn't qualify.
    const paused=new Map();
    const currentLines=index=>{
      if (paused.has(index)) return paused.get(index);
      const matches=[];
      for(const anchor of [...this.starts.get(index).values()].slice(-8).reverse()) {
        const writer=active.get(anchor.author);
        if(!writer?.horizon || writer.lastInkAt==null || writer.settledAt!==writer.lastInkAt ||
            writer.peer.y!==anchor.y)continue;
        const elapsed=world.now()-writer.lastInkAt;
        if(elapsed<900 || elapsed>45000)continue;
        const end=shortLine(world,anchor,browserInk);
        if (!end) continue;
        const x=wrap(end.x+end.width,world.width);
        // A keyboard can finish a composition with one written space.
        // Do not treat a move, a second space, or a neighbour's as one.
        let space;
        if (writer.peer.x!==x) {
          space=world.getCell(x,end.y);
          if (wrap(x+1,world.width)!==writer.peer.x || space?.text!==' ' ||
              !browserInk(space) || space.author!==anchor.author || space.version<end.version) continue;
        }
        if ((space||end).version!==writer.lastInkSequence) continue;
        matches.push({anchor,end,hand:writer.peer,space});
      }
      paused.set(index,matches);
      return matches;
    };
    const afterPrompt=new Map();
    const isolated=new Map();
    const quietLine=index=>{
      if (isolated.has(index)) return isolated.get(index);
      const heads=this.starts.get(index);
      if (!heads) return;
      // Sample a few surviving heads just once per chunk per pulse, even
      // when several observers arrive from opposite directions.
      for (const anchor of [...heads.values()].slice(-8).reverse()) {
        if (active.has(anchor.author)) continue;
        const end=shortLine(world,anchor,browserInk);
        if (!end) continue;
        const record={anchor,end,index:chunkOf(end.x,end.y,world.width)};
        isolated.set(index,record);
        return record;
      }
      isolated.set(index,null);
    };
    // Deduplicate overlapping six-line windows once for identical
    // subscriptions in this pulse. Exact chunk lists only, no coordinates,
    // author choices or visibility decisions shared between different views.
    const views=new Map();
    const windows=(chunks,visible)=>{
      if (this.headCount<2) return [];
      const key=[...chunks].join(',');
      if (views.has(key)) return views.get(key);
      const candidates=[],used=new Set(),distinct=[];
      for (const index of chunks) {
        for (const line of together(index)) if (line.every(visible)) candidates.push(line);
      }
      for (const line of candidates.sort(compare)) {
        if (line.some(c=>used.has(c))) continue;
        for (const c of line) used.add(c);
        distinct.push(line);
      }
      if (views.size<32) views.set(key,distinct);
      return distinct;
    };
    return (actor, chunks, alone=false, yieldToReaders) => {
      const close = [], distant = [], exchanges=[], threads=[];
      const prompts=[], automatic=[];
      let human=false;
      const invitation=line=>invites(line) || alone && leftTogether(line);
      const visible = c => chunks.has(chunkOf(c.x,c.y,world.width));
      const link=cells=>{
        if (cells && threads.length<5 && cells.every(visible)) threads.push(cells.map(packed));
      };
      for (const index of chunks) {
        for (const { anchor, end, reply, resident } of inChunk(index)) {
          if (!visible(anchor) || (reply && !visible(reply))) continue;
          if (resident && reply) link(chain.invitation(end,reply));
          const opener=resident && caller(world,anchor);
          const entry=[packed(anchor), packed(end), reply && packed(reply), resident ? 1 : 0];
          if (opener && visible(opener)) entry.push(packed(opener));
          if(!resident && end.author!==actor.peer.id || reply && reply.author!==actor.peer.id ||
             opener && opener.author!==actor.peer.id)human=true;
          if(resident && !reply && !opener)prompts.push(entry);
          else close.push(entry);
        }
        if (close.length >= 10) break;
      }
      const shared=windows(chunks,visible);
      const { x, y, id } = actor.peer;
      // A newly paused line can still be outside the glass or under a
      // control. Keep a bounded set *within the subscription* so the phone
      // can choose one readable line near the hand. No new remote cues.
      const current=[];
      const distance=(a,b,n)=>Math.abs(wrap(a-b+n/2,n)-n/2);
      if (actor.horizon && active?.get && active.size>1) for(const index of chunks) {
        if (!this.starts.has(index)) continue;
        for(const row of currentLines(index)) {
          if(row.anchor.author===id || !visible(row.end) || !visible(row.hand) || row.space && !visible(row.space))continue;
          const score=distance(x,row.anchor.x,world.width)+3*distance(y,row.anchor.y,world.height);
          let place=0;
          while (place<current.length && (score>current[place].score ||
            score===current[place].score && row.end.version<=current[place].end.version)) place++;
          if (place<4) {
            current.splice(place,0,{...row,score});
            if (current.length>4) current.pop();
          }
        }
      }
      // One small vertical word per reader. Inspect the same bounded
      // beginnings as ordinary rows and only on the subscribed paper.
      const previous=this.selected.get(actor);
      let stanza, rank=Infinity, newest=0;
      if (poems.size && actor.horizon) for(const index of chunks) {
        for (const poem of poems.get(index)||[]) {
          const head=poem.heads[0];
          if (poem.hands===1 && head.author===id) continue;
          if (poem.label && !poem.hands && (human || shared.length || current.length)) continue;
          const score=distance(x,head.x,world.width)+3*distance(y,head.y,world.height)-retained(previous?.verse,head)+
            (poem.label && !poem.hands ? world.width+world.height : 0);
          if (score>rank || score===rank && poem.latest<=newest) continue;
          const packet=packAcrostic(world,poem,visible);
          if (!packet) continue;
          const invite=alone && offeredTo(poem,id);
          if (invite || poem.label) packet.push(invite ? 1 : 0);
          if (poem.label) packet.push([poem.label.x,poem.label.y,poem.label.cols]);
          stanza=packet; rank=score; newest=poem.latest;
        }
      }
      const live=current.map(row=>{
        const entry=[packed(row.anchor),packed(row.end),1];
        if (row.space) entry.push(row.space.version);
        return entry;
      });
      const nearby=inkRange(world,x,y,alone);
      // Outside the observation: a coarse direction of ink. No phrase, name,
      // exact coordinate or version. Never signal your own question to you.
      // A sentence can extend over a chunk seam. Its end may already be
      // subscribed while the beginning is still outside. In that case show
      // the missing chunk, never the coordinate of the unobserved glyph.
      function coarse(t) {
        if (visible(t.end)) return visible(t.anchor)?null:chunkOf(t.anchor.x,t.anchor.y,world.width);
        if (visible(t.anchor)) return t.index;
        const mid=wrap(t.anchor.x+Math.floor(wrap(t.end.x-t.anchor.x,world.width)/2),world.width);
        const k=chunkOf(mid,t.end.y,world.width);
        return chunks.has(k)?t.index:k;
      }
      let missingVerse,handoff;
      for (const {index:k} of nearby) {
        if (distant.length >= 3) break;
        if (actor.horizon && !distant.length && !exchanges.length && this.starts.has(k)) {
          const line=together(k).find(row=>!row.every(visible) && !row.some(c=>c.author===id) && invitation(row));
          if (!line && alone && !stanza && !shared.length && !live.length && !missingVerse) {
            for (const poem of poems.get(k)||[]) {
              if (!offeredTo(poem,id)) continue;
              const missing=missingPart(world,poem,visible);
              if (!missing) continue;
              const head=poem.heads[0], other=poem.rows.find(r=>r && r.first.author!==head.author)?.first;
              const target=chunkOf(missing.x,missing.y,world.width);
              if (!nearby.some(place=>place.index===target)) continue;
              missingVerse=[target,world.authorColorAt(head.author,head.version)];
              if (other) missingVerse.push(world.authorColorAt(other.author,other.version));
              break;
            }
          }
          if (line) {
            const missing=line.find(c=>!visible(c));
            const a=line.at(-2), b=line.at(-1);
            exchanges.push([chunkOf(missing.x,missing.y,world.width),world.authorColorAt(a.author,a.version),
              world.authorColorAt(b.author,b.version)]);
          }
        }
        if (!bins.has(k)) continue;
        const hits=inChunk(k);
        if (!handoff && alone && active && actor.horizon) for (const hit of hits) {
          if (!hit.resident || !hit.reply || hit.reply.author===id) continue;
          if (!afterPrompt.has(hit)) afterPrompt.set(hit,leftUnder(world,hit,active));
          const choice=afterPrompt.get(hit);
          if (!choice) continue;
          const to=coarse(choice);
          if (to!=null && !nearby.some(place=>place.index===to)) continue;
          handoff=choice; break;
        }
        const t = hits.find(t => !t.resident && !t.reply && t.end.author !== id && coarse(t)!=null);
        if(!automatic.length && !t) {
          const prompt=hits.find(t=>t.resident && !t.reply && coarse(t)!=null);
          if(prompt)automatic.push([coarse(prompt),world.authorColorAt(prompt.end.author,prompt.end.version)]);
        }
        if (t) {
          const direction=coarse(t);
          if (!distant.some(d=>d[0]===direction)) distant.push([direction,world.authorColorAt(t.end.author,t.end.version)]);
        } else if (actor.horizon && !exchanges.length) {
          // Anyone in the area can discover the colours of a recent human
          // exchange. Only the two coarse palette numbers leave the chunk.
          const pair=hits.find(t=>t.reply && !t.resident && t.reply.author!==id && t.end.author!==id &&
            world.now()-t.reply.updatedAt<45*60000 && coarse(t)!=null);
          if (pair) exchanges.push([coarse(pair),world.authorColorAt(pair.end.author,pair.end.version),
            world.authorColorAt(pair.reply.author,pair.reply.version)]);
        }
      }
      if (!distant.length) distant.push(...exchanges);
      if (missingVerse && !distant.length && !close.length && !threads.length) distant.push(missingVerse);
      // Only a short-lived hint on the existing socket. The GM receives
      // no coordinates, identities or text about that other line.
      if (distant.length || shared.length || human || live.length || stanza?.[2]) yieldToReaders?.();
      if (!stanza && shared.length<=3 && previous) this.selected.delete(actor);
      if (shared.length || live.length || stanza) {
        // Keep the latest, a local exchange I took part in and a nearby
        // opening. Three newer lines behind a toolbar shouldn't silence
        // an answer at the cursor. Keep at most three reply candidates.
        const paths=[];
        let selected=shared, local;
        if (shared.length>3) {
          let own,closest=Infinity;
          for (let i=1;i<shared.length;i++) {
            const line=shared[i], end=line[line.length-1];
            if (!own && line.some(c=>c.author===id)) own=line;
            const gap=distance(x,end.x,world.width)+3*distance(y,end.y,world.height)-retained(previous?.line,line[0]);
            if (gap<closest) { local=line; closest=gap; }
          }
          selected=new Set([shared[0]]);
          if (own) selected.add(own);
          selected.add(local);
          for (const line of shared) {
            if(selected.size===3)break;
            selected.add(line);
          }
        }
        if (stanza || local) this.selected.set(actor,{verse:stanza?.[0][0],line:local && packed(local[0])});
        for (const line of selected) {
          for (let i=1;i<line.length;i++) link(chain.adjacent(line[i-1],line[i]));
          paths.push([line.map(packed), blooms(line) ? 1 : 0,
            invitation(line) && !line.some(c=>c.author===id) ? 1 : 0]);
          if (paths.length===3) break;
        }
        // A blossom belongs to the surviving rows, even as a different
        // opening moves into reach. Extra drawings have no invitation or
        // tap target. Only send complete, already subscribed groups.
        if (shared.length>3) {
          for (const line of shared) {
            if (selected.has(line) || !blooms(line)) continue;
            paths.push([line.map(packed),1,0,1]);
            if (paths.length===3+MAX_EXTRA_FLOWERS) break;
          }
        }
        if (stanza) return [close,live.length ? [] : distant,paths,threads,live[0]||null,live.slice(1),stanza];
        if (live.length) {
          const packet=[close,[],paths,threads,live[0]];
          if (live.length>1) packet.push(live.slice(1));
          return packet;
        }
        return threads.length ? [close,distant,paths,threads] : [close,distant,paths];
      }
      if (threads.length) return [close,distant,[],threads];
      if (distant.length || close.some(entry=>!entry[3] || entry[4])) return [close, distant];
      const fallback=()=>close.length ? [close,[]] :
        prompts.length || automatic.length ? [prompts.slice(0,3),automatic] : null;
      if (!alone || !active || !actor.horizon) return fallback();
      // Last resort only. A real neighbour, a question or an existing
      // exchange always wins. Never reveal an unsubscribed endpoint.
      let choice;
      if (!close.length) for (const {index} of nearby) {
        if (!this.starts.has(index)) continue;
        const row=quietLine(index);
        if (row && row.anchor.author!==id) { choice=row; break; }
      }
      if (!choice && handoff && (!close.length || close.some(entry=>entry[2]?.[2]===handoff.anchor.version)))
        choice=handoff;
      if (!choice) return fallback();
      yieldToReaders?.();
      const k=coarse(choice);
      const {anchor,end}=choice;
      if (k!=null) return [close,[[k,world.authorColorAt(anchor.author,anchor.version)]]];
      return [close,[],[],[],[packed(anchor),packed(end)]];
    };
  }
}
