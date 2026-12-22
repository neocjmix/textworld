// Offline opportunity model. Pair the random walks, renewal clocks and
// sampled screens. Do not invoke the GM or connect to the map.
import { KOREA, territoryCells, territoryPace } from '../server/gm-bot.js';
import { occupiedPatch, decoration } from '../server/ambient-space.js';
import { EXPIRY_AGE_MS } from '../shared/freshness.js';
import { gpsToCell, writePlan, cellKey, wrap } from '../shared/world.js';
import assert from 'node:assert/strict';

const size={width:4143,height:2095,geography:[[3488,416,17,17],[3552,416,30,30]]};
const area=territoryCells(KOREA,size),pace=territoryPace(KOREA,size);
const motifs=['나무','나무 나무 나무','집 꽃','꽃 꽃','물 물 물','길 길 물'];
for (const text of motifs) assert.ok(decoration({sequence:[{type:'type',text}]}));
const rates=motifs.map(()=>[1200,1500]).concat([[900,1500],[1800,2700],[1800,2700]]);
const positions=[[37.5665,126.978],[35.1796,129.0756],[35.8714,128.6014],[35.8242,127.148],[36.35,127.38],[33.50,126.53]]
  .map(([lat,lon])=>gpsToCell(lat,lon,size));
const choices=[[0,0],[12,7],[22,13],[31,17],[Infinity,Infinity]];
const plans=choices.map(([rx,ry])=>({rx,ry,allowed:0,prose:0,offers:0,screens:[],texts:0}));
let r=20320604;
const rand=()=>((r=(Math.imul(1664525,r)+1013904223)>>>0)/4294967296);
const random=(a,b)=>Math.floor(a+rand()*(b-a+1));
const duration=i=>random(...rates[i])/pace;
const clamp=(a,x,b)=>Math.max(a,Math.min(b,x));
const trials=14;
for(let trial=0;trial<trials;trial++){
  const runs=plans.map(stats=>{
    const cells=new Map();
    const world={...size,getCell:(x,y)=>cells.get(cellKey(wrap(x,size.width),wrap(y,size.height)))};
    return {stats,cells,world,queue:[]};
  });
  let x=random(area.x0,area.x1),y=random(area.y0,area.y1);
  const due=rates.map((v,i)=>duration(i));
  for(let now=0;now<=3*3600;now+=5) {
    // The walk approximates the resident's locality, not its whole state machine.
    x=clamp(area.x0,x+random(-4,4),area.x1); y=clamp(area.y0,y+random(-4,4),area.y1);
    const i=due.findIndex(t=>now>=t),show=now>=1800 && now%60===0;
    if(i<0 && !show) continue;
    const sticker=i>=0 && i<motifs.length;
    const [dx,dy]=[[4,1],[-1,4],[-4,-1],[1,-4]][random(0,3)];
    if (i>=0) due[i]=now+duration(i);
    for(const {stats:s,cells,world,queue} of runs) {
      while (queue.length && queue[0].at+EXPIRY_AGE_MS<=now*1000) {
        const c=queue.shift(),k=cellKey(c.x,c.y);
        if (cells.get(k)===c) cells.delete(k);
      }
      if(sticker) s.offers++;
      if(i>=0 && !(sticker && (s.rx===Infinity || s.rx && occupiedPatch(world,{x,y},s.rx,s.ry)))) {
        if (sticker) s.allowed++; else s.prose++;
        const text=sticker?motifs[i]:'먼 곳의 바람';
        const line=writePlan(text,x+dx,y+dy,world).cells;
        let next=true;
        for (const c of line) {
          c.at=now*1000;
          if(c.width) {
            c.first=sticker && next && !!c.text.trim();
            c.textLine=!sticker && c===line[0];
            next=!c.text.trim();
          }
          cells.set(cellKey(c.x,c.y),c);
          queue.push(c);
        }
      }
      if(show) for (const p of positions) {
        let count=0,prose=0;
        for (const c of cells.values()) {
          if(Math.abs(c.x-p.x)>21 || Math.abs(c.y-p.y)>15) continue;
          if(c.first) count++;
          if(c.textLine) prose++;
        }
        s.screens.push(count);
        if (prose>0) s.texts++;
      }
    }
  }
}
const rows=plans.map(s=>{
  const a=s.screens.sort((a,b)=>a-b),n=a.length;
  const percent=k=>+(100*k/n).toFixed(1);
  return {gap:s.rx===Infinity?'off':s.rx+'×'+s.ry,opportunities:s.offers,placed:s.allowed,
    prose:s.prose,samples:n,onePlus:percent(a.filter(x=>x>0).length),
    fourPlus:percent(a.filter(x=>x>=4).length),p95:a[Math.floor(.95*n)],anyLine:percent(s.texts)};
});
console.table(rows);
const chosen=rows[1];
assert.ok(chosen.fourPlus<rows[0].fourPlus/2);
assert.ok(chosen.onePlus>10);
assert.equal(chosen.prose,rows[0].prose);
