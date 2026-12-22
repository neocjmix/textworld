import { sampleLand } from './overview-raster.js';

self.onmessage=({data:world})=>{
  for(const preview of [true,false]) {
    const job=sampleLand(world,preview);
    job.fill();
    self.postMessage({field:job.field,preview},[job.field.buffer]);
  }
};
