import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
const token='01234567890123456789012345678901';
const app=createTextworld({storagePath:':memory:',gmToken:token});
const {port}=await app.listen(0,'127.0.0.1');
const url=`http://127.0.0.1:${port}/api/gm`,headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
const call=(method,body)=>fetch(url,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
try {
 await new Promise(r=>setTimeout(r,1600));
 await call('POST',{command:'manual'});
 let s;
 do { await new Promise(r=>setTimeout(r,300)); s=await (await call('GET')).json(); } while(s.busy);
 const execution=call('POST',{command:'creature'});
 let body;
 for(let i=0;i<20&&!body;i++) { await new Promise(r=>setTimeout(r,20)); body=[...app.world.cells.values()].find(c=>c.text==='<'); }
 assert.ok(body,'visible creature frame');
 app.world.applyWrite({author:'other',id:'overwrite',epoch:app.world.epoch,x:body.x,y:body.y,text:'X'});
 assert.equal(app.world.getCell(body.x,body.y).text,'X');
 for(let i=0;i<100 && app.world.getCell(body.x,body.y)?.text==='X';i++)
   await new Promise(r=>setTimeout(r,40));
 assert.notEqual(app.world.getCell(body.x,body.y)?.text,'X','the next pose overwrites or clears the newer user edit');
 const response=await execution; assert.equal(response.status,200);
 assert.ok([...app.world.cells.values()].some(c=>c.text==='·'),'creature leaves a trail');
 console.log('creature animation, trail and concurrent body overwrites passed');
} finally { await app.close(); }
