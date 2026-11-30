import test from 'node:test';
import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
import { connect } from './ws-client.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';

test('profile validation is atomic, rate limited, and propagated to nearby peers', async t => {
 const app=createTextworld({storagePath:':memory:'}); t.after(()=>app.close());
 const {port}=await app.listen(0,'127.0.0.1');
 const a=connect(`ws://127.0.0.1:${port}/ws`), b=connect(`ws://127.0.0.1:${port}/ws`);
 const snapshot=await a.next(m=>m.type==='snapshot'); await b.next(m=>m.type==='snapshot');
 const send = message => a.socket.send(JSON.stringify(message));
 const old=snapshot.peers.find(p=>p.id===snapshot.selfId);
 send({type:'profile',id:'bad',name:'changed',palette:999});
 await a.next(m=>m.type==='error'&&m.id==='bad'&&m.code==='BAD_COLOR');
 assert.equal(app.world.colorChanges.has(snapshot.selfId),false);
 const unchanged=await a.sync();
 assert.equal(unchanged.peers.find(p=>p.id===snapshot.selfId).name,old.name);
 send({type:'profile',id:'good',name:'새 이름',palette:3});
 const ack=await a.next(m=>m.type==='profile-ack'&&m.id==='good');
 assert.equal(ack.name,'새 이름');
 await b.next(m=>m.type==='view'&&m.observation.peers.some(p=>p.id===snapshot.selfId&&p.name==='새 이름'&&p.color===PROFILE_COLORS[3].ink));
 send({type:'profile',id:'fast',name:'other',palette:4});
 await a.next(m=>m.type==='error'&&m.id==='fast'&&m.status===429);
 const still=await a.sync();
 assert.equal(still.peers.find(p=>p.id===snapshot.selfId).name,'새 이름');
 assert.equal(still.peers.find(p=>p.id===snapshot.selfId).color,PROFILE_COLORS[3].ink);
});
