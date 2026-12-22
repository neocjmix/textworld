import { CHART,cellChart,geography } from '../shared/geography.js';
import { CITIES } from './place-points.js';
import { placeDrawing } from './place-art.js';
import { gpsToCell, wrap } from '../shared/world.js';
import { edgePosition, project, clearPaper } from './paper-projection.js';

export const CONTINENTS = [
  ['아시아', 39, 97, 0], ['유럽', 50, 15, 0], ['아프리카', 6, 20, 0],
  ['북아메리카', 43, -102, 0], ['남아메리카', -14, -59, 0], ['오세아니아', -24, 137, 0], ['남극', -80, 10, 0],
];
// Landmark points from Wikidata (CC0). The artist's city symbol represents
// the whole city until there is room to show the individual buildings.
const DETAILS = [
  ['경복궁', 37.57988, 126.9768, 4, 'hall', '서울'], // Q482485
  ['남산서울타워', 37.55122, 126.98828, 4, 'namsan', '서울'], // Q69134
  ['롯데월드타워', 37.5125, 127.1025, 4, 'spire', '서울'], // Q494895
  ['광안대교', 35.14633, 129.12864, 4, 'bridge', '부산'], // Q485443
  ['첨성대', 35.83472, 129.219, 4, 'stars', '경주'], // Q562765
  ['수원화성', 37.28073, 127.01020, 4, 'wall', '수원'], // Q482423
  ['한라산', 33.3667, 126.5333, 4, 'island', '제주'], // Q5642786
  ['인천대교', 37.413889, 126.566667, 4, 'cables', '인천'], // Q483949
  ['보통문', 39.027222, 125.741667, 4, 'gate', '평양'], // Q717009
  ['한빛탑', 36.376658, 127.388047, 4, 'hanbit', '대전'], // Q16100566
  ['경포대', 37.795000, 128.894389, 4, 'pavilion', '강릉'], // Q12583922
  ['울산바위', 38.195743, 128.471397, 4, 'crags', '설악산'], // Q56063386
  ['남이섬', 37.791667, 127.525556, 4, 'poplars', '춘천'], // Q27308542
  ['83타워', 35.853389, 128.566444, 4, 'tower83', '대구'], // Q2472610
  ['간절곶', 35.359700, 129.361611, 4, 'cape', '울산'], // Q10855091
  ['전동성당', 35.810000, 127.150000, 4, 'brick', '전주'], // Q2942222
  ['무등산', 35.134167, 126.988889, 4, 'columns', '광주'], // Q6931712
  ['갓바위', 34.791931, 126.425714, 4, 'rocks', '목포'], // Q5526958
  ['오동도', 34.744890, 127.766111, 4, 'wooded', '여수'], // Q16181364
  ['에펠탑', 48.8583, 2.29448, 4, 'lattice', '파리'], // Q243
  ['만리장성', 40.4314, 116.5644, 4, 'wall', '베이징'], // Q12501
  ['자유의 여신상', 40.6892, -74.0444, 4, 'torch', '뉴욕'], // Q9202
];
const symbols = {
  서울: 'namsan', 부산: 'bridge', 대전: 'hanbit', 인천: 'cables', 광주: 'columns', 경주: 'pagoda', 강릉: 'pavilion',
  평양: 'gate', 전주: 'brick', 수원: 'wall', 대구: 'tower83', 제주: 'island', 포항: 'port', 원산: 'port',
  속초: 'crags', 목포: 'rocks', 여수: 'wooded', 춘천: 'poplars', 울산: 'cape',
  파리: 'lattice', 런던: 'clock', 도쿄: 'lattice', 오사카: 'roof', 시드니: 'sails', 카이로: 'pyramids',
  뉴욕: 'skyline', 홍콩: 'skyline', 싱가포르: 'skyline', 베이징: 'roof', 상하이: 'spire',
  샌프란시스코: 'bridge', 두바이: 'spire', 방콕: 'pagoda', 타이베이: 'spire',
};
const latitudeScale = (latitude, longitude, world) => {
  // Tile area per square degree. Counting only the projected east and
  // south components confuses shear with more room for a landmark.
  const r=latitude*Math.PI/180;
  const base=(CHART.width/360)*(CHART.height*Math.PI/360)*Math.cos(r);
  const density=geography(world).area((longitude+180)*CHART.width/360,(1-Math.sin(r))*CHART.height/2);
  return Math.sqrt(base*density);
};
const gap = (a, b, span) => Math.min(Math.abs(a - b), span - Math.abs(a - b));

