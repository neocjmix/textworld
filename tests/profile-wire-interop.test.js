import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { decodeWire } from '../shared/wire.js';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('all sockets use the new palette protocol and old version hello is rejected',async()=>{
 const app=createTextworld({storagePath:':memory:'}); const {port}=await app.listen(0,'127.0.0.1');const sockets=[];
 async function join(version){
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws`),raw=[];
  ws.on('message',data=>raw.push(data.toString()));
  await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});sockets.push(ws);
  while(!raw.length)await sleep(5);
  assert.equal(JSON.parse(raw[0])[0],'tw2');
  ws.send(JSON.stringify({type:'hello',batchVersion:1,wireVersion:version}));await sleep(100);
  return {ws,raw};
 }
 try {
  const writer=await join(2),reader=await join(2),old=await join(1);
  assert.ok(old.raw.some(frame=>JSON.parse(frame).code==='CLIENT_UPDATE_REQUIRED'));
  writer.ws.send(JSON.stringify({type:'profile',id:'profile',name:'색 시험',palette:7}));
  await sleep(250);
  const frame=reader.raw.find(value=>value.includes('색 시험'));
  assert.ok(frame && frame.includes(',7,'));
  const decoded=decodeWire(JSON.parse(frame));
  assert.ok(decoded.messages.some(message=>message.observation.peers.some(peer=>peer.name==='색 시험'&&peer.color===7)));
 } finally {for(const ws of sockets)ws.terminate();await app.close();}
});
