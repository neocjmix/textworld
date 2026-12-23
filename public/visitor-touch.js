// Touch volumes are in the displayed frame, never in the overscanned
// texture. Test at pointerdown before the next hop changes the silhouette.
export function containsBody(body,x,y) {
  return body.some(b=>((x-b.x)/b.rx)**2+((y-b.y)/b.ry)**2<=1);
}
export function projectBody(mouth,x,y,k) {
  return (mouth.body||[]).map(p=>({x:x+k*p.x,y:y+k*p.y,rx:k*p.rx+7,ry:k*p.ry+7}));
}
