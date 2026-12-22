import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../server/world.js';
import {TraceIndex} from '../server/traces.js';
import {chunkOf} from '../shared/regions.js';

function fixture(t) {
  const w=new World({width:1024,height:512});
  t.after(()=>w.close());
  const index=new TraceIndex(w), chunks=new Set();
  function write(author,x,y,text,kind='input') {
    const {cells}=w.applyWrite({author,id:author+':'+kind+':'+(w.seq+1),epoch:w.epoch,x,y,text});
    index.changed(cells);
    for (const c of cells) chunks.add(chunkOf(c.x,c.y,w.width));
  }
  const sample=(visible=chunks)=>index.sample()?.({peer:{x:3,y:2,id:'reader'},horizon:true},visible)?.[3]||[];
  return {w,index,write,sample};
}
test('only exact intact matching syllables alternate across a double seam, without sending names',t=>{
  const {write,index,sample}=fixture(t);
  write('west',1021,511,'파도');
  write('east',1022,0,'도시');
  write('third',1023,1,'시계');
  const links=sample();
  assert.equal(links.length,2);
  assert.deepEqual(links[0],[[1023,511,1],[1022,0,2],[0,0,2]]);
  assert.deepEqual(links[1],[[0,0,2],[1023,1,3],[1,1,3]]);
  index.reset();assert.deepEqual(sample(),links);
  assert.deepEqual(sample(new Set([0])),[]);
  write('fourth',1023,0,'그');
  assert.equal(sample().length,0);
});
test('same hand, repeated words, drawings, messages, a belated edit and reversed versions are not joins',t=>{
  const {write,sample}=fixture(t);
  for(const [i,[a,b,author]] of [['파도','도시','a'],['기러기','기러기'],['사과','과!'],['바다','다음 역'],
      ['파도','도시🙂'],['있는 파도','도시'],['파도','도시','agent']].entries()){
    write('a',30,i*4,a);
    write(author||'b',30,i*4+1,b,author==='agent'?'agent':'input');
    assert.deepEqual(sample(),[]);
  }
  write('b',30,41,'도시');
  write('a',30,40,'파도');
  assert.deepEqual(sample(),[]);
});
test('an invitation can start one link but never counts as another human voice',t=>{
  const {write,sample}=fixture(t);
  write('gm',100,80,'봇·서울→울산→산…','invitation');
  write('a',103,81,'산책');
  assert.equal(sample().length,1);
  write('b',103,82,'책방');
  assert.equal(sample().length,2);
  write('c',100,80,' '.repeat(18));
  assert.equal(sample().length,1);
});
