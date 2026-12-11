// Claude Code connects to /gm/mcp as a native OAuth client: dynamic registration
// with a loopback callback, no client secret, PKCE, and a callback port that may
// change between runs. This drives the MCP SDK's own OAuth client end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';
import { agentTestToken } from './test-agent-key.js';
import { createTextworld } from '../server/index.js';

const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

function provider(redirect) {
  const store = { redirect, authorizations: [] };
  store.provider = {
    get redirectUrl() { return store.redirect; },
    get clientMetadata() {
      return { client_name: 'Claude Code (literally-gm)', redirect_uris: [store.redirect],
        grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
    },
    clientInformation: () => store.client,
    saveClientInformation: info => { store.client = info; },
    tokens: () => store.tokens,
    saveTokens: tokens => { store.tokens = tokens; },
    redirectToAuthorization: url => { store.authorizations.push(url); },
    saveCodeVerifier: verifier => { store.verifier = verifier; },
    codeVerifier: () => store.verifier,
  };
  return store;
}

test('Claude Code connects to the GM through loopback OAuth and keeps working after its callback port changes', async t => {
  const gmToken = randomBytes(32).toString('hex'), port = await freePort(), issuer = `http://127.0.0.1:${port}`;
  const app = createTextworld({ agentTestToken, storagePath: ':memory:', gmToken, gmIssuer: issuer });
  await app.listen(port, '127.0.0.1'); t.after(() => app.close());
  const endpoint = new URL(issuer + '/gm/mcp');
  const consent = async (url, key) => fetch(url, { method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: issuer }, body: new URLSearchParams({ key }) });

  // First run: Claude Code listens on one port, registers it, and the operator approves.
  const claude = provider('http://localhost:43123/callback');
  const first = new StreamableHTTPClientTransport(endpoint, { authProvider: claude.provider });
  await assert.rejects(new Client({ name: 'claude-code', version: '1' }).connect(first), UnauthorizedError);
  assert.equal(claude.client.token_endpoint_auth_method, 'none');
  assert.equal(claude.client.client_secret, undefined, 'a native client holds no secret');
  const page = await fetch(claude.authorizations[0]);
  const html = await page.text();
  assert.match(html, /Claude Code에 GM 연결/);
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' http:\/\/localhost:43123;/);
  assert.equal((await consent(claude.authorizations[0], 'wrong')).status, 403);
  const approved = await consent(claude.authorizations[0], gmToken);
  assert.equal(approved.status, 303);
  const callback = new URL(approved.headers.get('location'));
  assert.equal(callback.origin + callback.pathname, 'http://localhost:43123/callback');
  await first.finishAuth(callback.searchParams);
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: claude.provider }));
  const tools = await client.listTools();
  assert.ok(tools.tools.some(tool => tool.name === 'gm_read'));
  assert.notEqual((await client.callTool({ name: 'gm_read', arguments: {} })).isError, true);
  await client.close();

  // Next run: same registration, new loopback port. Re-approval must work without re-registering.
  claude.tokens = undefined; claude.redirect = 'http://localhost:51877/callback';
  const second = new StreamableHTTPClientTransport(endpoint, { authProvider: claude.provider });
  await assert.rejects(new Client({ name: 'claude-code', version: '1' }).connect(second), UnauthorizedError);
  const again = await consent(claude.authorizations.at(-1), gmToken);
  assert.equal(again.status, 303);
  const moved = new URL(again.headers.get('location'));
  assert.equal(moved.port, '51877');
  await second.finishAuth(moved.searchParams);
  const reconnected = new Client({ name: 'claude-code', version: '1' });
  await reconnected.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: claude.provider }));
  assert.ok((await reconnected.listTools()).tools.length >= 8);
  await reconnected.close();
});

test('registration accepts only ChatGPT, Claude and loopback callbacks, and a loopback code redeems only at its own callback', async t => {
  const gmToken = randomBytes(32).toString('hex'), port = await freePort(), issuer = `http://127.0.0.1:${port}`;
  const app = createTextworld({ agentTestToken, storagePath: ':memory:', gmToken, gmIssuer: issuer });
  await app.listen(port, '127.0.0.1'); t.after(() => app.close());
  const register = uri => fetch(issuer + '/gm/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [uri], token_endpoint_auth_method: 'none' }) });
  for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback',
    'http://127.0.0.1:8080/callback', 'http://[::1]:9/callback', 'https://chatgpt.com/connector_platform_oauth_redirect'])
    assert.equal((await register(ok)).status, 201, ok);
  for (const bad of ['http://evil.example:80/callback', 'https://localhost:8080/callback', 'http://localhost:8080/other',
    'http://localhost/callback', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'http://localhost:8080/callback?x=1'])
    assert.equal((await register(bad)).status, 400, bad);

  // A loopback registration does not let another host or path receive the code.
  const { client_id } = await (await register('http://localhost:4000/callback')).json();
  const authorize = redirect_uri => fetch(issuer + '/gm/oauth/authorize?' + new URLSearchParams({ client_id, redirect_uri,
    response_type: 'code', resource: issuer + '/gm/mcp', code_challenge_method: 'S256', code_challenge: 'a'.repeat(43) }));
  assert.equal((await authorize('http://localhost:4999/callback')).status, 200);
  assert.equal((await authorize('http://127.0.0.1:4000/callback')).status, 400);
  assert.equal((await authorize('http://localhost:4000/elsewhere')).status, 400);
});
