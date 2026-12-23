import { agentTestToken, testAuthorization } from './test-agent-key.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash,randomBytes } from 'node:crypto';
import { Client,StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createTextworld } from '../server/index.js';

test('only an operator grant can edit the resident GM through the private ChatGPT plugin', async t=>{
  const gmToken=randomBytes(32).toString('hex'), issuer='http://127.0.0.1', resource=issuer+'/gm/mcp';
  const app=createTextworld({agentTestToken, storagePath:':memory:',gmToken,gmIssuer:issuer});
  const {port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
  const base=issuer+':'+port;
  const request=(path,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
    const req=http.request(base+path,{method,headers:{host:'127.0.0.1',...headers}},async res=>{
      let text=''; for await(const chunk of res)text+=chunk;
      resolve({status:res.statusCode,headers:res.headers,text,json:()=>JSON.parse(text)});
    });
    req.on('error',reject);req.end(body);
  });
  const json=data=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const summon=json({command:'summon',place:'seoul',kind:'silk'});
  const gmHeaders={...summon.headers,authorization:'Bearer '+gmToken};
  assert.equal((await request('/api/gm',summon)).status,404);
  assert.equal((await request('/api/gm',{...summon,headers:{...summon.headers,...testAuthorization}})).status,404);
  assert.equal((await request('/api/gm',{...summon,headers:{...gmHeaders,origin:'https://example.com'}})).status,403);
  const form=(data,headers={})=>({method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(data).toString()});
  const denied=await request('/gm/mcp',json({}));
  assert.equal(denied.status,401);
  const metadataPath=new URL(denied.headers['www-authenticate'].match(/resource_metadata="([^"]+)"/)[1]).pathname;
  assert.equal((await request(metadataPath)).json().resource,resource);
  const meta=(await request('/.well-known/oauth-authorization-server')).json();
  const path=name=>new URL(meta[name]).pathname;
  const redirect_uri='https://chatgpt.com/connector_platform_oauth_redirect';
  const reg=await request(path('registration_endpoint'),json({redirect_uris:[redirect_uri],token_endpoint_auth_method:'client_secret_basic'}));
  assert.equal(reg.status,201);
  const {client_id,client_secret}=reg.json(), verifier=randomBytes(32).toString('base64url');
  const params=new URLSearchParams({client_id,redirect_uri,resource,state:'test',response_type:'code',scope:'gm.behavior',
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
  const approval=path('authorization_endpoint')+'?'+params;
  const consentPage = await request(approval);
  assert.equal(consentPage.status, 200);
  assert.equal(consentPage.headers['referrer-policy'], 'same-origin');
  assert.equal((await request(approval,form({key:gmToken},{origin:'https://example.com'}))).status,403);
  assert.equal((await request(approval,form({key:'incorrect'},{origin:issuer}))).status,403);
  const consent=await request(approval,form({key:gmToken},{origin:issuer}));
  assert.equal(consent.status,303);
  assert.equal(consent.headers['referrer-policy'], 'no-referrer');
  const redirect=new URL(consent.headers.location);
  assert.equal(redirect.searchParams.get('iss'),issuer);
  assert.equal(redirect.searchParams.get('state'),'test');
  const auth={authorization:'Basic '+Buffer.from(client_id+':'+client_secret).toString('base64')};
  const token=data=>request(path('token_endpoint'),form(data,auth));
  const exchange={grant_type:'authorization_code',code:redirect.searchParams.get('code'),code_verifier:verifier,redirect_uri,resource};
  assert.equal((await token({...exchange,code_verifier:'x'.repeat(43)})).status,400);
  assert.equal((await token({...exchange,resource:issuer+'/mcp'})).status,400);
  const issued=await token(exchange);
  assert.equal(issued.status,200);
  assert.equal((await token(exchange)).status,400);
  const refresh={grant_type:'refresh_token',refresh_token:issued.json().refresh_token,resource};
  const renewed=await token(refresh);
  assert.equal(renewed.status,200);
  assert.equal((await token(refresh)).status,400);
  assert.equal((await request('/gm/mcp',{...json({}),headers:{authorization:'Bearer '+issued.json().access_token}})).status,401);

  const connect=async(path,bearer)=>{
    const client=new Client({name:'gm-plugin-test',version:'1.0'},{versionNegotiation:{mode:'legacy'}});
    await client.connect(new StreamableHTTPClientTransport(new URL(base+path),{requestInit:{headers:bearer?{authorization:'Bearer '+bearer}:{}}}));
    return client;
  };
  const client=await connect('/gm/mcp',renewed.json().access_token);
  assert.equal((await request('/gm/mcp',{...json({}),headers:testAuthorization})).status,401);
  assert.equal((await request('/mcp',{...json({}),headers:{authorization:'Bearer '+renewed.json().access_token}})).status,401);
  const testClient=await connect('/mcp',agentTestToken);
  try {
    const list=await client.listTools();assert.equal(list.tools.length,10);
    assert.ok(list.tools.every(tool=>tool.name.startsWith('gm_')));
    for (const name of ['gm_validate','gm_apply']) {
      const advertised=JSON.stringify(list.tools.find(t=>t.name===name).inputSchema);
      for (const field of ['characters','selection','pingpong']) assert.ok(advertised.includes('"'+field+'"'));
    }
    assert.ok((await testClient.listTools()).tools.every(tool=>!tool.name.startsWith('gm_')));
    const tool=(name,args={})=>client.callTool({name,arguments:args});
    const current=(await tool('gm_read')).structuredContent;
    assert.equal(current.scavenger.state,'idle');
    for (const name of ['gm_summon','gm_dismiss']) {
      const action=list.tools.find(t=>t.name===name);
      assert.equal(action.annotations.readOnlyHint,false);
      assert.equal(action.annotations.openWorldHint,true);
    }
    const call=(await tool('gm_summon',{kind:'lens',place:'seoul'})).structuredContent.scavenger;
    assert.equal(call.state,'waiting');
    assert.equal(call.kind,'lens');
    assert.equal(call.feed,false);
    assert.match(call.map,/^\/#x=\d+&y=\d+&at=/);
    assert.equal((await tool('gm_summon')).isError,true);
    const ongoing=(await tool('gm_read')).structuredContent;
    const web=(await request('/api/gm?state=1',{headers:gmHeaders})).json();
    assert.equal(web.scavenger.id,call.id);
    assert.equal((await request('/api/gm',{...summon,headers:gmHeaders})).status,409);
    assert.equal(ongoing.scavenger.id,call.id);
    assert.equal(ongoing.mode,current.mode);
    assert.equal(ongoing.revision,current.revision);
    assert.equal((await tool('gm_dismiss',{id:call.id})).structuredContent.scavenger.state,'cancelled');
    assert.equal((await tool('gm_summon',{place:'-1,-1'})).isError,true);
    const revision=current.revision, creatures=structuredClone(current.config.creatures);
    const trail={characters:['·','界','⁺'],selection:'sequence',every:[1,1]};
    creatures.glider={...creatures.glider,frames:[{rows:['#'],anchor:[0,0]}],frameMs:200,
      path:[[2,0],[0,0],[0,2],[0,2]],moveMs:300,lifeMs:1700,trail};
    const changes={rhythm:{...current.config.rhythm,nearbyCells:2},creatures};
    assert.equal((await tool('gm_validate',{revision,changes})).structuredContent.valid,true);
    assert.equal((await tool('gm_read')).structuredContent.revision,revision);
    const saved=(await tool('gm_apply',{revision,changes})).structuredContent;
    assert.equal((await tool('gm_read')).structuredContent.config.rhythm.nearbyCells,2);
    assert.ok(saved.revision>revision);
    assert.equal((await tool('gm_apply',{revision,changes})).isError,true);
    assert.deepEqual((await tool('gm_read')).structuredContent.config.creatures.glider.trail,trail);
    assert.equal((await tool('gm_mode',{mode:'manual'})).structuredContent.mode,'manual');
    for(let i=0;i<60;++i) {
      const state=(await tool('gm_read')).structuredContent;
      if(state.online&&!state.busy)break;
      await new Promise(r=>setTimeout(r,50));
    }
    const preview=(await tool('gm_preview',{design:'glider'})).structuredContent;
    assert.ok(preview.busy);
    const p=preview.cursor;
    const state=()=>tool('gm_read').then(result=>result.structuredContent);
    const waitIdle=async()=>{
      for(let i=0;i<80;i++){if(!(await state()).busy)return;await new Promise(r=>setTimeout(r,100));}
      assert.fail('GM did not finish');
    };
    await waitIdle();
    assert.equal(app.world.getCell(p.x,p.y).text,'·');
    assert.equal(app.world.getCell(p.x+2,p.y).text,'界');
    assert.equal(app.world.getCell(p.x+3,p.y).width,0);
    assert.ok(![...app.world.cells.values()].some(c=>c.text==='#'));
    const observing=(await tool('gm_observe',{action:'creature',count:1})).structuredContent;
    assert.equal(observing.observation.state,'running');
    const origin=observing.cursor;
    for(let i=0;i<20 && app.world.getCell(origin.x,origin.y)?.text!=='·';i++)
      await new Promise(r=>setTimeout(r,50));
    assert.equal(app.world.getCell(origin.x,origin.y)?.text,'·','the observation actually emitted its first trail');
    assert.equal((await tool('gm_cancel')).structuredContent.observation.state,'cancelled');
    await waitIdle();
    assert.equal(app.world.getCell(origin.x,origin.y).text,'·');
    assert.equal(app.world.getCell(p.x,p.y).text,'·');
    assert.ok((await tool('gm_rollback',{revision:saved.revision,version:revision})).structuredContent.revision>saved.revision);
    assert.deepEqual((await state()).config.creatures.glider.trail,current.config.creatures.glider.trail);
    assert.equal((await tool('gm_preview',{action:'hop_walk'})).isError,undefined);
    assert.equal((await tool('gm_cancel')).isError,undefined);
    const observed=await tool('gm_observe',{action:'step',count:2,gapMs:300});
    assert.equal(observed.structuredContent.observation.total,2);
    assert.equal((await tool('gm_cancel')).structuredContent.observation.state,'cancelled');
    assert.equal((await tool('gm_mode',{mode:'auto'})).structuredContent.mode,'auto');
  } finally {await client.close();await testClient.close();}
});
