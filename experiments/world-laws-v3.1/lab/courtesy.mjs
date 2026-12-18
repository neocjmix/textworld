// Stress beyond the cyclic slot model. No relocation and no reserved typing space.
// The random list of candidate positions is paired. Which one is empty can differ.
import {Ecology,V2,head,line} from './ecology.mjs';
import {selected} from './chosen.mjs';
import {random,pct,sumStats} from './traffic.mjs';
class Tracked extends Ecology {
  drop(g,why){g.lostTo=why;super.drop(g,why);}
}
function trial(cfg,people,seed,off,assist=false,spacing=false,follow=.6) {
  const d=random(seed),e=new Tracked(cfg),events=[],cursors=new Map(),social=random(seed^0xa105);
  for(let a=0;a<people;a++){
    let time=d()*3000;
    const actor={id:'u'+a};
    for(let t=0;t<10;t++) {
      const len=2+Math.floor(11*d()), typing=d()<.8;
      const positions=Array.from({length:d()<.8?12:1},()=>[off+Math.floor(d()*(33-2*len)),off+Math.floor(16*d())]);
      for(let i=0;i<len;i++){
        if(!i || typing)events.push({time,t,i,len,typing,actor,positions});
        time+=350+d()*1000;
      }
      time+=d()*2000;
    }
  }
  const r={n:0,whole:0,prior:0,direct:0,pressure:0,recommended:0,accepted:0};
  events.sort((a,b)=>a.time-b.time);
  for(const {t,i,len,typing,actor:a,positions} of events){
    if(!i){
      // User's unaided choice is identical to the irregular test. The *suggestion*
      // sees only existing cells, current cursors and fixed 16-column reading width.
      const habitual=positions.find(([x,y])=>{
        for(let k=0;k<2*len;k++)if(e.at(x+k,y))return false;
        return true;
      })??positions[0];
      let best=habitual;
      const draw=social();
      function suitable(x,y) {
        if(x<off || x>off+16 || y<off || y>off+15)return false;
        for(let j=0;j<16;j++) if(e.at(x+j,y)) return false;
        if(spacing)for(const [id,c] of cursors)
          if(id!==a.id && y===c.y && x<c.x+16 && c.x<x+16)return false;
        return true;
      }
      // The deliberate or unconstrained 20% never receives a suggestion.
      if(assist && positions.length>1 && !suitable(...habitual)){
        let nearest=Infinity, target;
        for(let y=off;y<off+16;y++)for(let x=off;x<=off+16;x++) {
          const distance=Math.abs(x-habitual[0])+3*Math.abs(y-habitual[1]);
          if(distance<nearest && suitable(x,y)){nearest=distance;target=[x,y];}
        }
        if(target){r.recommended++;if(draw<follow){best=target;r.accepted++;}}
      }
      [a.x,a.y]=best;
      a.next=[];
    }
    const {born}=e.commit(a.id,typing?[head(a.x+2*i,a.y)]:line(a.x,a.y,len));
    a.next.push(...born);
    cursors.set(a.id,{x:a.x+(typing?i+1:len)*2,y:a.y});
    if(!typing || i===len-1){
      if(t>=3){
        r.n++; r.whole+=+a.next.every(g=>e.has(g));
        if(a.last.every(g=>e.has(g)))r.prior++;
        else if(a.last.some(g=>g.lostTo==='overwrite'))r.direct++;
        else r.pressure++;
      }
      a.last=a.next;
    }
  }
  return r;
}
const out=[];
const seeds=[34711,121043,210619,394811,610193,726521,840807,971771];
for (const [mode,assist,spacing,follow] of [
 ['unaided',false,false,0],['gap60',true,false,.6],['cursor30',true,true,.3],
 ['cursor60',true,true,.6],['cursor100',true,true,1]
])for(const people of [2,6,12,16]){
  const r=sumStats(seeds.map((seed,i)=>trial(selected,people,seed,[0,7,-11,17][i%4],assist,spacing,follow)));
  out.push({mode,people,n:r.n,completePct:pct(r.whole,r.n),priorPct:pct(r.prior,r.n),
    withDirectLossPct:pct(r.direct,r.n),pressureOnlyPct:pct(r.pressure,r.n),
    offersAll:r.recommended,acceptedAll:r.accepted,startsAll:seeds.length*people*10});
}
console.log(JSON.stringify({seeds,out},null,2));