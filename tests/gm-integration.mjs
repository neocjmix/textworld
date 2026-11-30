import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
const app=createTextworld({storagePath:':memory:',gmToken:'01234567890123456789012345678901'});
const address=await app.listen(0,'127.0.0.1'); const url=`http://127.0.0.1:${address.port}`;
const headers={Authorization:'Bearer 01234567890123456789012345678901','Content-Type':'application/json'};
const call=(method,body,auth=headers)=>fetch(url+'/api/gm',{method,headers:auth,...(body?{body:JSON.stringify(body)}:{})});
try {
 let r=await call('GET',null,{});assert.equal(r.status,404);
 await new Promise(r=>setTimeout(r,1900));r=await call('GET');let s=await r.json();assert.equal(s.name,'잔광');assert.equal(s.online,true);assert.equal(s.mode,'auto');
 r=await call('POST',{command:'manual'});assert.equal(r.status,200);
 while ((await (await call('GET')).json()).busy) await new Promise(r=>setTimeout(r,100));
 assert.equal(app.world.cells.size,0,'arrival only moves');
 r=await call('POST',{command:'wander'});assert.equal(r.status,200);assert.equal(app.world.cells.size,0,'manual walks only move');
 r=await call('POST',{command:'echo'});assert.equal(r.status,200);
 const signals=[...app.world.cells.values()].filter(c=>c.text);
 assert.equal(signals.length,2);assert.equal(signals[0].text,signals[1].text);assert.notEqual(signals[0].y,signals[1].y);
 r=await call('POST',{command:'type',text:'안녕'});assert.equal(r.status,200);assert.ok([...app.world.cells.values()].some(c=>c.text==='안'));
 r=await call('POST',{command:'art'});assert.equal(r.status,200);assert.ok([...app.world.cells.values()].some(c=>c.text==='+'));
 r=await call('POST',{command:'art'});assert.equal(r.status,429);
 r=await call('POST',{command:'type',text:'oops'},{...headers,Origin:'https://evil.example'});assert.equal(r.status,403);
 r=await fetch(url+'/api/agents/v1/sessions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'imposter'})});let j=await r.json();
 r=await fetch(url+'/api/agents/v1/sessions/'+j.session.id+'/turn',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+j.session.token},body:JSON.stringify({id:'bad',actions:[{type:'art'}]})});assert.equal(r.status,400);
 console.log('GM startup, autonomous identity, auth, manual Korean typing, fixed art, cooldown, origin and public privilege isolation passed');
}finally{await app.close();}
