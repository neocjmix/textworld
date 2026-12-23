// Single-operator OAuth issuer for the GM resource. Only the consent form sees
// the GM key. Connected clients (ChatGPT, Claude, Claude Code) receive opaque
// credentials scoped to this one resource.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readBody } from './agent-http.js';

export const gmPath = '/gm/mcp';
export const gmScope = 'gm.behavior';
const authPath = '/gm/oauth';
const metadataPath = '/.well-known/oauth-protected-resource' + gmPath;
const issuerMetadata = '/.well-known/oauth-authorization-server';
const hour = 3600_000, week = 7 * 24 * hour;
const random = () => randomBytes(32).toString('base64url');
const digest = text => createHash('sha256').update(text).digest();
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(digest(a), digest(b));
const fail = (code = 'invalid_request', status = 400) => Object.assign(new Error(code), {status});
const chatgpt = /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]{1,128})$/;
const claude = /^https:\/\/claude\.(?:ai|com)\/api\/mcp\/auth_callback$/;
// Native apps such as Claude Code receive the code on a loopback listener whose
// port changes between runs (RFC 8252 §7.3): the port is not part of the match.
const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}\/callback$/;
const clientOf = uri => chatgpt.test(uri) ? 'ChatGPT' : claude.test(uri) ? 'Claude' : loopback.test(uri) ? 'Claude Code' : null;
const anyPort = uri => { const url = new URL(uri); url.port = ''; return url.href; };
const sameRedirect = (registered, given) => typeof given === 'string' && (given === registered
  || (loopback.test(registered) && loopback.test(given) && anyPort(registered) === anyPort(given)));
const authMethods = ['none', 'client_secret_basic', 'client_secret_post'];
const verifierPattern = /^[a-zA-Z0-9_.~-]{43,128}$/;

async function form(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') throw fail('invalid_request',415);
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 8192) throw fail('invalid_request',413);
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

const consent = client => `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Literally GM 연결</title>
<style>html{font:16px system-ui;color:#242424}main{max-width:25rem;margin:12vh auto;padding:1.5rem}h1{font-size:1.5rem}p{line-height:1.6}input,button{display:block;width:100%;box-sizing:border-box;font:inherit;margin:.6rem 0 1.2rem;padding:.75rem;border:1px solid #aaa;border-radius:.65rem}button{background:#222;color:white}</style>
<main><h1>${client}에 GM 연결</h1><p>${client === 'Claude Code' ? '이 컴퓨터에서 실행 중인 Claude Code가 연결을 요청했습니다. ' : ''}이 연결로 bot-0001의 행동을 편집하고 실행하거나 공개 지도에 스캐빈저를 부르고 돌려보낼 수 있습니다. 식사를 허용하면 실제 글자가 사라질 수 있습니다.</p>
<form method="post"><label>Literally 운영자 키<input name="key" type="password" required autocomplete="current-password"></label>
<button>연결 허용</button></form></main></html>`;

