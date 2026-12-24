// The map sends a smaller, on-glass rectangle than its subscription. Rendering
// is lazy: ordinary readers download no sculpture or shader until a visit.
import { cellKey, wrap } from '../shared/world.js';
import { touchesHiddenInk } from './local-world.js';

const LAST='literally-last-visit';
// Consume the GM launch once in this tab. Nothing travels in a shared link.
let access;
try {
  access=JSON.parse(sessionStorage.getItem('literally-practice'));
  sessionStorage.removeItem('literally-practice');
} catch { access=null; }
const practice=typeof access?.ticket==='string';
const pinned=practice?access.pinned:null;
const once=practice && access.once===true;
const keyOf=c=>cellKey(c.x,c.y);
const inRect=(c,rect,world)=>wrap(c.x-rect.x,world.width)+(c.width||1)<=rect.cols &&
  wrap(c.y-rect.y,world.height)<rect.rows;
const direction=(c,clipped=false)=>({x:c.x+((c.width||1)-1)/2,y:c.y,clipped});
export function createVisitors({send,read,invalidate,offerHeart,repaint}) {
  let reported='',lastReport=0,lastSeen=0,stage,loading,id,scene,check,frame,seen=false,shut=false;
  let spent=false,pauseUntil=0;
  let nearby=[],trail;
  function clearBearings() {
    if (nearby.length) {nearby=[];repaint();}
    if (once && trail) spent=true;
    trail=null;
  }
  let hidden=new Map(),taken=[],eating=[];
  function mask() {
    const next=new Map([...taken,...eating].filter(c=>!c.sample).map(c=>[keyOf(c),c.version]));
    if (next.size===hidden.size && [...next].every(([k,v])=>hidden.get(k)===v)) return;
    hidden=next;
    invalidate();
  }
  function stop(away=false) {
    if (frame) cancelAnimationFrame(frame);
    if (id) { offerHeart(); repaint(); }
    if (once && seen) {
      if (away) trail=id;
      else spent=true;
    }
    id=scene=frame=check=null;seen=false;taken=[];eating=[];
    stage?.hide();mask();
  }
  function fail(error) {
    shut=true;
    console.warn('Map visitor unavailable',error);
    stop();report();
  }
  function glass(s) {
    if (shut || spent || performance.now()<pauseUntil || !s.ready || !s.world || document.hidden || (!practice && !id && s.idle>30000)) return null;
    const {world,camera,cell,size}=s;
    // Exclude the controls, the visual keyboard and the overscan used for art.
    const margin=Math.min(66,size.height*.19);
    const x=Math.ceil(camera.x+14/cell.width), y=Math.ceil(camera.y+margin/cell.height);
    const cols=Math.min(world.width,Math.floor(camera.x+(size.width-14)/cell.width)-x);
    const rows=Math.min(world.height,Math.floor(camera.y+(size.height-margin)/cell.height)-y);
    if (cols<6 || rows<3) return null;
    return {x:wrap(x,world.width),y:wrap(y,world.height),cols,rows};
  }
  function report(force=false) {
    const s=read(),rect=glass(s);
    if (!rect) {
      if (reported && s.world) send({type:'sight',epoch:s.world.epoch,rect:null});
      reported='';
      if (id) stop();
      clearBearings();
      return;
    }
    const signature=[s.world.epoch,rect.x,rect.y,rect.cols,rect.rows,s.writing].join(':');
    const now=performance.now();
    if (!force && reported && now-lastReport<(signature===reported?2400:180)) return;
    try { lastSeen=Math.max(lastSeen,Number(localStorage.getItem(LAST))||0); } catch {}
    if (send({type:'sight',epoch:s.world.epoch,rect,practice,pinned,once,ticket:access?.ticket,writing:s.writing,
      ...(lastSeen?{since:Math.max(0,Date.now()-lastSeen)}:{})})) {
      reported=signature;lastReport=now;
    }
  }
  function witness(extra) {
    return send({type:'witness',id,epoch:read().world.epoch,...extra});
  }
  // The viewport rectangle alone cannot exclude a floating toolbar, an
  // expanded menu or another interactive surface on top of the mouth.
  function unobstructed(s,tip,targets) {
    const {left,top}=s.canvas.getBoundingClientRect();
    const clear=p=>document.elementFromPoint(left+p.x,top+p.y)===s.canvas;
    return clear(tip) && targets.every(c=>clear(s.project(c.x,c.y)) &&
      (c.width!==2 || clear(s.project(c.x+1,c.y))));
  }
  function markSeen() {
    seen=witness({seen:true});
    if (!practice && seen) {
      lastSeen=Date.now();
      try { localStorage.setItem(LAST,String(lastSeen)); } catch {}
    }
  }
  function draw(now) {
    frame=null;
    const s=read(),rect=glass(s);
    if (!scene || !rect || s.world.epoch!==scene.epoch) {report(true);stop();return;}
    const valid=c=>{
      const cell=s.cells.get(keyOf(c));
      if (c.sample) return !cell && !s.cells.has(cellKey(wrap(c.x+1,s.world.width),c.y));
      if (!cell || cell.version!==c.version || cell.width!==c.width) return false;
      if (c.width===1) return true;
      const tail=s.cells.get(cellKey(wrap(c.x+1,s.world.width),c.y));
      return tail?.width===0 && tail.leadX===c.x && tail.version===c.version;
    };
    const inside=c=>inRect(c,rect,s.world);
    try {
      const dt=Math.max(0,now-scene.received);
      const result=stage.paint(scene,s,dt,valid);
      if (result.lifted!==!!eating.length) {eating=result.lifted?scene.targets:[];mask();}
      const shown=scene.shown=result.visible && inside(scene.to);
      if (!seen && shown && scene.elapsed+dt>=680 && scene.phase!=='leave' && scene.phase!=='escape') {
        markSeen();
      }
      const visible=shown && scene.targets.every(c=>inside(c)&&valid(c));
      if (check || scene.sent) {
        const clear=seen && visible && result.close && !s.writingHere(scene.targets) &&
          unobstructed(s,result.tip,scene.targets);
        if (scene.sent && !clear) {
          witness({withdraw:scene.sent});
          scene.sent=null;
        } else if (check && clear && scene.presented) {
          report(true);
          if (id && witness({check})) {scene.sent=check;check=null;}
        }
        scene.presented=clear;
      }
      if (!inside(scene.to)) report();
    } catch (error) {fail(error);return;}
    if (id) frame=requestAnimationFrame(draw);
  }
  function receive(msg) {
    if (msg.phase==='gone' || msg.phase==='away') {
      if (msg.id===id) stop(msg.phase==='away');
      if (msg.id===trail && msg.phase==='gone') clearBearings();
      return;
    }
    const s=read();
    if (msg.epoch!==s.world?.epoch || !glass(s)) {report(true);return;}
    if (msg.type==='visitor-bearings') {
      nearby=msg.points;repaint();
      return;
    }
    if (msg.phase==='prepare') {
      if (msg.preview!==practice || msg.id===id) return;
      stop();id=msg.id;trail=null;
      loading??=import('./visitor-stage.js').then(m=>m.createStage());
      loading.then(value=>{
        if (id!==msg.id) return;
        stage=value;stage.prepare(msg.kind,read());
        report(true);
        if (id===msg.id) witness({ready:true});
      }).catch(fail);
      return;
    }
    if (msg.id!==id || !stage) return;
    if (msg.phase==='check') {
      if (scene?.phase==='seek' && msg.step===scene.step) check=msg.check;
      return;
    }
    if (msg.phase==='ate') {
      if (msg.step!==scene?.step) return;
      taken.push(...msg.targets);mask();
      stage.swallow(msg.targets[0],s,msg.step);
      return;
    }
    if (msg.missing) taken=msg.missing;
    if (msg.phase==='leave'||msg.phase==='escape') offerHeart();
    if (msg.phase==='shock'||msg.phase==='escape') stage.hit(msg);
    scene={...msg,received:performance.now()};
    check=null;eating=[];mask();
    if (!frame) frame=requestAnimationFrame(draw);
  }
  setInterval(()=>report(),500);
  document.addEventListener('visibilitychange',()=>report(true));
  addEventListener('pagehide',()=>{if (reported) send({type:'sight',epoch:read().world.epoch,rect:null});reported='';stop();clearBearings();});
  return {
    endPractice(){shut=true;stop();clearBearings();},
    receive,report,reset(){reported='';stop();clearBearings();},
    bearings() {
      let points=nearby;
      if (points.length) {
        const s=read(),rect=glass(s);
        if (!rect) return [];
        // The renderer excludes a rim around the controls. Keep pointing
        // until the whole target enters that smaller rectangle, too.
        points=points.map(c=>direction(c,!inRect(c,rect,s.world)));
        if (!id && performance.now()-lastReport>=180) report();
      }
      // Keep the heading in the very first frame of a pan, even before
      // a new sight rectangle has reached the director.
      if (!seen || !scene || ['leave','escape'].includes(scene.phase)) return points;
      return [...points,direction(scene.to)];
    },
    heartTarget() {
      if (!scene || scene.phase==='leave' || scene.phase==='escape') return;
      // Refresh the server's rectangle before a shot during a pan.
      report(true);
      if (!scene) return;
      const s=read(),rect=glass(s);
      if (!rect || !inRect(scene.to,rect,s.world)) return;
      // An early shot at a visible emerging visitor is itself a sighting.
      if (!seen && scene.shown) markSeen();
      return seen ? id : undefined;
    },
    outline(){return seen && stage?stage.outline():[];},
    touch(event) {
      if(!id || !seen || !stage || !scene)return null;
      const s=read();
      if(!s.ready || document.hidden)return null;
      const r=s.canvas.getBoundingClientRect();
      return stage.pick(event.clientX-r.left,event.clientY-r.top) ? id : null;
    },
    tap(touch) {
      if(!seen || touch!==id || !scene || ['escape','leave'].includes(scene.phase))return;
      if(read().ready && !document.hidden)offerHeart(id);
    },
    revealBeforeEdit(operation) {
      if (!practice || !operation || !hidden.size) return false;
      const {world,cells}=read();
      if (!touchesHiddenInk(cells,operation,world,hidden)) return false;
      // Rehearsal ink is still real. Reveal it before allowing the person
      // to decide whether to repeat a write, erase or IME replacement.
      pauseUntil=performance.now()+6500;
      report(true);
      return true;
    },
    hidden(cell){return hidden.size && hidden.get(keyOf(cell))===cell.version;},
    scenery(cells) {
      if (!practice || !taken.length) return cells;
      const copy=new Map(cells);
      for (const c of taken) if (!c.sample && copy.get(keyOf(c))?.version===c.version) {
        copy.delete(keyOf(c));
        if (c.width===2) copy.delete(cellKey(wrap(c.x+1,read().world.width),c.y));
      }
      return copy;
    }
  };
}
