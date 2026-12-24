import { randomUUID } from 'node:crypto';
import { wrap } from '../shared/world.js';
import { viewRectangle } from './visibility.js';
import { ScavengerSummons } from './scavenger-summons.js';
import { FeedingGrounds, closeTo, chance, chooseKind, appetite, onGlass, pantry, sampleLetters, nextBite, edible, blankPair } from './scavenger-food.js';

const KINDS=['silk','bloom','lens'];
const QUIET=45*60000;
// Seconds from surfacing to disappearing, including the final dive. Give
// each creature its own walking rhythm, independent of its appetite.
const habits={
  silk: {min:45,max:75,step:800,mouthful:1,travel:740,chew:1090},
  bloom:{min:40,max:65,step:1080,mouthful:2.6,travel:740,chew:1090},
  lens: {min:60,max:90,step:2100,mouthful:1.8,travel:1030,chew:2110}
};
const point=({x,y,width=1})=>({x,y,width});
const ref=({x,y,width,version,sample})=>({x,y,width,version,...(sample?{sample}:{})});
const live=a=>!a.closed && !a.draining && !a.detached && a.socket?.readyState===1;
const active=t=>t.discovered && t.phase!=='escape' && t.phase!=='leave';
// A pinned rehearsal must not starve a different cast or interrupt the rotation.
const shares=(a,b)=>a.preview===b.preview && (!a.preview || (a.pinned===b.pinned && a.once===b.once));

