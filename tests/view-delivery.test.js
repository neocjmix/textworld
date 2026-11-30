import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewDelivery } from '../server/view-delivery.js';
import { decodeWire } from '../shared/wire.js';
const view = (revision, text) => ({ type:'view', world:{width:128,height:64,epoch:1,textLayout:2},
  observation:{revision,partial:true,view:{x:0,y:0,cols:8,rows:4},cells:[{x:1,y:1,text,width:1,leadX:null,version:revision}],
    forget:[],marks:[],unmark:[],freshness:{},colors:{},forgetVersions:[],peers:[],departed:[]} });
function fixture(frameBytes) {
 const sent=[],metrics=[];
 const delivery=createViewDelivery({intervalMs:50,frameBytes,
  write(socket,data,fragmentBytes){sent.push({socket,message:decodeWire(JSON.parse(data)),bytes:Buffer.byteLength(data),fragmentBytes});return true;},
  record:(name,value)=>metrics.push({name,value})});
 return {delivery,sent,metrics};
}
test('batch byte cap accounts for Korean UTF-8 and preserves every event across frames',()=>{
 const {delivery,sent,metrics}=fixture(400);
 const views=Array.from({length:17},(_,i)=>view(i+1,'한글'));
 for(const item of views)delivery.enqueue(1,item,performance.now());delivery.flush(1);
 assert.deepEqual(sent.flatMap(({message})=>message.messages),views);
 assert(sent.length>1);assert(sent.every(({bytes})=>bytes<=400));
 assert.equal(metrics.filter(({name})=>name==='delivery.ready_ms').length,views.length);
});
test('large view flushes preceding batch and requests fragmentation',()=>{
 const {delivery,sent}=fixture(200);
 const one=view(1,'가'),large=view(2,'한'.repeat(100));
 for(const item of [one,large,one])delivery.enqueue(1,item,performance.now());delivery.flush(1);
 assert.deepEqual(sent.map(({message})=>message.messages??message),[[one],large,[one]]);
 assert.equal(sent[1].fragmentBytes,200);
});
test('idle subscriber receives queued views and dropped subscriber releases work',async()=>{
 const {delivery,sent,metrics}=fixture(1024);
 delivery.enqueue(1,view(1,'A'),performance.now());delivery.enqueue(2,view(1,'A'),performance.now());delivery.drop(1);
 await new Promise(resolve=>setTimeout(resolve,80));
 assert.deepEqual(sent.map(({socket})=>socket),[2]);
 assert.deepEqual(metrics.filter(m=>m.name==='delivery.undelivered_events').map(m=>m.value),[1]);
});
