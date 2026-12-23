import assert from 'node:assert/strict';
import { context, arrive, close, errors, write } from './meeting-fixture.mjs';
import { readAddress } from '../shared/geography.js';

try {
  const ctx = await context('나들이',7);
  const page = await arrive(ctx,3492,399);
  const button = page.getByRole('button',{ name:'이곳 공유' });
  await page.evaluate(() => {
    history.replaceState(null,'','/?demo=1');
    const trace = window.trace = { sheets:[], copies:[], prompts:[] };
    Object.defineProperties(navigator,{
      share:{configurable:true,value:async data=>{
        trace.sheets.push(data);
        if (window.mode==='cancel') throw new DOMException('Cancelled','AbortError');
        if (window.mode==='blocked') throw new DOMException('Blocked','NotAllowedError');
        if (window.mode==='held') await new Promise(resolve=>window.release=resolve);
      }},
      canShare:{value:()=>window.mode!=='unsupported'},
      clipboard:{value:{writeText:async link=>{
        if (window.mode==='manual') throw new Error('Clipboard unavailable');
        trace.copies.push(link);
      }}},
    });
    window.prompt=(message,link)=>trace.prompts.push(link);
  });
  await write(page,'안녕');
  const state = await page.evaluate(()=>textworld.inspect());
  const read = () => page.evaluate(()=>trace);
  const tap = async mode => {
    await page.evaluate(value=>window.mode=value,mode);
    await button.tap();
  };
  await tap('cancel');
  const first = await read();
  assert.equal(first.sheets.length,1);
  assert.deepEqual(first.copies,[]);
  assert.deepEqual(first.prompts,[]);
  assert.ok(await page.locator('#notice').isHidden());
  const url = new URL(first.sheets[0].url);
  assert.deepEqual(Object.keys(first.sheets[0]),['url']);
  assert.equal(url.search,'');
  const params = new URLSearchParams(url.hash.slice(1));
  assert.deepEqual(readAddress(params,state.world),state.cursor);
  assert.ok(params.has('ink'));
  await tap('held');
  await button.tap();
  assert.equal((await read()).sheets.length,2,'one open sheet at a time');
  await page.evaluate(()=>window.release());
  await tap('sent');
  assert.equal((await read()).sheets.length,3);
  assert.deepEqual((await read()).copies,[]);
  await tap('unsupported');
  await tap('blocked');
  await page.evaluate(()=>Object.defineProperty(navigator,'share',{value:undefined}));
  await tap('absent');
  await tap('manual');
  const result = await read();
  assert.equal(result.sheets.length,4);
  assert.deepEqual(result.copies,[url.href,url.href,url.href]);
  assert.deepEqual(result.prompts,[url.href]);
  assert.equal(new URL(page.url()).search,'?demo=1');
  assert.equal(new URL(page.url()).hash,'');
  assert.deepEqual(await page.evaluate(()=>textworld.inspect().cursor),state.cursor);
  assert.deepEqual(errors,[]);
  console.log('PASS share URL and ink, cancellation, busy, re-open, denied or unavailable share, copy fallback, manual copy');
} finally { await close(); }
