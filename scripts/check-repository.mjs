// Offline release hygiene. Never log a matching line or credential.
import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root=fileURLToPath(new URL('..',import.meta.url));
const files=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const sensitive=/(^|\/)(?:\.env(?:\..+)?|[^/]+\.(?:sqlite(?:-wal|-shm)?|pem|key|p12|pfx)|id_rsa|id_ed25519)$/i;
const material=[
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[a-zA-Z0-9]{36,}|github_pat_[a-zA-Z0-9_]{50,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[a-zA-Z0-9_-]{32,})\b/,
  /\b(?:TEXTWORLD_(?:GM|METRICS|PLAYTEST|AGENT)_TOKEN|RAILWAY_TOKEN)\s*=\s*["']?[a-zA-Z0-9_-]{28,}/
];
const issues=[];
let text=0;
for(const name of files){
  const path=resolve(root,name);
  if(sensitive.test(name) && !name.endsWith('.env.example')) issues.push(['sensitive file name',name]);
  if(!lstatSync(path).isFile())continue;
  const data=readFileSync(path);
  if(data.includes(0)) continue;
  text++;
  const source=data.toString('utf8');
  if(material.some(pattern=>pattern.test(source))) issues.push(['credential pattern',name]);
}
const lock=JSON.parse(readFileSync(resolve(root,'package-lock.json'),'utf8'));
const deps=Object.entries(lock.packages).filter(([path])=>path);
for(const [name,entry] of deps){
  if(!entry.resolved?.startsWith('https://registry.npmjs.org/') || !entry.integrity?.startsWith('sha512-'))
    issues.push(['review registry or integrity',name]);
}
console.log({tracked:files.length,text,packages:deps.length,flags:issues.length});
for (const issue of issues) console.error(...issue);
if(issues.length)process.exitCode=1;
