import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createTextworld } from '../server/index.js';
import { decodeWire } from '../shared/wire.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
test('old and palette-capable sockets receive equivalent colors in their own wire formats', async () => {
 const app=createTextworld({storagePath:':memory:'});
 const {port}=await app.listen(0,'127.0.0.1');
 const sockets=[];
 async function join(paletteColors) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), raw=[];
  ws.on('message', data => raw.push(data.toString()));
  await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});
  sockets.push(ws);
  while(!raw.length) await sleep(5);
  ws.send(JSON.stringify({type:'hello',batchVersion:1,wireVersion:1,paletteColors}));
  await sleep(100);
  return {ws,raw};
 }
 try {
  const writer=await join(1), legacy=await join(0), modern=await join(1);
  writer.ws.send(JSON.stringify({type:'profile',id:'profile',name:'색 시험',palette:7}));
  await sleep(250);
  const oldFrame = legacy.raw.find(value=>value.includes('색 시험'));
  const newFrame = modern.raw.find(value=>value.includes('색 시험'));
  assert.ok(oldFrame && newFrame);
  assert.ok(oldFrame.includes(PROFILE_COLORS[7].ink), 'legacy client receives color string');
  assert.ok(newFrame.includes(',7,'), 'new client receives palette number');
  for (const frame of [oldFrame,newFrame]) {
   const decoded=decodeWire(JSON.parse(frame));
   assert.ok(decoded.messages.some(message=>message.observation.peers.some(peer=>peer.name==='색 시험' && peer.color===PROFILE_COLORS[7].ink)));
  }
 } finally { for(const ws of sockets)ws.terminate(); await app.close(); }
});
