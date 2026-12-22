// Fixture positions are setup only. In a trial the hand sees just the two
// rendered ends of the brace and the visible caret. It makes one deliberate
// drag (including a pause before lifting), then taps the paper and types.
// Touch offsets in CSS pixels are deterministic, not sampled people.
import assert from 'node:assert/strict';
import {readTrace} from '../server/traces.js';
import {app,context,arrive,go,trace,snap,errors,close} from '../tests/meeting-fixture.mjs';
const w=app.world;
const offsets=[
  [5,4,10,-10],[-6,3,-12,8],[-7,-6,15,9],[2,-3,7,-7],
  [0,8,-11,3],[-8,-5,-16,-3],[-3,3,3,-6],[1,-1,17,11],
  [-9,6,-6,9],[3,2,-8,-9],[-11,-4,9,-10],[2,6,9,-1],
];
const samples=offsets.map(([dx,dy,ex,ey],i)=>{
  const x=3460+i*11,y=116+i*72;
  const q=w.applyWrite({author:'speaker',id:'speaker:input:'+i,epoch:w.epoch,x,y,text:'다음 역은 어디야?'});
  return {x,y,dx,dy,ex,ey,q:q.cells};
});
const answers=[];
try {
  const ctx=await context('여름',7);
  const s=samples[0];
  const p=await arrive(ctx,s.x-s.dx,s.y+1-s.dy);
  await p.emulateMedia({reducedMotion:'no-preference'});
  const dev=await ctx.newCDPSession(p);
  for(const [i,{x,y,dx,dy,ex,ey,q}] of samples.entries()) {
    if(i) await go(p,x-dx,y+1-dy);
    await p.waitForFunction(()=>{const s=window.textworld.inspect();return !s.cameraActive && !s.cursorActive;});
    await trace(p,{edge:false,paired:false});
    const grip=await p.evaluate(()=>{
      const bar=document.querySelector('#cursor').getBoundingClientRect();
      const path=document.querySelector('.trace-mark:not(.edge) path:last-child');
      const end=path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM());
      return {dx:end.x+bar.width-bar.x-bar.width/2,dy:end.y-bar.y-bar.height/2};
    });
    const point=u=>({x:187-(grip.dx+ex)*(u-.5),y:388-(grip.dy+ey)*(u-.5),id:1});
    const touch=(type,t)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:t==null?[]:[point(t)]});
    await touch('touchStart',0);
    for(let f=1;f<=8;f++)await touch('touchMove',f/8);
    await p.waitForTimeout(106);
    await touch('touchEnd');
    await p.waitForFunction(()=>{const s=window.textworld.inspect();return !s.motionActive && !s.cameraActive && !s.cursorActive;});
    const at=await p.evaluate(()=>window.textworld.inspect().cursor);
    await p.touchscreen.tap(210,410);
    await p.locator('#input:focus').waitFor({timeout:2200});
    await p.keyboard.insertText('달맞이역');
    await p.waitForFunction(()=>!window.textworld.inspect().pending);
    const overwritten=q.some(c=>w.getCell(c.x,c.y)?.version!==c.version);
    const aligned=at.y===y+1 && Math.abs(at.x-x)<=3;
    const paired=!!readTrace(w,q.at(-1))?.reply;
    const row={i,offset:[at.x-x,at.y-y-1],aligned,overwritten,paired};
    answers.push(row);
    console.log(JSON.stringify(row));
    if (aligned && i===0 && process.env.SHOTS) {
      await trace(p,{edge:false,paired:true});
      await p.waitForTimeout(1200);
      await snap(p,'22-free-hand');
    }
  }
  assert.deepEqual(errors,[]);
  console.log({trials:answers.length,aligned:answers.filter(a=>a.aligned).length,overwrites:answers.filter(a=>a.overwritten).length});
  if(process.env.REQUIRE_CLEAN) assert.ok(answers.every(a=>a.aligned&&!a.overwritten&&a.paired));
} finally { await close(); }
