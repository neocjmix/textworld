import {Ecology,V2,line,head} from './ecology.mjs';
import {random,round,pct,sumStats} from './traffic.mjs';
import {pathToFileURL} from 'node:url';

// Random two-column to six-column fragments. Direct overwriting is allowed.
// A separate test fills aligned lines to avoid mistaking one layout for the world.
export function fragment(cfg,{seed=12005,style='scatter',care=.15,steps=640}={}) {
  const game=new Ecology(cfg),dice=random(seed);
  let room=0,short=0,tiny=0,ink=0,samples=0,slots=0,actors=0;
  for(let i=0;i<steps;i++){
    const x=dice(),y=Math.floor(16*dice()), n=1+Math.floor(3*dice());
    const cells=style==='aligned'?line(16*Math.floor(2*x),y):
      style==='dust'?[head(Math.floor(x*32),y,'!',1)]:
      line(Math.floor((33-n*2)*x),y,n);
    const actor=Math.floor(dice()*6);
    const {born}=game.commit(actor,cells);
    const coin=dice();
    if(coin<care && style!=='aligned') {
      const a=born[0];game.careRun(a.x,a.y,47,born.map(b=>b.version),game.epoch);
    }
    if(i>=Math.floor(steps/3) && i%4===0){
      const v=game.view(0,0);
      room+=+(v.V>=2); const rect={x:0,y:0,width:32,height:16}; short+=+(game.slots(rect,null,8)>=2); tiny+=+(game.slots(rect,null,4)>=2); slots+=v.V; ink+=game.ink; actors+=v.A; samples++;
    }
  }
  const f=game.forager;
  return {samples,room,short,tiny,slots,ink,actors,steps,...game.stats,
    warnings:f.warned,bites:f.bites,biteCols:f.bitWidth,charged:f.charged,opened:f.opened,saved:f.saved};
}
export function fragmentRow(cfg,opts,seeds) {
  const r=sumStats(seeds.map(seed=>fragment(cfg,{...opts,seed})));
  return {M:cfg.memoryLines,H:cfg.careSteps,F:cfg.forageEvery,G:cfg.freePhrases,
    style:opts.style,care:opts.care,steps:r.steps,roomPct:pct(r.room,r.samples),
    room8Pct:pct(r.short,r.samples),room4Pct:pct(r.tiny,r.samples),meanSlots:round(r.slots/r.samples),fillPct:pct(r.ink,512*r.samples),
    written:r.written,overwritten:r.overwrite,weather:r.weather,charged:r.charged,
    warnings:r.warnings,bites:r.bites,bitten:r.biteCols,opened:r.opened,saved:r.saved,
    biteLossPct:pct(r.bite,r.written),extraEarly:r.bite,exposurePct:pct(r.biteCols,r.charged)};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href) {
  const rows=[];
  for(const memoryLines of [8,10,12,14,16])for(const style of ['aligned','scatter','dust']){
    const opts={style,care:style==='aligned'?0:.15};
    for(const forageEvery of [0,64]) rows.push(fragmentRow({...V2,memoryLines,forageEvery},opts,[13037,31373,66129]));
  }
  console.log(JSON.stringify(rows,null,2));
}
