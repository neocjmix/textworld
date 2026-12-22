import {test} from 'node:test';
import assert from 'node:assert/strict';
import { inkRange } from '../server/ink-range.js';
import { chunkOf, REGION } from '../shared/regions.js';
import { wrap } from '../shared/world.js';
import { World } from '../server/world.js';
import { TraceIndex } from '../server/traces.js';

test('nearby chunks cover exactly the reachable ellipse, including tiny charts and partial last bins',()=>{
  for (const [width,height] of [[32,16],[35,20],[238,105],[4096,2048],[4097,2049],[4143,2095]]) {
    for(const [x,y] of [[0,0],[width-1,height-1],[9,height-5],[width-23,14]]) for(const alone of [false,true]) {
      const bins=inkRange({width,height},x,y,alone);
      const budget=alone?3.75:3;
      const expected=new Map();
      for(let dx=-budget*REGION.cols;dx<=budget*REGION.cols;dx++)for(let dy=-budget*REGION.rows;dy<=budget*REGION.rows;dy++){
        const d=(dx/REGION.cols)**2+(dy/REGION.rows)**2;
        if(d>budget*budget)continue;
        const k=chunkOf(wrap(x+dx,width),wrap(y+dy,height),width);
        expected.set(k,Math.min(expected.get(k)??Infinity,d));
      }
      assert.equal(bins.length,expected.size);
      let prev=-1;
      for (const {index,distance} of bins) {
        assert.ok(distance>=prev);
        assert.equal(expected.get(index),distance);
        expected.delete(index);
        prev=distance;
      }
      assert.equal(expected.size,0);
    }
  }
});

test('distant ink crosses a one-column seam without revealing the glyphs and stays local',t=>{
  const w=new World({width:4097,height:2049});
  t.after(()=>w.close());
  const put=(x,y)=>w.applyWrite({author:'elsewhere',id:'elsewhere:input:'+w.seq,text:'바람',epoch:w.epoch,x,y});
  const viewer={peer:{id:'v',x:4,y:3},horizon:true};
  const read=()=>new TraceIndex(w).sample(new Set())?.(viewer,new Set(),true);
  put(w.width-154,w.height-67);
  assert.equal(read(),null);
  put(w.width-92,w.height-5);
  assert.deepEqual(read(),[[],[[chunkOf(w.width-92,w.height-5,w.width),0]]]);
  put(34,16);
  assert.deepEqual(read(),[[],[[chunkOf(34,16,w.width),0]]]);
});
