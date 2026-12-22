// Four people on the same paper. A newer hand can be farther away or clipped.
// No cursor placement for the answer. Tap the single visible opening.
import assert from 'node:assert/strict';
import {context,arrive,write,go,errors,close} from './meeting-fixture.mjs';
import {mkdir} from 'node:fs/promises';
const x=3505,y=399;
const {SHOTS}=process.env;
const watch=async(p,id,at)=>{
  await p.waitForTimeout(2020);
  const dot=p.locator('.reply-dot:not([hidden])');
  if(SHOTS){await mkdir(SHOTS,{recursive:true});await p.screenshot({path:SHOTS+'/'+id+'.png',scale:'css'});}
  assert.equal(await dot.count(),1,'one visible opening in scene '+id);
  const r=await dot.boundingBox();
  const observed=await p.evaluate(([r,x,y])=>{
    const t=window.textworld.inspect();
    const v=t.viewport;
    const rel=q=>[q.x-x,q.y-y];
    const d=r&&[Math.floor(t.camera.x+(r.x+r.width/2)*v.cols/innerWidth)-x,
      Math.floor(t.camera.y+(r.y+r.height/2)*v.rows/innerHeight)-y];
    return [d,rel(t.cursor),t.peers.map(rel)];
  },[r,x,y]);
  console.log(id,'dot, hand, others',JSON.stringify(observed));
  assert.ok(Math.abs(observed[0][0]-at[0])<=1 && observed[0][1]===at[1],'scene '+id);
  return r;
};
try{
 const ps=await Promise.all([['소금',7,0,0],['유리',5,6,4],['퇴근',3,-6,11],['초롱',2,23,8]].map(async([name,col,dx,dy])=>arrive(await context(name,col),x+dx,y+dy)));
 const [a,b,c,d]=ps;
 await write(a,'벌써 막차래');
 await watch(b,1,[0,1]);
 await write(c,'노을 진다');
 await watch(b,2,[0,1]);
 await write(d,'잠깐만');
 const r=await watch(b,3,[0,1]);
 await b.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
 await b.waitForTimeout(430);
 assert.deepEqual(await b.evaluate(()=>window.textworld.inspect().cursor),{x,y:y+1});
 await write(b,'뛰어갈게');
 await watch(a,4,[0,2]);
 await go(c,x-5,y-4);
 await write(c,'바람 분다');
 await watch(a,5,[0,2]);
 await go(d,x-3,y+3);
 await write(d,'문 닫아');
 await watch(a,6,[0,2]);
 await go(c,x-3,y+5);
 await watch(c,7,[-3,4]);
 assert.deepEqual(errors,[]);
 console.log('PASS nearby words, own exchange and a different opening from another seat');
}finally{await close();}
