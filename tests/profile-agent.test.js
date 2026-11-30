import { agentTestToken } from './test-agent-key.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTextworld } from '../server/index.js';
import { TextworldAgent } from '../sdk/textworld-agent.mjs';
test('agent API uses palette IDs and supports authenticated profile changes',async()=>{
 const app=createTextworld({agentTestToken, storagePath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');
 const base=`http://127.0.0.1:${port}`;
 try {
  const discovery=await(await fetch(base+'/api/agents/v2')).json();
  assert.equal(discovery.version,2);assert.equal(discovery.palette.length,12);
  assert.equal((await fetch(base+'/api/agents/v1')).status,404);
  const agent=await TextworldAgent.connect(base,{ testToken: agentTestToken, name:'에이전트',palette:2});
  try {
   assert.equal(agent.peers.find(peer=>peer.id===agent.id).color,2);
   await agent.profile({name:'봇 시험',palette:7});
   await agent.observe();
   assert.equal(agent.peers.find(peer=>peer.id===agent.id).name,'봇 시험');
   assert.equal(agent.peers.find(peer=>peer.id===agent.id).color,7);
   await agent.turn([{type:'type',text:'A'}]);
   assert.equal(Object.values(agent.colors).some(value=>value===7),true);
  }finally{await agent.close();}
 } finally {await app.close();}
});
