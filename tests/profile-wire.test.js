import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCompactView, encodeCompactSnapshot } from '../server/encode-view.js';
import { decodeWire } from '../shared/wire.js';
import { PROFILE_COLORS } from '../shared/profile-colors.js';

test('palette-capable compact views save bytes while old and mixed colors round trip', () => {
 const colors = Object.fromEntries(Array.from({length:128}, (_, index) => [100000 + index, PROFILE_COLORS[index % 12].ink]));
 colors[200000] = '#123456';
 const peers = [Object.freeze({id:'a',name:'A',color:PROFILE_COLORS[0].ink,x:4,y:5}), Object.freeze({id:'b',name:'B',color:'#123456',x:6,y:5})];
 const observation = {revision:1,reset:false,view:{x:0,y:0,cols:10,rows:8},cells:[],forget:[],marks:[],freshness:{},colors,peers};
 const message = {type:'view',world:{width:128,height:64,epoch:1,textLayout:2},observation};
 const old = encodeCompactView(message), compact = encodeCompactView(message,true);
 assert.ok(Buffer.byteLength(compact) < Buffer.byteLength(old) - 900);
 assert.deepEqual(decodeWire(JSON.parse('["tw1","v",' + old + ']')),message);
 assert.deepEqual(decodeWire(JSON.parse('["tw1","v",' + compact + ']')),message);
 const snapshot = {type:'snapshot',world:message.world,selfId:'a',view:observation.view,cells:[],peers,marks:[],colors};
 assert.deepEqual(decodeWire(JSON.parse(encodeCompactSnapshot(snapshot,true))),snapshot);
 const patch = {type:'snapshot',world:message.world,basis:{epoch:1,revision:0},patch:observation};
 assert.deepEqual(decodeWire(JSON.parse(encodeCompactSnapshot(patch,true))),patch);
});
