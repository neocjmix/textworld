// Two hands in real browser contexts. Other exchanges are fixture ink.
import assert from 'node:assert/strict';
import {context,arrive,write,go,app,close,errors} from './meeting-fixture.mjs';
import {mkdir} from 'node:fs/promises';
const {SHOTS}=process.env;
const W=app.world;
const measure=async(p,x,y,tag)=>{
  await p.waitForTimeout(1480);
  const dot=p.locator('.reply-dot:not([hidden])');
  const r=await dot.boundingBox({timeout:120}).catch(()=>null);
  const res=await p.evaluate(([r,x,y])=>{
    const t=window.textworld.inspect(),v=t.viewport;
    const d=r&&[Math.floor(t.camera.x+(r.x+r.width/2)*v.cols/innerWidth)-x,
     Math.floor(t.camera.y+(r.y+r.height/2)*v.rows/innerHeight)-y];
    return [d,t.discovery.traces.filter(a=>a.lines).map(a=>a.lines)];
  },[r,x,y]);
  if(SHOTS){await mkdir(SHOTS,{recursive:true});await p.screenshot({path:SHOTS+'/'+tag+'.png',scale:'css'});}
  console.log(tag,JSON.stringify(res));
  const expected=tag==='walk'?[8,13]:[0,2];
  assert.ok(res[0] && Math.abs(res[0][0]-expected[0])<=1 && res[0][1]===expected[1],tag);
  assert.ok(res[1].length<=3);
};
const pair=(x,y,i)=>{
 for(const [j,text] of [['a','오늘도'],['b','그대로']])W.applyWrite({x,y:y+(j==='a'?0:1),author:i+j,id:i+j+':input:'+(W.seq+1),epoch:W.epoch,text});
};
try{
 const x=3505,y=402;
 const a=await arrive(await context('주영',7),x,y);
 const b=await arrive(await context('현우',3),x,y+1);
 await write(a,'같이 갈래');
 await write(b,'조금만 더');
 await measure(a,x,y,'start');
 for(const [i,[u,v]] of [[-14,-7],[15,-9],[-8,7],[8,11],[-10,-3],[11,-3],[-11,0],[13,0]].entries()){
   pair(x+u,y+v,i);
   if(i===2 || i===4 || i===7)await measure(a,x,y,'pairs'+(i+1));
 }
 await go(a,x+14,y+10);
 await measure(a,x,y,'walk');
 assert.deepEqual(errors,[]);
 console.log('PASS eight neighbouring exchanges, local answer, next stop');
}finally{await close();}
