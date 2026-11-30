import { agentTestToken, testAuthorization } from './test-agent-key.js';
import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
const token = '01234567890123456789012345678901';
const app = createTextworld({ agentTestToken, storagePath: ':memory:', gmToken: token });
const address = await app.listen(0, '127.0.0.1');
const url = `http://127.0.0.1:${address.port}`;
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const call = (method, body, auth = headers) => fetch(url + '/api/gm', { method, headers: auth, ...(body ? { body: JSON.stringify(body) } : {}) });
try {
  assert.equal((await call('GET', null, {})).status, 404);
  await new Promise(resolve => setTimeout(resolve, 1800));
  let state = await (await call('GET')).json();
  assert.equal(state.online, true);
  assert.equal(state.name, 'bot-0001');
  assert.equal((await call('POST', { command: 'manual' })).status, 200);
  do { await new Promise(resolve => setTimeout(resolve, 50)); state = await (await call('GET')).json(); } while (state.busy);
  const revision = state.revision, invalid = structuredClone(state.config);
  invalid.actions.step.sequence = [{ type: 'special', name: 'arbitrary' }];
  assert.equal((await call('POST', { command: 'apply', revision, config: invalid })).status, 400);
  assert.equal((await (await call('GET')).json()).revision, revision);
  const changed = structuredClone(state.config);
  changed.identity.name = '0002';
  const running = call('POST', { command: 'preview', action: 'pause' });
  for (let i = 0; i < 30 && !(await (await call('GET')).json()).busy; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await (await call('GET')).json()).busy, true);
  const applying = call('POST', { command: 'apply', revision, config: changed });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await (await call('GET')).json()).revision, revision, 'running action retains old settings');
  assert.equal((await call('POST', { command: 'preview', action: 'step' })).status, 409);
  await call('POST', { command: 'cancel' });
  await running;
  let response = await applying;
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.name, '0002');
  assert.equal((await call('POST', { command: 'apply', revision, config: changed })).status, 409);
  response = await call('POST', { command: 'rollback', revision: saved.revision, version: revision });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).name, 'bot-0001');
  response = await call('POST', { command: 'preview', action: 'hop_walk' });
  assert.equal(response.status, 200);
  response = await call('POST', { command: 'type', text: '안녕' });
  assert.equal(response.status, 200);
  assert.ok([...app.world.cells.values()].some(c => c.text === '안'));
  response = await call('POST', { command: 'preview', action: 'drawing' });
  assert.equal(response.status, 200);
  assert.ok([...app.world.cells.values()].some(c => c.text === '(' || c.text === '/'));
  assert.equal((await call('POST', { command: 'preview', action: 'drawing' })).status, 200);
  assert.equal((await call('POST', { command: 'type', text: 'oops' }, { ...headers, Origin: 'https://evil.example' })).status, 403);
  response = await fetch(url + '/api/agents/v2/sessions', { method: 'POST', headers: { ...testAuthorization, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'imposter' }) });
  const session = await response.json();
  response = await fetch(url + '/api/agents/v2/sessions/' + session.session.id + '/turn', {
    method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + session.session.token },
    body: JSON.stringify({ id: 'bad', actions: [{ type: 'special', name: 'picture' }] }),
  });
  assert.equal(response.status, 400);
  console.log('GM identity, auth, validated apply, conflict, rollback, preview, typing, budgeted special previews and public isolation passed');
} finally { await app.close(); }
