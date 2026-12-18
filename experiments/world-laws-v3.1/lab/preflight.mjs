// Node 24+, read-only with respect to the target working tree.
// Recover the original engine for the reference tests even if the product has moved on.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('../',import.meta.url));
const args = process.argv.slice(2);
const repo = resolve(args.find(s => !s.startsWith('--')) ?? process.cwd());
const pinned = JSON.parse(readFileSync(join(here,'lab/upstream.json'),'utf8'));
const env = {...process.env};
for (const name of ['TEXTWORLD_DENSITY_PROFILE','TEXTWORLD_MAX_WIDTH','TEXTWORLD_MAX_HEIGHT','TEXTWORLD_DB']) delete env[name];
const run = (params,capture=false) => execFileSync(process.execPath, params, {
  cwd:here, env, encoding:'utf8', stdio:capture ? ['ignore','pipe','inherit'] : 'inherit'
});
assert(Number(process.versions.node.split('.')[0])>=24, 'Please use Node.js 24 or higher.');
const manifest=JSON.parse(readFileSync(join(here,'checksums.json'),'utf8'));
for(const [name,expected] of Object.entries(manifest)) {
  assert.equal(createHash('sha256').update(readFileSync(join(here,name))).digest('hex'), expected, name);
}
console.log('Verified reference files:',Object.keys(manifest).length);
run(['--test','lab/rules.test.mjs']);
run(['lab/vectors.mjs','--check']);
run(['lab/reader-check.mjs']);
const temp=mkdtempSync(join(tmpdir(),'literally-baseline-'));
try {
  const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
  let recovered=0;
  for(const [name,expected] of Object.entries(pinned.files)){
    let b;
    try{b=readFileSync(join(repo,name));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(!b||hash(b)!==expected) {
      try {
        b=execFileSync('git',['-C',repo,'cat-file','blob',pinned.commit+':'+name],{stdio:['ignore','pipe','pipe']});
        recovered++;
      } catch(e) {
        throw new Error('Missing pinned file '+name+'. Fetch the baseline with git fetch --no-tags origin '+pinned.commit+' or point preflight at a trusted checkout of that commit.',{cause:e});
      }
    }
    assert.equal(hash(b),expected,name);
    const out=join(temp,name);
    mkdirSync(dirname(out),{recursive:true});writeFileSync(out,b);
  }
  writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
  const actual=JSON.parse(run(['lab/engine-check.mjs',temp],true));
  assert.deepEqual(actual,JSON.parse(readFileSync(join(here,'data/engine.json'),'utf8')));
  console.log('Baseline matched:',actual.checks.length,'groups and',actual.pinnedFiles,'files,',recovered,'read from Git history.');
} finally {rmSync(temp,{recursive:true,force:true});}
if(!args.includes('--quick')) run(['lab/replay.mjs',...(args.includes('--all')?['--all']:[])]);
console.log('Reference checks complete. Product parity still requires a separate integration test.');
