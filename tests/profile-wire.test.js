import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCompactView, encodeCompactSnapshot } from '../server/encode-view.js';
import { decodeWire } from '../shared/wire.js';

test('new compact views encode palette IDs and preserve colors', () => {
 const colors = Object.fromEntries(Array.from({length:128}, (_, index) => [100000 + index, index % 12]));
 colors[200000] = 4;
 const peers = [Object.freeze({id:'a',name:'A',color:0,x:4,y:5}), Object.freeze({id:'b',name:'B',color:4,x:6,y:5})];
 const observation = {revision:1,reset:false,view:{x:0,y:0,cols:10,rows:8},cells:[],forget:[],marks:[],freshness:{},colors,peers};
 const message = {type:'view',world:{width:128,height:64,epoch:1,textLayout:2},observation};
 const compact = encodeCompactView(message);
 assert.ok(Buffer.byteLength(compact) < 1600);
 assert.deepEqual(decodeWire(JSON.parse('["tw2","v",' + compact + ']')),message);
 const snapshot = {type:'snapshot',world:message.world,selfId:'a',view:observation.view,cells:[],peers,marks:[],colors};
 assert.deepEqual(decodeWire(JSON.parse(encodeCompactSnapshot(snapshot))),snapshot);
 const patch = {type:'snapshot',world:message.world,basis:{epoch:1,revision:0},patch:observation};
 assert.deepEqual(decodeWire(JSON.parse(encodeCompactSnapshot(patch))),patch);
});
