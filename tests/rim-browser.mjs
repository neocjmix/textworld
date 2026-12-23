import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { context, arrive, errors, close } from './meeting-fixture.mjs';

// A WebKit compositing clip left the right-facing arrow invisible even
// though its computed position and border were correct. Check actual pixels.
try {
  const reader = await arrive(await context('종이',6),3492);
  await Promise.all([['파랑',7,3560,399],['초록',5,3566,400],['자주',10,3492,367]].map(
    async ([name,palette,x,y]) => arrive(await context(name,palette),x,y)));
  await reader.waitForFunction(() => document.querySelector('.place.rim .rim-tag') &&
    [...document.querySelectorAll('.bearing:not([hidden]) small')].map(n=>n.textContent).sort().join('-')==='-2',
    null,{timeout:6500});
  const pixels = await reader.screenshot({scale:'device'});
  if (process.env.SHOTS) {
    await mkdir(process.env.SHOTS,{recursive:true});
    await writeFile(process.env.SHOTS+'/rim.png',pixels);
  }
  const arrows = await reader.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,'+data;
    await image.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    const ratio = image.width/innerWidth;
    return [...document.querySelectorAll('.rim-sign:not([hidden]) i')].map(tip => {
      const {x,y} = tip.getBoundingClientRect();
      const side = Math.round(7*ratio);
      ctx.drawImage(image, Math.round(x*ratio-side/2), Math.round(y*ratio-side/2), side,side,0,0,side,side);
      const {data} = ctx.getImageData(0,0,side,side);
      let dark = 0;
      for (let i=0;i<data.length;i+=4) if (Math.min(data[i],data[i+1],data[i+2])<175) dark++;
      return {label:tip.parentElement.textContent || 'solo',dark};
    });
  },pixels.toString('base64'));
  assert.ok(arrows.length>=3 && arrows.some(a=>a.label==='2'));
  for (const {label,dark} of arrows) assert.ok(dark>=6,label+' arrow not visible, pixels '+dark);
  assert.deepEqual(errors,[]);
  console.log('PASS painted rim arrows',arrows);
} finally { await close(); }