// Tier selection uses local tiles per degree, not a global zoom level. A small
// cluster of cities cannot squeeze out a whole country's capital on a pan.
const cachedAtlas = new WeakMap(), detailsByAtlas=new WeakMap(), townsByAtlas=new WeakMap();
export function atlas(world) {
  const cached=cachedAtlas.get(world);
  if (cached && cached.width===world.width && cached.height===world.height && cached.areas===world.geography && cached.projection===world.projection) return cached.list;
  const towns=[], list = [], points = world.width < 720 ? CONTINENTS : [...CITIES, ...DETAILS];
  for (const [label, lat, lon, tier, art] of points) {
    const scale = latitudeScale(lat, lon, world);
    if (scale < [0, 0, 7, 7, 24][tier]) continue;
    const at = gpsToCell(lat, lon, world);
    const point={ ...at, label, tier, art: art || symbols[label] || (tier === 1 ? 'skyline' : tier === 0 ? 'ridge' : 'river') };
    if (tier>0 && tier<4) towns.push(point);
    if (tier===3 && scale<16) continue;
    const radius = tier === 4 ? 76 : 148;
    if (list.some(p => (gap(p.x, at.x, world.width) * 9) ** 2 + (gap(p.y, at.y, world.height) * 26) ** 2 < radius ** 2)) continue;
    list.push(point);
  }
  // Thinning a distant caption must not change the name of the town
  // under a traveller's hand. Never mistake a building for a town.
  townsByAtlas.set(list,towns);
  // Some buildings still share a single city cell. Keep their true address
  // even while the atlas lacks the space to label them individually.
  detailsByAtlas.set(list,world.width<720?[]:DETAILS.map(([label,lat,lon,tier,art,district])=>({
    ...gpsToCell(lat,lon,world),label,tier,art,district,scale:latitudeScale(lat,lon,world)
  })));
  cachedAtlas.set(world,{width:world.width,height:world.height,areas:world.geography,projection:world.projection,list});
  return list;
}

const largeCities=new Set('서울 도쿄 베이징 타이베이 싱가포르 방콕 델리 두바이 런던 파리 로마 모스크바 카이로 나이로비 케이프타운 시드니 뉴욕 멕시코시티 로스앤젤레스 토론토 상파울루 부에노스아이레스'.split(' '));
export function orientation(world) {
  const list=atlas(world);
  const chart=townsByAtlas.get(list).map(p=>({...cellChart(p.x,p.y,world),label:p.label}));
  const continents=CONTINENTS.map(([label,lat,lon])=>({label,...gpsToCell(lat,lon,world)}));
  return {continents, cities:list.filter(c=>largeCities.has(c.label)), nearby(cursor) {
    const under=localTown(list,cursor,world);
    if (under) return under.label;
    const q=cellChart(cursor.x,cursor.y,world);
    let name='',best=12;
    for (const p of chart) {
      const d=Math.hypot(gap(q.x,p.x,CHART.width),gap(q.y,p.y,CHART.height));
      if (d<best) { name=p.label+(d>3?' 근처':''); best=d; }
    }
    return name;
  }};
}

// A thinned town may identify itself at the hand. Keep the current name
// beyond the entry radius. The overview can still ask for a fresh reading.
function localTown(list,cursor,world,held,enter=30) {
  if (!cursor) return;
  let best=enter, choice;
  for (const p of townsByAtlas.get(list) || []) {
    const dx=gap(p.x,cursor.x,world.width);
    if (dx>6) continue;
    const distance=Math.hypot(dx*9,gap(p.y,cursor.y,world.height)*26);
    const rank=distance-(held===p?54-enter:0);
    if (distance<.01) return p;
    if (rank<best) { choice=p; best=rank; }
  }
  return choice;
}

const blocked = (p, boxes, rx, ry) => boxes.some(box => p.x + rx > box.left && p.x - rx < box.right && p.y + ry > box.top && p.y - ry < box.bottom);
const footprint = ({ x, y }, rx, ry) => ({ left: x - rx, right: x + rx, top: y - ry, bottom: y + ry });

// Each drawing and its caption share one anchor. The map clips at the
// viewport just like text. Passing hands never enter this calculation.
function fixedRoom(p, large) {
  const rx=Math.min(58,Math.max(large?43:29,(p.title || p.label).length*5.9+6));
  const ry=large?47:33, dy=-ry-16;
  const center={x:p.x,y:p.y+dy};
  return {dx:0,dy,large,center,rx,ry,box:footprint(center,rx,ry)};
}

