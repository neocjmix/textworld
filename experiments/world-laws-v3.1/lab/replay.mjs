// By default compare the four verification datasets to the frozen JSON in data/.
// --all includes development runs. --output <empty dir> writes fresh reports there.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir=fileURLToPath(new URL('.',import.meta.url));
const argv=process.argv.slice(2);
const j=argv.indexOf('--output');
const dest=j===-1?null:resolve(argv[j+1]);
const tasks=[['verify'],['verify-ecosystem'],['irregular'],['courtesy']];
if(argv.includes('--all')) tasks.push(['screen'],['final'],['holdout'],['fragment'],['refine'],['elastic'],['confirm','elastic','--confirm'],['pressure'],['pressure-confirm','pressure','--confirm'],['reserve'],['ecosystem']);
if(dest)await mkdir(dest,{recursive:true});
async function worker() {
  while(tasks.length) {
    const [name,script=name,...flags]=tasks.shift();
    const {stdout}=await promisify(execFile)(process.execPath,[join(dir,script+'.mjs'),...flags],{maxBuffer:4*1024*1024});
    const data=JSON.parse(stdout);
    if(dest)await writeFile(join(dest,name+'.json'),stdout,{flag:'wx'});
    else assert.deepEqual(data,JSON.parse(await readFile(join(dir,'..','data',name+'.json'),'utf8')),name);
    console.log(name,dest?'generated':'matched');
  }
}
await Promise.all([worker(),worker()]);
