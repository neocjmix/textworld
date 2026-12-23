import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {app,context,arrive,errors,close} from './meeting-fixture.mjs';

try {
  const ctx=await context('여행자',6,320);
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition(_,deny){ setTimeout(()=>deny({code:1}),100); }
  }}));
  const page=await arrive(ctx,3492);
  const toast=page.locator('#notice'), action=page.locator('#action');
  const check=async(label,pattern)=>{
    await page.waitForFunction(source=>new RegExp(source).test(document.querySelector('#notice-text').textContent),
      pattern.source,{timeout:4500});
    const a=await action.boundingBox(), b=await toast.boundingBox();
    assert.ok(Math.abs(a.y+a.height/2-b.y-b.height/2)<.1,label);
    assert.ok(a.x+a.width<b.x && b.y+b.height<=page.viewportSize().height,label);
    assert.ok(Math.abs(b.x+b.width/2-page.viewportSize().width/2)<.1,label);
    if (process.env.SHOTS) {
      await mkdir(process.env.SHOTS,{recursive:true});
      await page.screenshot({path:process.env.SHOTS+'/'+label+'.png',scale:'css'});
    }
    return b;
  };
  assert.ok(await toast.isHidden());
  const initial=await action.boundingBox();
  await page.locator('#gps').click();
  const long=await check('gps',/얻지 못했습니다/);
  assert.ok(long.height>40);
  assert.deepEqual(await action.boundingBox(),initial);
  await page.locator('#input').focus();
  await page.setViewportSize({width:320,height:380});
  await page.waitForFunction(()=>window.textworld.inspect().keyboardVisible);
  await check('keyboard',/얻지 못했습니다/);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#profile-open').click();
  await page.locator('#profile-name').fill('');
  await page.locator('.profile-save').click();
  const short=await check('name',/이름을 입력/);
  assert.ok(short.height<long.height);
  await page.locator('#profile-close').click();

  // Refuse retries before any snapshot can end the outage.
  app.wss.options.verifyClient=()=>false;
  for (const socket of app.wss.clients) socket.terminate();
  await page.waitForFunction(()=>!window.textworld.inspect().connected);
  await check('offline',/재연결 중/);
  await page.waitForTimeout(5600);
  assert.ok(await toast.isVisible(),'reconnect survives the normal toast lifetime');
  app.wss.options.verifyClient=null;
  await page.waitForFunction(()=>window.textworld.inspect().connected,null,{timeout:15000});
  assert.ok(await toast.isHidden());

  // An open form defers the automatic reload so the action can be tested.
  await page.locator('#profile-open').click();
  await page.route('**/version',route=>route.fulfill({json:{build:'new',wire:999}}));
  await page.evaluate(()=>dispatchEvent(new Event('online')));
  await check('upgrade',/새 버전/);
  assert.ok(await page.locator('#update-button').isVisible());
  const reload=page.waitForEvent('load');
  await page.locator('#update-button').click();
  await reload;
  assert.deepEqual(errors,[]);
  console.log('PASS bottom notices, profile, short viewport, reconnect, actionable update');
} finally { await close(); }
