import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const d=name=>JSON.parse(read('../data/'+name+'.json'));
const v=d('verify');
const bundle={grid:v.summary,space:v.fragments.filter(f=>f.arm==='v31'),courtesy:d('courtesy').out,
  irregular:d('irregular').out,bites:d('verify-ecosystem').fragments,prompt:read('../START-HERE-CODEX.md')};
writeFileSync(new URL('../literally-lab.html',import.meta.url),read('reader.html.in').replace('__BUNDLE__',()=>JSON.stringify(bundle).replaceAll('<','\\u003c')));
