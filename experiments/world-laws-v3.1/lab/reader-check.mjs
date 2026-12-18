// Offline handler and data test. Not a browser or rendering test.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const html=read('literally-lab.html'),code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const nodes={};for(const [,id] of html.matchAll(/\sid="([a-zA-Z]+)"/g)){
  assert(!nodes[id]);nodes[id]={options:[{},{}],setAttribute(k,v){this[k]=v;},focus(){},select(){this.selected=true;}};
}
const $=k=>nodes[k];
for(const [id,v] of Object.entries({format:'typed',move:'0',care:'.15',feed:'64',layout:'dust'}))$(id).value=v;
$('payload').textContent=html.match(/<script id="payload"[^>]*>([\s\S]+?)<\/script>/)[1];
const data=JSON.parse($('payload').textContent), navigator={};
vm.runInNewContext(code,{document:{getElementById:$},navigator});
assert.equal($('prompt').value,read('START-HERE-CODEX.md'));
const has=(id,n)=>assert($(id).innerHTML.includes(Number(n).toFixed(2)+'%'),id+' expected '+n);
assert.deepEqual(data.grid,JSON.parse(read('data/verify.json')).summary);
const cases=new Set();
for(const r of data.irregular.filter(x=>x.policy==='v31')){
  $('people').value=r.people;$('people').onchange();has('plot',r.priorPct);cases.add('A'+r.people);
  has('plot',data.courtesy.find(x=>x.mode==='cursor60'&&x.people===r.people).priorPct);
}
$('order').onclick();
for(const r of data.grid){
  $('people').value=r.people;$('move').value=r.accept;$('format').value=r.format;
  $('format').onchange();has('plot',r.priorV31);has('plot',r.priorV2);has('plot',r.roomV31);
  assert(!/NaN|undefined/.test($('plot').innerHTML));cases.add('B'+[r.people,r.accept,r.format]);
}
for(const f of data.space){
  $('layout').value=f.style;$('layout').onchange();
  for(const key of ['roomPct','room8Pct','room4Pct'])has('space',f[key]);cases.add('C'+f.style);
}
for(const f of data.bites.filter(x=>x.H===2)){
  $('care').value=f.care;$('feed').value=f.F;$('feed').onchange();has('bite',f.roomPct);
  assert($('bite').innerHTML.includes('입질 '+f.bites+'회'));cases.add('D'+[f.care,f.F]);
}
assert.equal(cases.size,43);
await $('copy').onclick();assert($('prompt').selected);
let captured;navigator.clipboard={writeText:async s=>{captured=s;}};
await $('copy').onclick();assert.equal(captured,read('START-HERE-CODEX.md'));
console.log('43 offline choices, exact prompt and both copy paths passed with a mock DOM.');
