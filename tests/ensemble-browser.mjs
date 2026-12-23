import { strict as assert } from 'node:assert';
import { app, context, arrive, go, write, trace, snap, errors, close } from './meeting-fixture.mjs';

try {
  const [one,two,three]=await Promise.all([context('바람',7),context('물결',5),context('모래',2)]);
  const a=await arrive(one,3505), b=await arrive(two,3505,400);
  await write(a,'다음 역은...');
  await write(b,'달맞이역');
  await trace(a,{paired:true,edge:false});
  await go(a,3505,401);
  await write(a,'문이 열리면');
  await trace(b,{lines:3,flower:false});
  await snap(b,'13-bud');
  const c=await arrive(three,3505,402);
  await write(c,'내가 마중 나갈게');
  await Promise.all([a,b,c].map(p=>trace(p,{lines:4,flower:true})));
  await snap(a,'14-meeting');
  await a.close();await b.close();await c.close();
  const d=await arrive(await context('초행',10),3512,404);
  await trace(d,{lines:4,flower:true});
  await snap(d,'15-flower');
  assert.equal(await d.locator('.sprig').count(),1);
  const original=await d.locator('.sprig').elementHandle();
  const same=async()=>assert.ok(await original.evaluate(el=>el.isConnected && [...el.querySelectorAll('path')].every(path=>{
    const s=getComputedStyle(path);
    return s.strokeWidth==='1.2px' && s.vectorEffect==='non-scaling-stroke' && s.animationName==='none';
  })));
  // The same stem must survive a moving cursor and the viewport edge.
  for (const dx of [-1,-2,-3,-4,-5,-3,1,23,20,1]) {
    await go(d,3505+dx,400);
    await d.waitForFunction(()=>!window.textworld.inspect().cameraActive);
    await same();
    if (dx===-2) await snap(d,'15-overlap','.sprig');
    if (dx===23) assert.ok(!(await d.evaluate(()=>textworld.inspect().discovery.traces.some(m=>m.flower))));
  }
  await go(d,3505,400);
  await write(d,' '.repeat(8));
  await d.waitForFunction(()=>!document.querySelector('.sprig'),null,{timeout:3500});
  await d.close();
  // No magic words, punctuation, matching colours or names.
  const x=await arrive(one,3456), y=await arrive(two,3456,400), z=await arrive(three,3455,401);
  await write(x,'발끝에');
  await write(y,'참 작은');
  await trace(x,{lines:2,flower:false});
  await snap(x,'23-leaves');
  await write(z,'여름이 닿았다');
  await trace(z,{lines:3,flower:true});
  await snap(z,'16-no-question');
  // Move from the last leaf onto the petals. A different exchange becomes
  // nearer, so wait through a full server sample while holding the paper.
  for (const [col,row,count] of [[3709,398,5],[3704,395,3],[3719,406,2],[3702,409,2]]) {
    for (let i=0;i<count;i++) {
      const author='hand'+col+'-'+i;
      app.world.registerAuthor(author,[7,5,2,4,8][i]);
      app.world.applyWrite({author,id:author+':input:1',epoch:app.world.epoch,x:col,y:row+i,
        text:['아무것도 없다','그래서 뭐','그냥 뭐 그런거지','뭐 많은데?','그래 아무것도 없긴..'][i]});
    }
  }
  const reader=await arrive(await context('산책',3),3707,402);
  await trace(reader,{lines:5,flower:true});
  const five=await reader.evaluateHandle(()=>[...document.querySelectorAll('.sprig')].find(el=>el.querySelectorAll('path').length===21));
  await five.evaluate(el=>el.classList.add('five-lines'));
  await reader.mouse.move(190,440);
  await reader.mouse.down();
  await reader.mouse.move(190,544,{steps:12});
  await reader.waitForFunction(()=>textworld.inspect().cursor.y===398);
  for (const phase of ['held','released']) {
    if (phase==='released') await reader.mouse.up();
    await reader.waitForTimeout(1150);
    assert.ok(await five.evaluate(el=>{
      if (!el.isConnected) return false;
      const box=el.getBoundingClientRect(),ink=el.querySelector('g').getBoundingClientRect();
      const hand=document.querySelector('#cursor').getBoundingClientRect();
      return box.top<=ink.top && box.bottom>=ink.bottom && box.left<=ink.left && box.right>=ink.right &&
        hand.left<ink.right && hand.right>ink.left && hand.top<ink.top+20 && hand.bottom>ink.top;
    }),phase);
    await snap(reader,'flower-'+phase,'.five-lines');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS two hands and three alternating lines, third hand, fourth reader, overwrite, unpunctuated lines.');
} finally { await close(); }
