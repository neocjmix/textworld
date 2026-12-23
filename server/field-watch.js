// A live, opt-in view of the operator's test browser. This socket has no
// actor, subscription, camera control or route to the world. Only the
// external test runner has the publishing key. No frames go to disk.
import { createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';

export function fieldWatch(config,now=Date.now) {
  const [end,publish,watch]=String(config||'').split('.');
  const active=()=>Number.isSafeInteger(+end) && now()<+end;
  const digest=/^[a-f0-9]{64}$/;
  if(!active() || !digest.test(publish) || !digest.test(watch) || publish===watch)return null;
  const wss=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:128*1024});
  let feed,latest,summary,completed=false,last=0;
  const viewers=new Set();
  const send=(ws,x)=>{if(ws.readyState===1 && ws.bufferedAmount<192*1024)ws.send(x);};
  const announce=x=>{for(const ws of viewers)send(ws,x);};
  const status=()=>summary || JSON.stringify({state:completed?'end':'idle'});
  function connect(ws) {
    let auth=false;
    const timeout=setTimeout(()=>ws.terminate(),4500);
    ws.on('error',()=>ws.terminate());
    ws.on('close',()=>{
      clearTimeout(timeout);viewers.delete(ws);
      if(ws===feed) {
        feed=latest=summary=null;
        announce(status());
      }
    });
    ws.on('message',(data,binary)=>{
      if(!active())return ws.close(4001);
      if(!auth){
        if(binary || data.length!==64)return ws.close(4003);
        const digest=createHash('sha256').update(data).digest('hex');
        if(digest===publish && !feed && !completed){
          feed=ws;send(ws,'ready');
        }else if(digest===watch && viewers.size<8){
          viewers.add(ws);send(ws,status());
          if(latest)send(ws,latest);
        }else return ws.close(4003);
        clearTimeout(timeout);auth=true;return;
      }
      if(ws!==feed || completed)return ws.close(4003);
      if(binary) {
        if(!summary || data.length<4 || data.readUInt16BE(0)!==0xffd8 || data.readUInt16BE(data.length-2)!==0xffd9)return ws.close(4002);
        if(now()-last<50)return;
        last=now();latest=data;
        announce(data);
        return;
      }
      if(data.length>256)return ws.close(4002);
      let input;
      try{input=JSON.parse(data);}catch{return ws.close(4002);}
      const {state,index,total,x,y,op}=input||{};
      const range=(v,a,b)=>Number.isInteger(v) && v>=a && v<=b;
      if(state==='end'){
        latest=summary=null;completed=true;
        announce(status());return ws.close(1000);
      }
      if(state==='gesture' && ['tap','drag','hold','key','type'].includes(op)){
        if(!range(x,0,389)||!range(y,0,843))return ws.close(4002);
        announce(JSON.stringify({state,op,x,y}));return;
      }
      if(!['live','next','ready'].includes(state) || !range(total,1,64)||!range(index,1,total))return ws.close(4002);
      latest=null;
      summary=JSON.stringify({state,index,total});
      announce(summary);
    });
  }
  const heartbeat=setInterval(()=>{
    for(const ws of wss.clients){
      if(!active() || ws.missed)ws.terminate();
      else { ws.missed=true;ws.ping(); }
    }
    if(!active())clearInterval(heartbeat);
  },15000);
  heartbeat.unref();
  return {
    upgrade(req,socket,head) {
      if(!active() || wss.clients.size>=12)return socket.destroy();
      wss.handleUpgrade(req,socket,head,ws=>{
        ws.on('pong',()=>{ws.missed=false;});
        connect(ws);
      });
    },
    close(){clearInterval(heartbeat);for(const ws of wss.clients)ws.terminate();wss.close();}
  };
}
