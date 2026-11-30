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
    const list=await client.listTools();assert.equal(list.tools.length,8);
    assert.ok(list.tools.every(tool=>tool.name.startsWith('gm_')));
    assert.ok((await testClient.listTools()).tools.every(tool=>!tool.name.startsWith('gm_')));
    const tool=(name,args={})=>client.callTool({name,arguments:args});
    const current=(await tool('gm_read')).structuredContent;
    const revision=current.revision, changes={rhythm:{...current.config.rhythm,nearbyCells:2}};
    assert.equal((await tool('gm_validate',{revision,changes})).structuredContent.valid,true);
    assert.equal((await tool('gm_read')).structuredContent.revision,revision);
    const saved=(await tool('gm_apply',{revision,changes})).structuredContent;
    assert.equal((await tool('gm_read')).structuredContent.config.rhythm.nearbyCells,2);
    assert.ok(saved.revision>revision);
    assert.equal((await tool('gm_apply',{revision,changes})).isError,true);
    assert.ok((await tool('gm_rollback',{revision:saved.revision,version:revision})).structuredContent.revision>saved.revision);
    assert.equal((await tool('gm_mode',{mode:'manual'})).structuredContent.mode,'manual');
    for(let i=0;i<60;++i) {
      const state=(await tool('gm_read')).structuredContent;
      if(state.online&&!state.busy)break;
      await new Promise(r=>setTimeout(r,50));
    }
    assert.equal((await tool('gm_preview',{action:'hop_walk'})).isError,undefined);
    assert.equal((await tool('gm_cancel')).isError,undefined);
    const observed=await tool('gm_observe',{action:'step',count:2,gapMs:300});
    assert.equal(observed.structuredContent.observation.total,2);
    assert.equal((await tool('gm_cancel')).structuredContent.observation.state,'cancelled');
    assert.equal((await tool('gm_mode',{mode:'auto'})).structuredContent.mode,'auto');
  } finally {await client.close();await testClient.close();}
});
