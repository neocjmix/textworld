// One live operator call, kept only in memory. The public protocol carries
// exactly the same visit as a spontaneous encounter, never a summon command.
import { randomUUID } from 'node:crypto';
import * as z from 'zod/v4';
import { gpsToCell } from '../shared/world.js';
import { addressOf, readPlace } from '../shared/geography.js';
import { chooseKind, onGlass } from './scavenger-food.js';

export const summonArgs=z.object({
  kind:z.enum(['random','silk','bloom','lens']).optional().describe('무작위, 먹실, 와작, 아른'),
  place:z.string().min(1).max(2048).optional().describe('audience(접속자 화면), seoul, gm, 지도 공유 주소 또는 x,y'),
  feed:z.boolean().optional().describe('true이면 보호 규칙 안에서 실제 공개 글 삭제를 허용합니다. 기본은 산책입니다.'),
}).strict();
export const dismissArgs=z.object({id:z.string().uuid()}).strict();
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
const locationError=()=>problem('지도 공유 주소 또는 현재 지도 안의 x,y 좌표를 입력하세요.');

function target(place,world,gm) {
  if(place==='audience')return null;
  if(place==='gm'){
    if(!gm)throw problem('GM이 접속한 뒤 다시 시도하세요.',409);
    return {x:gm.x,y:gm.y};
  }
  if(place==='seoul')return gpsToCell(37.5665,126.978,world);
  // Only read coordinates. Never follow a pasted URL or forward its query.
  const pair=/^(\d+)\s*,\s*(\d+)$/.exec(place);
  const params=new URLSearchParams(place.slice(place.indexOf('#')+1));
  if(params.has('at')) {
    const p=readPlace(params,world);
    if(!p || params.getAll('at').length!==1)throw locationError();
    return p;
  }
  const field=k=>params.getAll(k).length===1 && /^\d+$/.test(params.get(k))?Number(params.get(k)):NaN;
  const x=pair?Number(pair[1]):field('x'),y=pair?Number(pair[2]):field('y');
  if(!(x>=0 && x<world.width && y>=0 && y<world.height))throw locationError();
  return {x,y};
}

export class ScavengerSummons {
  constructor(director) { this.director=director; }
  expire(now) {
    const job=this.job;
    if(job?.state==='waiting' && now>=job.until){
      job.state='expired';
      job.ended=job.until;
    }
    if(job?.ended!==undefined && now-job.ended>=300000)this.job=null;
  }
  status() {
    const {world}=this.director,now=world.now();
    this.expire(now);
    const job=this.job;
    if(!job)return {state:'idle'};
    const {id,kind,feed,trip}=job;
    const state=trip ? (['escape','leave'].includes(trip.phase)?'leaving':trip.discovered?'active':'preparing') : job.state;
    const p=trip?.to ?? (job.at && readPlace(new URLSearchParams(job.at),world));
    return {id,kind,feed,state,reason:job.reason,eaten:trip?.row?.eaten??job.eaten,
      ...(state==='waiting'?{seconds:Math.max(0,Math.ceil((job.until-now)/1000))}:{}),
      ...(p?{x:p.x,y:p.y,map:'/#'+addressOf(p,world)}:{}),
      ...(trip?{phase:trip.phase,watching:[...trip.viewers].filter(e=>e.seen).length}:{}),
    };
  }
  command({command,...args},gm) {
    const d=this.director,world=d.world,now=world.now();
    this.expire(now);
    const job=this.job;
    if(command==='dismiss'){
      if(!dismissArgs.safeParse(args).success || !job || args.id!==job.id)
        throw problem('호출이 바뀌었습니다. 현재 상태를 확인하세요.',409);
      const t=job.trip;
      if(!t) {
        if(job.state==='waiting'){job.state='cancelled';job.ended=now;}
      } else if(!['escape','leave'].includes(t.phase)){
        job.cancelled=true;
        if(t.phase==='prepare'||!t.viewers.size)d.finish(t,now);
        else d.phase(t,'leave',now,2100);
      }
      return this.status();
    }
    if(command!=='summon' || !summonArgs.safeParse(args).success)throw problem('스캐빈저 종류, 위치, 식사 설정을 확인하세요.');
    if(job?.trip || job?.state==='waiting')throw problem('이미 진행 중인 호출이 있습니다.',409);
    const p=target(args.place?.trim()??'audience',world,gm);
    this.job={id:randomUUID(),kind:args.kind && args.kind!=='random'?args.kind:chooseKind(d.random()),
      feed:args.feed===true,at:p?addressOf(p,world):null,until:now+90000,
      state:'waiting',eaten:0,reason:'reader'};
    return this.status();
  }
  // Called only by the encounter clock, after expired/hidden sockets have
  // been removed. An empty control panel is never a witness.
  tick(eyes,now,writers) {
    const job=this.job;
    if(!job || job.state!=='waiting')return;
    this.expire(now);
    if(job.state!=='waiting')return;
    const d=this.director,world=d.world;
    if(world.resizeJob || d.trips.size>=32){job.reason='busy';return;}
    const p=job.at && readPlace(new URLSearchParams(job.at),world);
    const nearby=eyes.filter(e=>!e.preview && onGlass(e,p||e.actor.peer,world));
    const available=nearby.filter(e=>!e.trip && !e.trail);
    if(!available.length){job.reason=nearby.length?'busy':'reader';return;}
    const here=p || available[Math.floor(d.random()*available.length)].actor.peer;
    const origin={x:here.x,y:here.y,width:1};
    const group=available.filter(e=>onGlass(e,origin,world));
    const trip=d.attempt(group,now,writers,{origin,kind:job.kind,feed:job.feed});
    if(!trip){job.reason='busy';return;}
    job.at=addressOf(origin,world);
    job.reason=trip.walkReason;
    job.trip=trip;
    job.state='started';
  }
  finish(trip) {
    const job=this.job;
    if(job?.trip!==trip)return;
    job.eaten=trip.row?.eaten??0;
    const {world}=this.director;
    job.ended=world.now();
    if(trip.epoch===world.epoch)job.at=addressOf(trip.to,world);
    job.state=job.cancelled?(trip.discovered?'dismissed':'cancelled'):!trip.discovered?'unseen':trip.phase==='escape'?'fled':'finished';
    job.trip=null;
  }
}
