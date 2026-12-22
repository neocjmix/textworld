// Optical handoff between a distant 32x16 sector and its subscribed ink.
// Measure the actual painted path opacity on each frame of a real touch drag.
import {strict as assert} from 'node:assert';
import {mkdir,writeFile} from 'node:fs/promises';
import {context,arrive,trace,app,close,errors} from '../tests/meeting-fixture.mjs';
const out=process.env.SHOTS, frames=[];
const world=app.world;
const put=(author,x,y,text)=>world.applyWrite({author,id:author+':input:'+world.seq,epoch:world.epoch,x,y,text});
put('a',3514,393,'파도');
put('b',3514,394,'도시');
try {
  const phone=await context('봄',9);
  const p=await arrive(phone,3491,425);
  await p.emulateMedia({reducedMotion:'no-preference'});
  await trace(p,{edge:true,paired:true});
  const dev=await phone.newCDPSession(p);
  if(out) {
    await mkdir(out,{recursive:true});
    dev.on('Page.screencastFrame',({data,sessionId,metadata})=>{
      frames.push({data,time:metadata.timestamp});
      dev.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
    });
    await dev.send('Page.startScreencast',{format:'png',maxWidth:780,maxHeight:1688,everyNthFrame:1});
  }
  await p.waitForTimeout(890);
  await p.evaluate(()=>{
    const readings=window.readings=[],start=performance.now();
    const loop=()=>{
      const s=window.textworld.inspect(),edge=document.querySelector('.trace-mark.edge');
      readings.push([Math.round(performance.now()-start),s.cursor.y,
        s.localCells.some(c=>c.x===3514&&c.y===393),edge?Number(getComputedStyle(edge).opacity):0]);
      if(!window.stopReading)requestAnimationFrame(loop);
    };
    loop();
  });
  const pt=f=>({x:223-80*f/10,y:230+312*f/10,id:1});
  await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt(0)]});
  for(let i=1;i<=10;i++){
    await p.waitForTimeout(14);
    await dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pt(i)]});
  }
  await p.waitForTimeout(116);
  await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await p.waitForTimeout(1500);
  const rows=await p.evaluate(()=>{window.stopReading=true;return window.readings;});
  if(out){
    await dev.send('Page.stopScreencast');
    await writeFile(out+'/motion.json',JSON.stringify({rows,times:frames.map(f=>f.time)}));
    await Promise.all(frames.map((f,i)=>writeFile(out+'/'+String(i).padStart(3,'0')+'.png',Buffer.from(f.data,'base64'))));
  }
  const change=rows.filter((r,i)=>!i || r[2]!==rows[i-1][2] || (r[3]>.4)!==(rows[i-1][3]>.4));
  let last=0,blank=0;
  for(const [t,,,opacity] of rows){
    if(opacity>=.4)last=t;
    else blank=Math.max(blank,t-last);
  }
  console.log({frames:frames.length,change,blankMs:blank,end:rows.at(-1)});
  assert.deepEqual(errors,[]);
  assert.ok(!rows[0][2] && rows.at(-1)[2]);
  assert.ok(rows.at(-1)[1]>=411 && rows.at(-1)[3]>.4);
  if(process.env.CONTINUOUS)assert.ok(blank<80,'a disappearing trail');
} finally {await close();}
