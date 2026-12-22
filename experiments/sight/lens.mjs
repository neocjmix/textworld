// Optional second pass. Both readings use the exact same image and model.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
export function read(executable,path,view,scratch) {
  const {separated,pitch,h}=view;
  delete view.separated;
  if(separated)writeFileSync(scratch,Buffer.from(separated.data,'base64'));
  const [page,extra]=execFileSync(executable,separated?[path,scratch]:[path],{encoding:'utf8',timeout:15000})
    .trim().split('\n').map(s=>JSON.parse(s));
  view.lines=page;
  if(extra){
    const {offsets,step}=separated;
    const height=step*offsets.length;
    view.letters=[];
    for(const row of extra) {
      const j=Math.floor((row.y+row.h/2)*offsets.length);
      const r={...row,y:(offsets[j]+pitch*.13)/h,h:pitch*.74/h};
      if(row.h*height>=pitch*.46 && row.h*height<=pitch*1.3 && r.w*view.w>13)view.letters.push(r);
    }
  }
  return view;
}
