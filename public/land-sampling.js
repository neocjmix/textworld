import { sampleLand } from './overview-raster.js';

// One chart at a time. Send nothing about the observer or the ink; a
// shoreline is determined entirely by the map's public dimensions.
export function projectLand({width,height,geography,projection},receive) {
  const chart={width,height,geography};
  if(projection===1 || projection===2)chart.projection=projection;
  const heavy=geography.length>=5 || geography.some(a=>a[2]>128 || a[3]>128);
  let cancelled=false,timer=0,worker=null,previewReady=false;
  function stopWorker() {
    if (worker) { worker.terminate();worker=null; }
    clearTimeout(timer);
  }
  function local() {
    stopWorker();
    if (cancelled) return;
    let preview=heavy && !previewReady, job=sampleLand(chart,preview);
    function sample() {
      if (cancelled) return;
      const start=performance.now();
      do {
        if(job.fill(preview?32:128)) {
          receive(job.field,preview);
          if(!preview || cancelled) return;
          preview=false;
          job=sampleLand(chart);
          break;
        }
      } while(performance.now()-start<3);
      timer=setTimeout(sample,10);
    }
    timer=setTimeout(sample,heavy?0:65);
  }
  if (heavy && typeof Worker!=='undefined') {
    try {
      const url=document.querySelector('meta[name="textworld-land-worker"]')?.content || '/land-worker.js';
      const current=worker=new Worker(url,{type:'module'});
      worker.onmessage=({data:{field,preview}})=>{
        if (cancelled || current!==worker) return;
        if (preview) previewReady=true; else stopWorker();
        receive(field,preview);
      };
      worker.onerror=event=>{
        event.preventDefault();
        if (current===worker) local();
      };
      timer=setTimeout(local,9000);
      worker.postMessage(chart);
    } catch { local(); }
  } else local();
  return ()=>{cancelled=true;stopWorker();};
}
