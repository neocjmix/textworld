// An accelerated demand schedule, not measured usage. Drive the production
// controller and SQLite publication path. Hold contents between interventions
// so automatic expiry does not confound geography. No public sockets or GPS.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { World } from '../server/world.js';
import { gpsToCell,occupiedCell,wrap } from '../shared/world.js';
import { chartCell,reproject } from '../shared/geography.js';
import { RegionalDensity,REGIONAL,district,districtCenter,districtArea } from '../server/regional-density.js';
import { reshapeRegion } from '../server/regional-resize.js';

const dir = process.env.SHOTS || 'artifacts';
const hour = 3600000;
let now=0;
const base={width:4096,height:2048};
const w=new World({...base,now:()=>now});
const ctrl=new RegionalDensity(w);
const local=district({x:3492,y:399}), abroad=district({x:2080,y:288});
const seoul=[37.5665,126.978], busan=[35.1796,129.0756];
const at=city=>gpsToCell(...city,w);
const gap = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const reader={x:1500,y:650}, origin={...reader};
const extra=k=>w.geography?.find(a=>district({x:a[0],y:a[1]})===k)?.[2]||0;
const path=[],snapshots=[],timings=[];
let checks=0, protection=0, sampled=0;
function row(label) {
  return {label,hours:now/hour,width:w.width,height:w.height,korea:extra(local),europe:extra(abroad),
    koreaArea:Math.round(districtArea(w,local)),europeArea:Math.round(districtArea(w,abroad)),
    distance:+gap(at(seoul),at(busan)).toFixed(2),koreanInk:ctrl.ink.bins.get(local)?.total||0,europeanInk:ctrl.ink.bins.get(abroad)?.total||0};
}
function mark(label) { snapshots.push(row(label)); }
function write(who,x,y,text) {
  const result=w.applyWrite({author:who,id:who+':input:'+(w.seq+1),epoch:w.epoch,x,y,text});
  ctrl.ink.changed(result.cells);
}
function fill(k) {
  const {x,y}=districtCenter(k);
  for (let i=0;i<16;i++) for (let j=0;j<2;j++) {
    const p=chartCell(x-28+j*32+.5,y-26+3*i+.5,w);
    write(k+'-'+i%4,p.x,p.y,'가나다라마바사아자차카타파하');
  }
}
function withdraw(k) {
  const candidates=[...w.cells.values()].filter(c=>c.author.startsWith(k+'-') && c.text);
  while(candidates.length) {
    const {cells}=w.conditionalDelete({id:'retire:'+w.seq,epoch:w.epoch,candidates:candidates.splice(0,500)});
    ctrl.ink.changed(cells);
  }
}
async function sample() {
  const due=ctrl.observe(now);
  sampled++;
  if (!due) return;
  const start=performance.now();
  const cells=w.cells;
  const growth=await reshapeRegion(w,()=>[reader],ctrl,due);
  if (!growth.changed) {
    assert.ok(++protection<3,'could not preserve a sparse page');
    return;
  }
  timings.push(performance.now()-start);
  assert.deepEqual(reader,reproject(origin,base,w));
  for (const c of cells.values()) if (occupiedCell(c)) {
    const p=growth.mapping(c.x,c.y);
    const d=w.getCell(p.x,p.y);
    assert.equal(d?.text,c.text);
    assert.equal(d.version,c.version);
    assert.equal(d.width,c.width);
    assert.equal(d.author,c.author);
    if (d.width===0) assert.equal(d.leadX,wrap(d.x-1,w.width));
    checks++;
  }
  assert.equal(growth.lostTextCells,0);
  path.push([now/1000,extra(local),extra(abroad)]);
}
async function advance(hours) {
  while (now<hours*hour) {
    now+=REGIONAL.sampleMs;
    await sample();
  }
}
try {
  write('seam',4095,2047,'한글'); write('far',1300,630,'길이 남아 있나요?');
  mark('출발');
  fill(local);await sample();
  await advance(2/60); mark('잠깐의 밀집');
  assert.equal(extra(local),0);
  await advance(2);mark('한반도 성장');
  const peak=extra(local);
  assert.ok(peak>48);
  fill(abroad);await sample();
  await advance(4);mark('유럽 성장');
  assert.equal(extra(local),peak);
  assert.ok(extra(abroad)>48);
  assert.ok(snapshots.at(-1).distance >= snapshots.at(-2).distance-1);
  withdraw(local);await sample();
  await advance(27);mark('23시간 빈 한반도');
  assert.equal(extra(local),peak);
  fill(local);await sample();
  await advance(28);mark('다시 채움');
  assert.equal(ctrl.clocks.get(local).low,undefined);
  withdraw(local);await sample();
  await advance(52);mark('다시 비운 지 24시간');
  assert.equal(extra(local),peak);
  await advance(124);mark('유예 후 72시간');
  assert.ok(Math.abs(extra(local)-peak/2)<=3);
  const foreign=extra(abroad);
  await advance(544);mark('한반도만 원래 크기');
  assert.equal(extra(local),0);
  assert.equal(extra(abroad),foreign);
  withdraw(abroad);await sample();
  await advance(1080);mark('모두 원래 크기');
  assert.equal(extra(abroad),0);
  assert.deepEqual([w.width,w.height,reader],[4096,2048,origin]);
  assert.equal(w.getCell(4095,2047).text,'한');
  assert.equal(w.getCell(1300,630).text,'길');
  timings.sort((a,b)=>a-b);
  const result={days:now/(24*hour),sampled,changes:path.length,checks,protection,
    medianMs:+timings[Math.floor(timings.length*.5)].toFixed(2),p95Ms:+timings[Math.floor(timings.length*.95)].toFixed(2)};
  await mkdir(dir,{recursive:true});
  const schedule={result,snapshots,path};
  await writeFile(dir+'/regional.json',JSON.stringify(schedule,null,2)+'\n');
  if (process.argv.includes('--publish')) {
    // Keep machine-dependent execution time and live data out of the diagram.
    const {days,sampled,changes,checks}=result;
    await writeFile('public/field-timeline.js','// Rebuild with npm run experiment:regional -- --publish\nexport const run = '+
      JSON.stringify({days,sampled,changes,checks,snapshots,path})+';\n');
  }
  console.table(snapshots);
  console.log(result);
} finally { w.close(); }