function closeDetail(list,{world,zoom,cell},cursor,town,held) {
  if (!cursor || zoom<1.28) return;
  let best, rank=108;
  for (const p of detailsByAtlas.get(list) || []) {
    const keeping=p===held;
    if (zoom<(keeping?1.28:1.4) || p.scale*zoom<(keeping?16:17.5)) continue;
    const d=Math.hypot(gap(p.x,cursor.x,world.width)*cell.width,gap(p.y,cursor.y,world.height)*cell.height);
    if (d<.01) return p;
    if (town && p.district!==town.label) continue;
    const cost=d-(keeping?32:0);
    if (cost<rank) { rank=cost;best=p; }
  }
  return best;
}

// Hysteresis is local to this view. Preserve just the previous choices,
// never screen coordinates, so dragging and torus wraps need no animation.
export function placeLayout(atlas, state, people, holes, previous=[]) {
  const { world, camera, size, cell, scenery, zoom } = state;
  if (size.width < 190 || size.height < 155) return [];
  const prior=new Map(previous.map(p=>[p.point,p]));
  const focus=previous.find(p=>p.focus);
  // A one-pixel drag can cross the writing caret's rounding boundary.
  // Measure selection on the continuous paper, independently of that cell.
  const cx=wrap(camera.x+size.width/(2*cell.width),world.width);
  const gaze=state.placeAnchorY==null ? state.cursor : {
    x:wrap(cx-.5,world.width),
    y:wrap(camera.y+state.placeAnchorY/cell.height-.5,world.height)
  };
  const town=zoom>=(focus?.town ? .82 : .9) && localTown(atlas,gaze,world,focus?.town,21);
  const detail=closeDetail(atlas,state,gaze,town,focus?.title && focus.point);
  const featured=detail || town;
  const near=[], out=[];
  const limit=Math.min(760,size.height*.9);
  const keep=48, fringe=32;
  function add(point) {
    if (gap(point.x,cx,world.width)*cell.width>size.width/2+limit+keep+cell.width) return;
    const last=prior.get(point);
    const q=project(point,world,camera,cell,size);
    const beyond=Math.hypot(Math.max(0,Math.abs(q.dx)-size.width/2),Math.max(0,Math.abs(q.dy)-size.height/2));
    if (beyond>limit+(last?keep:0)) return;
    const p={...point,point,col:point.x,row:point.y,...q,beyond,dist:Math.hypot(q.dx,q.dy)};
    if (point===featured) {
      p.focus=true;
      p.town=town;
      if (detail) p.title=detail.district+' · '+detail.label;
    }
    // Let the last sliver of the actual illustration scroll away. Another
    // row of travel separates leaving the sheet from entering it again.
    const room=fixedRoom(p,!!p.title && size.height>=(last?.room?.large?440:470));
    const pad=last?.inside?fringe:0;
    p.inside=q.inside || (room.box.right>=-pad && room.box.left<=size.width+pad &&
      p.y>=-pad && room.box.top<=size.height+pad);
    if (p.inside) {
      p.room=room;
      near.push(p);
    } else out.push(p);
  }
  if (featured && !atlas.includes(featured)) add(featured);
  for (const point of atlas) {
    if (detail && (point.label===detail.label || point.label===detail.district)) continue;
    add(point);
  }
  const sceneryBoxes=[];
  if (scenery) for (const item of scenery) {
    if (item.ground || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const q=project({x:item.x/9-.5,y:item.y/26-.5},world,camera,cell,size);
    const reach=item.members?42:22;
    sceneryBoxes.push(footprint({x:q.x,y:q.y-17*zoom},reach*zoom,25*zoom));
  }
  const result=[], boxes=[];
  const paper={...state,cursor:null};
  const cost=p=>(p.inside?p.dist:p.beyond)-(prior.get(p.point)?.inside===p.inside?keep:0);
  const order=(a,b)=>cost(a)-cost(b) || a.dist-b.dist || a.tier-b.tier;
  const short=size.height<(previous.filter(p=>p.inside).length>=3?440:470);
  for (const p of near.sort((a,b)=>Number(!!b.focus)-Number(!!a.focus) || order(a,b))) {
    const {center,rx,ry}=p.room;
    const margin=prior.get(p.point)?.inside?0:8;
    if (result.length>=(short?2:3) || blocked(p,boxes,6+margin,6+margin) ||
        blocked(center,boxes,rx+margin,ry+margin)) {
      // A clipped drawing might not win a spot. Its name can stay on the
      // rim until the pin actually enters, even if only the roof would fit.
      if (p.beyond>(prior.get(p.point)?.inside===false?0:fringe)) {
        p.inside=false;
        p.room=undefined;
        out.push(p);
      }
      continue;
    }
    // Ink and roofs can mute an illustration, but cannot move or resize it.
    const fade=prior.get(p.point)?.room?.dim?5:0;
    p.room.dim=!clearPaper(center,rx+fade,ry+fade,paper) || blocked(center,sceneryBoxes,rx+fade,ry+fade);
    p.pin=clearPaper(p,6,6,paper) && !blocked(p,sceneryBoxes,5,5);
    boxes.push(p.room.box,footprint(p,9,9));
    result.push(p);
  }
  const reserved=[...holes,...(state.labels||[]),...people.map(p=>p.box || footprint(p,28,21))];
  const edge=[], maxEdges=short || people.length>=3?1:2;
  for (const p of out.sort(order)) {
    const held=prior.get(p.point)?.inside===false;
    if (!held && p.beyond<fringe) continue;
    const rx=Math.min(62,Math.max(23,p.label.length*5.4+12));
    const rim=edgePosition(p,size,holes,rx+6,18);
    const pad=held?0:5;
    // A word passing the rim has priority. Wait for at least a row of
    // space before showing the name again, even at full magnification.
    const mx=held?0:Math.max(16,cell.width), my=held?0:Math.max(28,cell.height);
    if (!rim || !clearPaper(rim,rx+mx,10+my,paper) || blocked(rim,sceneryBoxes,rx+mx,12+my) ||
        blocked(rim,boxes,rx+mx,16+my) || blocked(rim,reserved,rx+pad,16+pad) ||
        edge.some(e=>Math.cos(e.angle-rim.angle)>(held ? .84 : .72))) continue;
    edge.push({...p,...rim});
    reserved.push(footprint(rim,rx+12,24));
    if (edge.length===maxEdges) break;
  }
  return [...result,...edge];
}

export function createPlaces(host) {
  let list, shown = [];
  const active = new Map();
  return {
    draw(state, people, holes) {
      const next=atlas(state.world);
      if (list!==next) { list=next; shown=[]; }
      shown = placeLayout(list,state,people,holes,shown);
      const used = new Set();
      for (const p of shown) {
        const key = (p.title || p.label) + ':' + p.col + ',' + p.row;
        used.add(key);
        let node = active.get(key);
        if (!node) {
          node = document.createElement('div'); node.className = 'place';
          const label = document.createElement('span'), name = document.createElement('small');
          name.textContent = p.title || p.label;
          label.append(placeDrawing(p.art), name);
          node.append(document.createElement('i'), label);
          active.set(key, node); host.prepend(node);
        }
        node.style.transform = 'translate3d(' + p.x.toFixed(2) + 'px,' + p.y.toFixed(2) + 'px,0)';
        node.classList.toggle('rim', !p.inside);
        node.classList.toggle('muted', !!p.room?.dim);
        node.classList.toggle('detail', !!p.room?.large);
        node.firstChild.hidden = p.inside && !p.pin;
        if (p.inside) {
          node.firstChild.style.transform = '';
          node.lastChild.style.transform = 'translate(-50%,-50%) translateY(' + p.room.dy + 'px)';
        } else {
          const radius = Math.min(Math.min(54, p.label.length * 5.4 + 3) / Math.abs(Math.cos(p.angle)), 8 / Math.abs(Math.sin(p.angle)));
          node.firstChild.style.transform = 'rotate(' + p.angle + 'rad) translateX(' + (radius + 2).toFixed(1) + 'px)';
          node.lastChild.style.transform = 'translate(-50%,-50%)';
        }
      }
      for (const [key, node] of active) if (!used.has(key)) { node.remove(); active.delete(key); }
    },
    clear() { for (const node of active.values()) node.remove(); active.clear(); shown = []; },
    inspect: () => shown.map(({label, col, row, x, y, inside}) =>
      ({ label, col, row, x, y, inside, mode: inside ? 'drawing' : 'rim' })),
  };
}
