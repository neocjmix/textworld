// PUBLIC_NOTES may name the deployed read-only evidence. No session or location.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { createTextworld } from '../server/index.js';
import { run } from '../public/field-timeline.js';
const app=process.env.PUBLIC_NOTES ? null : createTextworld({storagePath:':memory:',gmToken:''});
const url=process.env.PUBLIC_NOTES || 'http://127.0.0.1:'+(await app.listen(0,'127.0.0.1')).port+'/field-notes.html';
const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'});
const shots=process.env.SHOTS;
const errors=[];
try {
  const p=await browser.newPage({locale:'ko-KR',deviceScaleFactor:1.5,viewport:{width:1150,height:940},reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'geolocation',{get(){throw new Error('Unexpected location request');}});
  });
  p.on('websocket',()=>errors.push('unexpected socket'));
  p.on('response',r=>{if(r.status()>=400 || r.url().includes('/api/')) errors.push(r.url());});
  const r=await p.goto(url);
  assert.ok(r.ok());
  await p.waitForFunction(()=>document.querySelector('#distance')?.textContent?.length>0,null,{timeout:7000});
  if (shots) await mkdir(shots,{recursive:true});
  const snap=async id=>{if(shots) await p.screenshot({path:shots+'/notes-'+id+'.png',scale:'css'});};
  for (const width of [1150,390,320,768,430]) {
    await p.setViewportSize({width,height:width>760?940:844});
    await p.waitForTimeout(180);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if ([1150,390,320].includes(width)) await snap(width);
    assert.ok(await p.locator('canvas').evaluateAll(nodes=>nodes.every(n=>n.width>120 && n.getContext('2d').getImageData(0,0,n.width,n.height).data.some(v=>v>150))));
  }
  for (const width of [1150,390,320,768]) {
    await p.setViewportSize({width,height:width>760?940:844});
    const city=p.locator('.kite-steps button'), step=p.locator('#kite-moments button');
    for(let i=0;i<4;i++) {
      await city.nth(i).click();
      await p.locator('#kite').evaluate(el=>el.scrollIntoView());
      assert.equal(await p.locator('.kite-steps [aria-pressed=true]').count(),1);
      assert.equal(await step.nth(1).isVisible(),i!==0);
      for(const j of i?[0,1,2]:[0,2]) {
        await step.nth(j).click();
        await p.locator('#kite-photo').evaluate(img=>img.decode());
        const path='/images/field/kite-'+'abcd'[i]+'-'+['0','1','after'][j]+'.png';
        assert.equal(await p.locator('#kite-photo').getAttribute('src'),path);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if (j===2) {
          // Check the first and last lines of ink, not just the image
          // dimensions. A former crop lost the first syllable in Gangneung.
          const bounds=await p.locator('#kite-open').boundingBox();
          const image=await p.locator('#kite-photo').boundingBox();
          const [start,end]=[[.346,.445],[.354,.445],[.376,.508],[.378,.475]][i];
          assert.ok(image.y+start*image.height>=bounds.y && image.y+end*image.height<=bounds.y+bounds.height,
            'all lines on glass '+[i,width]);
        }
        if (shots && (width===390 || width===1150 || width===320 && i===3)) await snap('kite-'+width+'-'+i+'-'+j);
        if(width===390) {
          await p.click('#kite-open');
          await p.locator('#uncut').evaluate(img=>img.decode());
          assert.equal(await p.locator('#uncut').getAttribute('src'),new URL(path,url).href);
          await p.keyboard.press('Escape');
        }
      }
    }
    await p.click('#kite-bot summary');
    for (const button of await p.locator('[data-kite-extra]').all()) {
      await button.click();
      await p.locator('#uncut').evaluate(img=>img.decode());
      assert.ok(await p.locator('#original').isVisible());
      await p.keyboard.press('Escape');
    }
    await p.click('#kite-bot summary');
  }
  for (const width of [1150,390,320,768]) {
    await p.setViewportSize({width,height:width>760?940:844});
    for (const i of [0,1,2]) {
      await p.click('[data-bowl="'+i+'"]');
      await p.locator('#sight').evaluate(el=>el.scrollIntoView());
      const pictures=p.locator('.spread img');
      await pictures.evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
      assert.equal(await p.locator('.rounds [aria-pressed=true]').count(),1);
      assert.equal(await pictures.count(),2);
      if(shots && [390,1150].includes(width))await snap('sight-'+width+'-'+i);
      if(width===390)for(const button of await p.locator('.spread button').all()) {
        await button.click();
        await p.locator('#uncut').evaluate(img=>img.decode());
        assert.equal(await p.locator('#uncut').getAttribute('src'),await button.locator('img').evaluate(el=>el.src));
        await p.keyboard.press('Escape');
      }
    }
    await p.locator('#twelve summary').click();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(width===320)for(const id of ['early','sky']) {
      await p.click('#'+id);
      await p.locator('#uncut').evaluate(img=>img.decode());
      assert.ok(await p.locator('#original').isVisible());
      await p.keyboard.press('Escape');
    }
    await p.locator('#twelve summary').click();
    await p.locator('#reading summary').click();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await p.click('#missed');
    await p.locator('#uncut').evaluate(img=>img.decode());
    assert.ok(await p.locator('#original').isVisible());
    await p.keyboard.press('Escape');
    await p.locator('#reading summary').click();
  }
  await p.setViewportSize({width:390,height:844});
  for (const era of ['before','after']) {
    await p.click('[data-version="'+era+'"]');
    for (let i=0;i<5;i++) {
      await p.locator('.stops button').nth(i).click();
      const picture=p.locator('#street-photo');
      await picture.evaluate(img=>img.decode());
      assert.ok((await picture.getAttribute('src')).endsWith(era+'-'+i+'.png'));
      assert.equal(await p.locator('.stops [aria-pressed=true]').count(),1);
      await p.click('#enlarge');
      await p.locator('#uncut').evaluate(img=>img.decode());
      assert.equal(await p.locator('#original').isVisible(),true);
      assert.ok(await p.locator('#uncut').evaluate(img=>img.naturalHeight>=2000 && img.height<=innerHeight));
      if (i%2) await p.keyboard.press('Escape'); else await p.click('#original button');
      await p.locator('#original').waitFor({state:'hidden'});
    }
    if (shots) await snap('street-'+era);
  }
  for (const width of [1150,768,390,320,660]) {
    await p.setViewportSize({width,height:width>760?940:844});
    for (const name of ['chain','later','verse','together','call','fragment','morning','city','hello','race','home','train','busy','address','shade','night','render']) {
      const id=['hello','race','home','train','busy','address','shade','night','render'].includes(name)?'live':'links';
      const section=p.locator('#'+id);
      await section.locator('[data-reel="'+name+'"]').click();
      await section.evaluate(el=>el.scrollIntoView());
      await section.locator('.reel img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
      assert.equal(await section.locator('.shelf [aria-pressed=true]').count(),1);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await section.locator('.reel img').evaluateAll((nodes,w)=>nodes.length===3 && nodes.every(img=>img.naturalWidth===w),name==='train'?640:780));
      if(['shade','night','render','fragment','morning'].includes(name)) {
        const ratios=name==='fragment' ? [[.98,.548],[.97,.52],[.412,.551]] :
          name==='morning' ? [[.186,.418],[.51,.463],[.45,.405]] : name==='render' ? [[.39,.42],[.33,.296],[.33,.296]] : name==='shade' ? [[.394,.45],[.16,.388],[.026,.37]] : [[.945,.447],[.318,.327],[.235,.332]];
        const frames=section.locator('.reel button');
        for(const [i,[x,y]] of ratios.entries()) {
          const rect=await frames.nth(i).boundingBox();
          const img=await frames.nth(i).locator('img').boundingBox();
          assert.ok(img.x+img.width*x>rect.x && img.x+img.width*x<rect.x+rect.width,name+' margin '+i);
          assert.ok(img.y+img.height*y>rect.y && img.y+img.height*y<rect.y+rect.height,name+' row '+i);
        }
        assert.ok(await section.locator('.shelf button').evaluateAll(buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth+1)));
      }
      if(name==='city') {
        assert.equal(await p.locator('.towns svg path').count(),12);
        assert.equal(await p.locator('.towns button').count(),12);
        await p.locator('#towns').evaluate(el=>el.scrollIntoView());
        if(shots)await snap('towns-'+width);
        if(width===390) for (const button of await p.locator('.towns button').all()) {
          await button.click();
          await p.locator('#uncut').evaluate(img=>img.decode());
          assert.equal(await p.locator('#uncut').getAttribute('src'),'/images/field/detail-'+await button.getAttribute('data-art')+'.png');
          await p.keyboard.press('Escape');
        }
        await section.evaluate(el=>el.scrollIntoView());
      }
      if (shots && [1150,390,320].includes(width)) await snap('links-'+name+'-'+width);
      if (width===390) for (const target of await section.locator('.reel button').all()) {
        await target.click();
        await p.locator('#uncut').evaluate(img=>img.decode());
        assert.equal(await p.locator('#uncut').getAttribute('src'),await target.locator('img').evaluate(el=>el.src));
        assert.equal(await p.locator('#original').isVisible(),true);
        await p.keyboard.press('Escape');
      }
    }
  }
  for (const id of ['train','busy','address','shade','night','render','fragment','morning','city']) {
    await p.goto(url+'#'+id);
    await p.reload();
    const active=p.locator('#'+id+'[aria-pressed="true"]');
    await active.waitFor();
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const top=await active.evaluate(btn=>btn.closest('section').querySelector('h2').getBoundingClientRect().top);
    assert.ok(top>=0 && top<120,'reopened '+id+' should include its heading, found '+top);
    assert.equal(await p.locator('#towns').isVisible(),id==='city');
  }
  await p.goto(url+'#letter');
  await p.reload();
  const letters=p.locator('#letter');
  await letters.locator('.letter-steps button').first().waitFor();
  assert.ok(await letters.evaluate(el=>el.open));
  for (const width of [1150,768,390,320,660]) {
    await p.setViewportSize({width,height:width>760?940:844});
    for (let i=0;i<4;i++) {
      await letters.locator('.letter-steps button').nth(i).click();
      await letters.evaluate(el=>el.scrollIntoView());
      const images=letters.locator('.letter-panes img');
      await images.evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
      assert.equal(await letters.locator('[aria-pressed=true]').count(),1);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await images.evaluateAll(imgs=>imgs.length===2 && imgs.every(img=>img.naturalWidth>=640 &&
        img.offsetWidth>=img.parentElement.clientWidth && img.alt.length>6)));
      if (shots && [1150,390,320].includes(width)) await snap('letter-'+width+'-'+i);
      if (width===390) for(const image of await images.all()) {
        await image.locator('..').click();
        await p.locator('#uncut').evaluate(img=>img.decode());
        assert.equal(await p.locator('#uncut').evaluate(img=>img.src),await image.evaluate(img=>img.src));
        await p.keyboard.press('Escape');
      }
    }
  }
  for (const width of [1150,390,320]) {
    await p.setViewportSize({width,height:width>760?940:844});
    await p.locator('#bend').evaluate(el=>el.scrollIntoView());
    for (const [n,before,now] of [[0,24,24],[1,2,22],[3,-41,20],[5,-81,20],[10,-166,19],[15,-231,19]]) {
      await p.click('[data-districts="'+n+'"]');
      const words=await p.locator('#bend strong').allTextContents();
      assert.deepEqual(words,[before,now].map(v=>(v>0?'동쪽 ':'서쪽 ')+Math.abs(v)+'칸'));
      if (n===5 || n===15) await snap('coast-'+n+'-'+width);
    }
  }
  await p.setViewportSize({width:430,height:844});
  await p.locator('#atlas').evaluate(el=>el.scrollIntoView());
  await snap('atlas');
  await p.locator('#frame').focus();
  await p.keyboard.press('Home');
  for (const [i,s] of run.snapshots.entries()) {
    if (i) await p.keyboard.press('ArrowRight');
    assert.equal(await p.locator('#distance').innerText(),s.distance.toFixed(2)+'칸');
    assert.equal((await p.locator('#world').innerText()).replaceAll(',',''),s.width+' × '+s.height);
    if(i===0)await snap('initial');
  }
  await p.click('#play');
  assert.equal(await p.locator('#frame').inputValue(),'0');
  await p.click('#play');
  await p.click('#next');
  assert.equal(await p.locator('#frame').inputValue(),'1');
  await p.click('#prev');
  for (let i=0;i<6;i++) {
    await p.click('[data-shot="'+i+'"]');
    await p.locator('#photo').scrollIntoViewIfNeeded();
    await p.locator('#photo').evaluate(img=>img.decode());
    assert.equal(await p.locator('#photo').evaluate(img=>img.naturalWidth),390);
    if(i===2) await snap('voice');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS 5 widths, 10 visits with originals, all 10 measured stages, 6 projection comparisons, controls, 51 reel frames, 8 paired views, 13 acrostic originals, 12 landmark originals, 3 pairs of taps, 3 alternate views, 6 encounter photographs, no socket or API request',url);
} finally {await browser.close();await app?.close();}