// One authoritative choreography per neighbourhood. Browsers report only
// what's on glass and whether a requested frame was actually drawn. A fast
// rehearsal can never join or issue a receipt for a destructive encounter.
export class Scavengers {
  constructor(world,{send,publish=()=>{},record=()=>{},random=Math.random}={}) {
    this.world=world;
    this.send=send;this.publish=publish;
    this.record=record;
    this.random=random;
    this.grounds=new FeedingGrounds(world);
    this.eyes=new Map();
    this.passes=new Map();
    this.trips=new Set();
    this.summons=new ScavengerSummons(this);
    this.next=0;
  }
  // Issued by the authenticated GM HTTP handler only. No key in a map URL.
  prunePasses(now) {
    for (const [key,end] of this.passes) if (end<=now) this.passes.delete(key);
  }
  issuePractice() {
    const now=this.world.now();
    this.prunePasses(now);
    if (this.passes.size>=16) this.passes.delete(this.passes.keys().next().value);
    const ticket=randomUUID();
    this.passes.set(ticket,now+60000);
    return ticket;
  }
  drop(actor) {
    const eye=this.eyes.get(actor);
    if (!eye) return;
    this.unwatch(eye);
    if (eye.signs?.length && live(actor)) this.signs(eye,[]);
    this.eyes.delete(actor);
  }
  nearby(eye,t) {
    // Limit discovery to a few drags around the hand. No world-wide radar.
    return shares(eye,t) && closeTo(eye.actor.peer,t.to,this.world,
      Math.min(180,eye.rect.cols/2+64),Math.min(96,eye.rect.rows/2+32));
  }
  unwatch(eye,panned=false) {
    const trip=eye.trip;
    if (!trip) return;
    trip.viewers.delete(eye);
    if (panned && eye.seen && active(trip) && this.nearby(eye,trip)) eye.trail=trip;
    if (live(eye.actor)) this.send(eye.actor.socket,{type:'visit',id:trip.id,phase:eye.trail?'away':'gone'});
    eye.trip=null;eye.ready=false;eye.proof=undefined;
  }
  signs(eye,points) {
    const prev=eye.signs;
    if (points.length===(prev?.length||0) &&
        points.every((p,i)=>prev[i].x===p.x && prev[i].y===p.y && prev[i].width===p.width)) return;
    if (this.send(eye.actor.socket,{type:'visitor-bearings',epoch:this.world.epoch,points})!==false)
      eye.signs=points;
  }
  bearings(eyes) {
    const visible=[...this.trips].filter(active);
    for (const e of eyes) {
      if (e.trail && (!this.trips.has(e.trail) || !active(e.trail) || !this.nearby(e,e.trail))) {
        if (e.once) this.send(e.actor.socket,{type:'visit',id:e.trail.id,phase:'gone'});
        e.trail=null;
      }
      if (!visible.length && !e.signs?.length) continue;
      const points=[];
      for (const t of visible) {
        if (e.trip===t || !this.nearby(e,t) || (e.once && (e.trip || e.trail && e.trail!==t))) continue;
        // Never include a target string, actor, scene id or challenge.
        points.push(point(t.to));
      }
      this.signs(e,points);
    }
  }
  receive(actor,msg) {
    if (!actor.horizon || actor.source!=='public_ws' || !live(actor)) return;
    const world=this.world, now=world.now();
    if (msg.epoch!==world.epoch) return;
    let eye=this.eyes.get(actor);
    if (msg.type==='sight') {
      const rect=msg.rect;
      if (!rect || ![rect.x,rect.y,rect.cols,rect.rows].every(Number.isSafeInteger) ||
          rect.x<0 || rect.x>=world.width || rect.y<0 || rect.y>=world.height ||
          rect.cols<1 || rect.rows<1 || rect.cols>actor.observer.view.cols || rect.rows>actor.observer.view.rows) {
        this.drop(actor);return;
      }
      if (!eye) {
        // An optical rehearsal has its own audience. It cannot be promoted
        // into an ordinary session by replaying a packet.
        if (actor.rehearsal===undefined && msg.practice===true) {
          const end=this.passes.get(msg.ticket);
          if (!end || end<=now) {
            if (!actor.practiceDenied) this.send(actor.socket,{type:'practice-ended'});
            actor.practiceDenied=true;
            return;
          }
          this.passes.delete(msg.ticket);
          actor.practiceUntil=now+600000;
        }
        const preview=(actor.rehearsal??=msg.practice===true);
        if (preview && now>=actor.practiceUntil) return;
        const once=preview && msg.once===true;
        eye={actor,preview,once,pinned:preview && KINDS.includes(msg.pinned)?msg.pinned:null};
        this.eyes.set(actor,eye);
        actor.visitAfter??=now+(once?9000:preview?1600:15000);
      }
      if (!eye.preview && Number.isSafeInteger(msg.since) && msg.since>=0)
        actor.sawAt=Math.max(actor.sawAt??-Infinity,now-msg.since);
      eye.rect=rect;eye.until=now+5200;eye.epoch=world.epoch;
      eye.view=viewRectangle(world,actor.peer,actor.observer.view);
      eye.writing=msg.writing===true;
      if (eye.trip && !onGlass(eye,eye.trip.to,world)) this.unwatch(eye,true);
      return;
    }
    const trip=eye?.trip;
    if (!trip || msg.id!==trip.id || trip.epoch!==world.epoch || eye.until<=now) return;
    if (msg.withdraw && msg.withdraw===eye.proof?.check) {
      eye.proof=undefined;
    } else if (msg.ready===true && !eye.ready) {
      eye.ready=true;
      if (trip.phase!=='prepare') this.show(eye,trip,now);
    } else if (msg.seen===true && eye.ready && trip.phase!=='prepare' && !eye.seen) {
      eye.seen=true;trip.discovered=true;
      if (!eye.preview) {
        actor.sawAt=now;
        this.record('visitor.witness');
      }
    } else if (eye.ready && eye.seen && trip.phase==='seek' && trip.check &&
        msg.check===trip.check && now-trip.asked<=640 && this.witness(eye,trip,now)) {
      eye.proof={check:trip.check,at:now};
    }
  }
  witness(eye,t,now) {
    if (!live(eye.actor) || eye.until<=now || eye.trip!==t || !eye.seen || eye.preview!==t.preview ||
        eye.epoch!==this.world.epoch || !onGlass(eye,t.to,this.world)) return false;
    eye.view=viewRectangle(this.world,eye.actor.peer,eye.actor.observer.view);
    return t.targets.every(c=>onGlass(eye,c,this.world));
  }
  show(eye,t,now) {
    const m={type:'visit',phase:t.phase,id:t.id,epoch:t.epoch,kind:t.kind,preview:t.preview};
    if (eye.ready && t.phase!=='prepare') Object.assign(m,{
      age:now-t.start,elapsed:now-t.born,step:t.step,travel:t.travel,chew:t.chew,
      from:t.from,to:t.to,targets:t.targets.map(ref),hits:t.hits.map(h=>now-h.at),
      ...(t.phase==='shock' || t.phase==='escape'?{source:t.source}:{}),
      ...(t.preview?{samples:t.samples,missing:t.missing}:{}),
    });
    else m.phase='prepare';
    this.send(eye.actor.socket,m);
  }
  watch(eye,t,now) {
    if (eye.trip || (eye.once && eye.trail && eye.trail!==t) || !shares(eye,t) || !onGlass(eye,t.to,this.world)) return;
    eye.trail=null;eye.trip=t;eye.seen=false;eye.ready=false;
    t.viewers.add(eye);
    this.show(eye,t,now);
  }
  phase(t,phase,now,duration) {
    t.phase=phase;t.start=now;t.due=now+duration;t.step++;t.check=null;
    if (phase!=='seek') t.targets=[];
    for (const eye of t.viewers) if (eye.ready) this.show(eye,t,now);
  }
  finish(t,now) {
    for (const eye of t.viewers) {
      if (t.preview) eye.actor.visitAfter=now+3000+this.random()*2200;
      this.unwatch(eye);
    }
    this.trips.delete(t);
    this.summons.finish(t);
  }
  heart(actor,visitor) {
    const eye=this.eyes.get(actor), t=eye?.trip, now=this.world.now();
    if (!t || !live(actor) || eye.epoch!==this.world.epoch || !eye.ready || !eye.seen || ['prepare','leave','escape'].includes(t.phase) ||
        !onGlass(eye,t.to,this.world) || eye.until<=now) return;
    // The browser picks the visible, moving body. Only a viewer of this precise
    // encounter may interrupt it. No client-supplied cell is ever touched.
    if (visitor!==undefined && visitor!==t.id) return;
    t.hits=t.hits.filter(h=>now-h.at<=5000);
    t.hits.push({at:now,actor});
    t.source=point(actor.peer);
    const flee=t.hits.length>=3 || t.hits.some(h=>h.actor!==actor);
    if (!t.preview) this.record(flee?'visitor.flee':'visitor.hit');
    // Discard the interrupted instruction and its outstanding challenge.
    this.phase(t,flee?'escape':'shock',now,flee?2350:1130);
    return true;
  }
  attempt(group,now,writers,call) {
    const first=group[0],{preview}=first;
    const p=call?.origin??point(first.actor.peer),world=this.world;
    // A deliberate second serving shares the first visit's food ledger.
    // It skips the wait, never the quota, protected writing or frame proof.
    let walkReason=call && !call.feed?'walk':undefined;
    const site=preview?{center:p,used:0,peak:0}:walkReason?null:this.grounds.site(p,now,{repeat:!!call});
    if(!site && !call)return;
    const center=site?.center??p;
    if ([...this.trips].some(t=>shares(t,first) && (closeTo(t.center,center,world,47,23) ||
        call && closeTo(t.center,p,world,47,23)))) return;
    const {choices,stock,limit}=site?pantry(world,site,group,writers,now):{choices:[],stock:0,limit:0};
    if (call) {
      if (stock<3 || !choices.length) walkReason??='food';
      else if (!limit) walkReason='budget';
    } else if ((!preview && (stock<12 || limit<3)) || ((!preview || first.once) && choices.length<3)) return;
    const samples=preview && choices.length<3 ? sampleLetters(world,first) : [];
    choices.push(...samples);
    if (!choices.length && !call) return;
    const last=first.actor.lastRehearsal;
    const kind=call?.kind || first.pinned || (preview ? KINDS[(KINDS.indexOf(last)+1)%3] : chooseKind(this.random()));
    const left=walkReason?0:Math.min(choices.length,preview?Infinity:limit,appetite(this.random));
    const t={kind,preview,pinned:first.pinned,once:first.once,id:randomUUID(),epoch:world.epoch,phase:'prepare',start:now,due:now+15000,
      center,stock,choices,left,walkReason,samples:samples.map(ref),missing:[],hits:[],viewers:new Set(),
      to:p,step:0,targets:[]};
    // Begin beside food that someone can see. There is no countdown and
    // neither the menu nor the text of a future bite goes over the wire.
    const start=call?p:nextBite(world,t,group,writers,now,this.random)[0];
    if (!start) return;
    t.to=t.from=point(start);
    this.trips.add(t);
    for (const eye of group) this.watch(eye,t,now);
    return t;
  }
  hunt(eyes,now,writers) {
    // One exponential clock per cluster, irrespective of how many hands
    // share it. Expired opportunities never accumulate while away.
    // A band is at least 25 columns wide. A leader within 24 columns
    // must be in this band or its immediate neighbours around the torus.
    // Keep the earliest match so that neither the groups nor dice change.
    const groups=[],bands=new Map();
    const count=Math.max(1,Math.floor(this.world.width/25));
    for (const e of eyes) {
      if (e.trip || e.trail || e.actor.visitAfter>now || (!e.preview && now-e.actor.sawAt<QUIET)) continue;
      const p=e.actor.peer,band=Math.floor(p.x*count/this.world.width);
      let first=Infinity;
      for (let dx=-1;dx<=1 && first!==0;dx++) {
        const keys=bands.get((band+dx+count)%count);
        if (!keys) continue;
        for (const i of keys) {
          if (i>=first) break;
          const leader=groups[i][0];
          if (shares(leader,e) && closeTo(leader.actor.peer,p,this.world)) {first=i;break;}
        }
      }
      if (first!==Infinity) groups[first].push(e);
      else {
        if (!bands.has(band)) bands.set(band,[]);
        bands.get(band).push(groups.length);
        groups.push([e]);
      }
    }
    for (const group of groups) {
      if (this.trips.size>=32) break;
      const preview=group[0].preview;
      if (preview && [...this.trips].filter(t=>t.preview).length>=8) continue;
      if (preview || this.random()<chance(group.some(e=>e.actor.sawAt===undefined))) this.attempt(group,now,writers);
    }
  }
  bite(t,now,writers) {
    const {world}=this;
    const confirmed=[...t.viewers].some(e=>e.proof?.check===t.check && t.check &&
      now-e.proof.at<=450 && this.witness(e,t,now));
    if (!confirmed || t.epoch!==world.epoch) return false;
    // Revalidate every glyph in the mouthful, including both halves of
    // wide characters. Never transfer permission to a replacement letter.
    if (!t.targets.every(c=>c.sample ? t.preview && blankPair(world,c.x,c.y) : edible(world,c,now,writers))) return false;
    if (t.preview) t.missing.push(...t.targets.map(ref));
    else {
      if (!t.row || t.targets.length>t.left || world.resizeJob || world.flushFailures) return false;
      const result=world.conditionalDelete({id:randomUUID(),epoch:t.epoch,candidates:t.targets,reason:'scavenger'});
      const n=result.cells.reduce((n,c)=>n+Number(t.targets.some(g=>g.x===c.x&&g.y===c.y)),0);
      if (!n) return false;
      this.grounds.debit(t.row,n);
      this.record('visitor.eaten',n);
      this.publish(result);
    }
    t.left-=t.targets.length;
    for (const eye of t.viewers) if (eye.ready)
      this.send(eye.actor.socket,{type:'visit',id:t.id,phase:'ate',targets:t.targets.map(ref),step:t.step,epoch:t.epoch});
    return true;
  }
  rest(t,now) {
    const pause=1550+this.random()*2500;
    this.phase(t,'rest',now,Math.min(t.stop-now,t.nextMeal-now,pause));
  }
  stroll(t,now) {
    // Pick a non-feeding destination inside the shared patch of paper.
    // Never split an audience just to fill time between bites.
    const w=this.world,viewers=[...t.viewers].filter(e=>e.ready);
    const travel=habits[t.kind].step*(.85+this.random()*.45);
    if (!viewers.length || Math.min(t.stop,t.nextMeal)-now<travel+850) return false;
    const heading=this.random()*Math.PI*2;
    for(let i=0;i<8;i++) {
      const angle=heading+i*2.4, stride=4+this.random()*5;
      const p={x:wrap(t.to.x+Math.round(Math.cos(angle)*stride),w.width),
        y:wrap(t.to.y+Math.round(Math.sin(angle)*stride/2.6),w.height),width:1};
      if (!closeTo(p,t.center,w) || !viewers.every(e=>onGlass(e,p,w) &&
          wrap(p.x-e.rect.x,w.width)>=3 && wrap(p.x-e.rect.x,w.width)<e.rect.cols-3 &&
          wrap(p.y-e.rect.y,w.height)>=2 && wrap(p.y-e.rect.y,w.height)<e.rect.rows-2)) continue;
      t.from=t.to;t.to=p;t.travel=travel;t.chew=0;
      this.phase(t,'roam',now,travel);
      return true;
    }
    return false;
  }
  advance(t,now,writers) {
    if (t.phase==='prepare') {
      if (![...t.viewers].some(e=>e.ready)) {
        if (now>=t.due) {
          for (const eye of t.viewers) eye.actor.visitAfter=now+30000;
          this.finish(t,now);
        }
        return;
      }
      t.born=now;
      if (t.preview) for (const eye of t.viewers) eye.actor.lastRehearsal=t.kind;
      else {
        if (t.left) t.row=this.grounds.open(t.id,t.center,t.stock,now);
        this.record('visitor.appear');
      }
      const {min,max,mouthful}=habits[t.kind];
      t.mouthful=mouthful;t.bites=0;
      t.stop=now+1000*(min+(max-min)*this.random())-2100;
      t.eatBy=t.stop-7000-this.random()*4000;
      t.nextMeal=t.left?now+3100+this.random()*850:Infinity;
      this.phase(t,'rise',now,2200);
      return;
    }
    if (t.phase==='seek' && !t.check && now>=t.due-320 && now<t.due+250) {
      t.asked=now;t.check=randomUUID();
      for (const eye of t.viewers) if (eye.ready) this.send(eye.actor.socket,
        {type:'visit',phase:'check',epoch:t.epoch,id:t.id,step:t.step,check:t.check});
    }
    if (now<t.due) return;
    if (t.phase==='leave' || t.phase==='escape') return this.finish(t,now);
    if (now>=t.stop) return this.phase(t,'leave',now,2100);
    if (t.phase==='seek') {
      if (now<t.due+300 && ![...t.viewers].some(e=>t.check && e.proof?.check===t.check)) return;
      const ate=this.bite(t,now,writers);
      if (ate) t.bites++;
      if (!ate && !t.preview) this.record('visitor.skipped');
      t.choices=t.choices.filter(c=>!t.targets.includes(c));
      // Re-estimate from what fitted in the last mouthful. A strip of
      // contiguous writing and a few scattered letters need different pauses.
      t.mouthful=.55*t.mouthful+.45*t.targets.length;
      const count=Math.ceil(t.left/t.mouthful);
      // Make a second bite legible early, then take uneven, bounded walks.
      // Spreading a tiny meal evenly could leave a minute between bites.
      const {travel,chew}=habits[t.kind];
      const gap=(t.eatBy-now)/Math.max(count,1)-travel-chew-130;
      const cap=t.bites<=1?1350:7300;
      t.nextMeal=count && t.choices.length ?
        now+Math.max(390,Math.min(gap,cap)*(.59+.52*this.random())):Infinity;
      this.rest(t,now);
      return;
    }
    if (t.phase==='shock') t.nextMeal=Math.max(t.nextMeal,now+1400);
    const {travel,chew}=habits[t.kind];
    const fast=t.kind==='silk' && (t.eatBy-now)/t.left<2300;
    if (now>=t.nextMeal && t.left>0 && now<t.eatBy-(fast?1220:travel+chew)) {
      const group=nextBite(this.world,t,[...t.viewers].filter(e=>e.ready),writers,now,this.random);
      if (group.length) {
        t.targets=group;t.from=t.to;t.to=point(group[0]);
        t.travel=fast?450:travel;
        t.chew=fast?770:chew;
        this.phase(t,'seek',now,t.travel+t.chew);
        return;
      }
      t.nextMeal=now+4500;
    }
    if (t.nextMeal<=now) t.nextMeal=Infinity;
    if (t.phase==='rest' && this.stroll(t,now)) return;
    this.rest(t,now);
  }
  tick() {
    const now=this.world.now(),eyes=[],writers=[];
    for (const eye of this.eyes.values()) {
      const a=eye.actor;
      if (eye.preview && now>=a.practiceUntil) {
        this.drop(a);
        if (live(a)) this.send(a.socket,{type:'practice-ended'});
        continue;
      }
      if (!live(a) || now>=eye.until || eye.epoch!==this.world.epoch) { this.drop(a);continue; }
      eyes.push(eye);
      if (eye.writing || now-a.lastInkAt<3500) writers.push(a.peer);
    }
    for (const t of this.trips) {
      if (t.epoch!==this.world.epoch || this.world.resizeJob || now>=t.lostUntil) { this.finish(t,now);continue; }
      for (const e of eyes) {
        if (!e.trip && t.phase!=='escape' && t.phase!=='leave') this.watch(e,t,now);
        if (e.trip===t && !onGlass(e,t.to,this.world)) this.unwatch(e,true);
      }
      if (!t.viewers.size) {
        // A pan can overshoot. Stand still, withdraw the mouthful and wait
        // only for a live reader nearby. Closing a tab grants no such grace.
        if (!eyes.some(e=>e.trail===t && this.nearby(e,t))) this.finish(t,now);
        else if (!t.lostUntil) {
          t.lostUntil=Math.min(t.stop,now+10000);
          t.from=t.to;
          this.phase(t,'rest',now,t.lostUntil-now);
        }
      } else {
        if (t.lostUntil) {
          t.lostUntil=undefined;t.due=now+1500;
          t.nextMeal=Math.max(t.nextMeal,t.due);
        }
        this.advance(t,now,writers);
      }
    }
    this.bearings(eyes);
    this.summons.tick(eyes,now,writers);
    if (now>=this.next) {
      this.next=now+1000;
      if (this.passes.size) this.prunePasses(now);
      if (eyes.length && !this.world.resizeJob) this.hunt(eyes,now,writers);
    }
  }
}