export function createGMOAuth({token, db, issuer, charge, verifyOperator, now = Date.now}) {
  const resource = issuer + gmPath, host = new URL(issuer).host;
  const sign = (purpose, data) => createHmac('sha256', token).update(purpose + ':' + data).digest('base64url');
  const codes = new Map();
  db.exec(`CREATE TABLE IF NOT EXISTS gm_oauth_grants (
    access_hash TEXT PRIMARY KEY, refresh_hash TEXT UNIQUE NOT NULL, client TEXT NOT NULL,
    access_until INTEGER NOT NULL, grant_until INTEGER NOT NULL)`);
  const grants = {
    add: db.prepare('INSERT INTO gm_oauth_grants VALUES (?,?,?,?,?)'),
    trim: db.prepare('DELETE FROM gm_oauth_grants WHERE access_hash IN (SELECT access_hash FROM gm_oauth_grants ORDER BY grant_until DESC, rowid DESC LIMIT -1 OFFSET 32)'),
    access: db.prepare('SELECT 1 FROM gm_oauth_grants WHERE access_hash=? AND access_until>?'),
    rotate: db.prepare('UPDATE gm_oauth_grants SET access_hash=?,refresh_hash=?,access_until=min(?,grant_until) WHERE refresh_hash=? AND client=? AND grant_until>? RETURNING access_until'),
  };
  // Signed registration receipts avoid allocating storage for public discovery.
  function register(body) {
    const redirects = body?.redirect_uris, method = body?.token_endpoint_auth_method ?? 'client_secret_basic';
    if (!Array.isArray(redirects) || redirects.length !== 1 || typeof redirects[0] !== 'string' || !clientOf(redirects[0])) throw fail('invalid_redirect_uri');
    if (!authMethods.includes(method)) throw fail('invalid_client_metadata');
    const data = Buffer.from(JSON.stringify([random(), redirects[0], method])).toString('base64url');
    const id = data + '.' + sign('registration', data);
    return {client_id:id, redirect_uris:redirects, token_endpoint_auth_method:method, grant_types:['authorization_code','refresh_token'],
      response_types:['code'], scope:gmScope, ...(method === 'none' ? {} : {client_secret:sign('client',id),client_secret_expires_at:0})};
  }
  function registration(id) {
    const parts = typeof id === 'string' && id.length < 1024 && id.split('.');
    if (!parts || parts.length !== 2 || !same(parts[1], sign('registration',parts[0]))) throw fail('invalid_client',401);
    const [, redirect, method] = JSON.parse(Buffer.from(parts[0],'base64url').toString());
    return {id, redirect, method};
  }
  function authenticateClient(req, fields) {
    let id=fields.get('client_id'), secret=fields.get('client_secret');
    let method = secret === null ? 'none' : 'client_secret_post';
    if (req.headers.authorization) {
      if (!req.headers.authorization.startsWith('Basic ') || secret !== null) throw fail('invalid_client',401);
      const credentials = Buffer.from(req.headers.authorization.slice(6), 'base64').toString().split(':');
      if (credentials.length !== 2 || (id && id !== credentials[0])) throw fail('invalid_client',401);
      [id,secret] = credentials; method = 'client_secret_basic';
    }
    const client = registration(id);
    if (client.method !== method || (method !== 'none' && !same(secret,sign('client',id)))) throw fail('invalid_client',401);
    return client;
  }
  function authorizeRequest(params) {
    const client = registration(params.get('client_id'));
    if (!sameRedirect(client.redirect, params.get('redirect_uri')) || params.get('response_type') !== 'code'
      || params.get('resource') !== resource || (params.get('scope') ?? gmScope) !== gmScope
      || params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge') || '')) throw fail();
    return client;
  }
  function exchange(req, fields) {
    const client = authenticateClient(req,fields), time=now();
    if (fields.has('resource') && fields.get('resource') !== resource) throw fail('invalid_target');
    const access=random(), refresh=random(), accessHash=sign('access',access), refreshHash=sign('refresh',refresh);
    let until=time+hour;
    if (fields.get('grant_type') === 'refresh_token') {
      if (fields.has('scope') && fields.get('scope') !== gmScope) throw fail('invalid_scope');
      const row=grants.rotate.get(accessHash, refreshHash, until, sign('refresh',fields.get('refresh_token') || ''),client.id,time);
      if (!row) throw fail('invalid_grant');
      until=row.access_until;
    } else if (fields.get('grant_type') === 'authorization_code') {
      const key=fields.get('code'), code=codes.get(key), verifier=fields.get('code_verifier') || '';
      if (!code || code.until <= time || code.client !== client.id || fields.get('redirect_uri') !== code.redirect
        || !verifierPattern.test(verifier) || !same(digest(verifier).toString('base64url'),code.challenge)) throw fail('invalid_grant');
      codes.delete(key);
      grants.add.run(accessHash,refreshHash,client.id,until,time+week); grants.trim.run();
    } else throw fail('unsupported_grant_type');
    return {access_token:access, token_type:'Bearer', expires_in:Math.floor((until-time)/1000), refresh_token:refresh, scope:gmScope};
  }
  function authorize(req,res) {
    const bearer=/^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(req.headers.authorization || '');
    if (bearer && grants.access.get(sign('access',bearer[1]),now())) return true;
    res.writeHead(401,{'WWW-Authenticate':`Bearer resource_metadata="${issuer+metadataPath}", scope="${gmScope}"`, 'Cache-Control':'no-store'});
    res.end(); return false;
  }
  async function handle(req,res,url,json) {
    const path=url.pathname;
    if (![metadataPath,issuerMetadata,authPath+'/register',authPath+'/authorize',authPath+'/token'].includes(path)) return false;
    res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      if (req.headers.host !== host) throw fail('invalid_request',403);
      if (path === metadataPath || path === issuerMetadata) {
        if (req.method !== 'GET') throw fail('method_not_allowed',405);
        json(res,200,path === metadataPath ? {resource,resource_name:'Literally GM',authorization_servers:[issuer],scopes_supported:[gmScope],bearer_methods_supported:['header']} :
          {issuer, authorization_endpoint:issuer+authPath+'/authorize', token_endpoint:issuer+authPath+'/token',
            registration_endpoint:issuer+authPath+'/register', scopes_supported:[gmScope], response_types_supported:['code'],
            grant_types_supported:['authorization_code','refresh_token'], token_endpoint_auth_methods_supported:authMethods,
            code_challenge_methods_supported:['S256'], authorization_response_iss_parameter_supported:true});
      } else if (path === authPath+'/authorize') {
        const params=url.searchParams, client=authorizeRequest(params);
        const redirect=params.get('redirect_uri');
        // Chromium applies form-action to the redirect that follows the POST.
        res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(redirect).origin}; frame-ancestors 'none'; base-uri 'none'`);
        if (req.method === 'GET') {
          // A native form POST needs its same-origin Origin for the consent check below.
          res.setHeader('Referrer-Policy', 'same-origin');
          res.setHeader('Cross-Origin-Opener-Policy','unsafe-none');
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(consent(clientOf(client.redirect)));
        } else {
          if (req.method !== 'POST') throw fail('method_not_allowed',405);
          if (req.headers.origin !== issuer) throw fail('invalid_origin',403);
          charge(req);
          const denied = verifyOperator((await form(req)).get('key') || '');
          if (denied) throw fail('access_denied',denied === 429 ? 429 : 403);
          const code=random(), time=now();
          for (const [id,item] of codes) if (item.until <= time) codes.delete(id);
          if (codes.size >= 64) throw fail('temporarily_unavailable',429);
          codes.set(code,{client:client.id,redirect,challenge:params.get('code_challenge'),until:time+60_000});
          const target=new URL(redirect);target.searchParams.set('code',code);target.searchParams.set('iss',issuer);
          if(params.has('state')) target.searchParams.set('state',params.get('state'));
          res.writeHead(303,{Location:target.href});res.end();
        }
      } else {
        if (req.method !== 'POST') throw fail('method_not_allowed',405);
        charge(req);
        if (path === authPath+'/register') json(res,201,register(await readBody(req)));
        else json(res,200,exchange(req,await form(req)));
      }
    } catch (error) {
      req.resume(); if(error.status===429)res.setHeader('Retry-After',String(Math.max(1,Math.ceil((error.retryAfterMs||1000)/1000))));
      json(res,error.status || 500,{error:error.status ? error.message : 'server_error'});
    }
    return true;
  }
  return {handle,authorize};
}
