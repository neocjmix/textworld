import { strict as assert } from 'node:assert';
import { context, arrive, go, write, trace, snap, errors, close } from './meeting-fixture.mjs';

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
  assert.deepEqual(errors,[]);
  console.log('PASS two hands and three alternating lines, third hand, fourth reader, overwrite, unpunctuated lines.');
} finally { await close(); }
