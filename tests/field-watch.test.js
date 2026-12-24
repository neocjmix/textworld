import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes,createHash } from 'node:crypto';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { fieldWatch } from './fixtures/field-watch.js';

const key=()=>randomBytes(32).toString('hex');
const digest=value=>createHash('sha256').update(value).digest('hex');
test('field connection is off by default, and closed to expired or ambiguous roles',()=>{
  const h=digest(key());
  for(const cfg of [null,'0.'+h+'.'+digest(key()),'garbage',Date.now()+10000+'.'+h+'.'+h])
    assert.equal(fieldWatch(cfg),null);
});
test('observation has no map presence, accepts one publisher and expires frames on close',async t=>{
  const writer=key(),reader=key();
  const app=createTextworld({storagePath:':memory:',gmToken:'',metricsEnabled:false,
    observationFixture:fieldWatch([Date.now()+60000,digest(writer),digest(reader)].join('.'))});
  t.after(()=>app.close());
  const {port}=await app.listen(0,'127.0.0.1');
  const address='ws://127.0.0.1:'+port+'/field-watch';
  const stats=()=>fetch('http://127.0.0.1:'+port+'/health').then(r=>r.json());
  const message=async ws=>(await once(ws,'message'))[0].toString();
  async function connect(value,accept=true){
    const ws=new WebSocket(address);
    await once(ws,'open');
    ws.send(value);
    if(!accept){assert.equal((await once(ws,'close'))[0],4003);return;}
    const first=await message(ws);
    return {ws,first};
  }
  await connect(key(),false);
  const {ws:host,first}=await connect(writer);
  assert.equal(first,'ready');
  await connect(writer,false);
  const snapshot=JSON.stringify({state:'live',index:1,total:2});
  host.send(snapshot);
  const {ws:client,first:initial}=await connect(reader);
  assert.equal(initial,snapshot);
  const image=Buffer.from('ffd801020304ffd9','hex');
  host.send(image);
  const [frame,binary]=await once(client,'message');
  assert.ok(binary);assert.deepEqual(frame,image);
  assert.equal((await stats()).peers,0);
  const {ws:second}=await connect(reader);
  second.send('publish');
  assert.equal((await once(second,'close'))[0],4003);
  host.close();
  assert.equal(JSON.parse(await message(client)).state,'idle');
  const reopened=await connect(writer);
  reopened.ws.send(JSON.stringify({state:'end'}));
  assert.equal(JSON.parse(await message(client)).state,'end');
  await connect(writer,false);
  assert.equal(JSON.parse((await connect(reader)).first).state,'end');
  assert.equal((await stats()).peers,0);
});
