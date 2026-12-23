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
const cachedAtlas = new WeakMap(), closeByAtlas=new WeakMap(), townsByAtlas=new WeakMap();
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
    if (fitsLayer(list,point,world,.6)) list.push(point);
  }
  // Thinning a distant caption must not change the name of the town
  // under a traveller's hand. Never mistake a building for a town.
  townsByAtlas.set(list,towns);
  // Each layer owns its selection for the lifetime of the geography.
  // Reserve space on the torus, including across its coordinate seams.
  if (world.width>=720) {
    const close=[], districts=new Set();
    for (const [label,lat,lon,tier,art,district] of DETAILS) {
      if (latitudeScale(lat,lon,world)*2<17.5) continue;
      const point={...gpsToCell(lat,lon,world),label,tier,art,title:district+' · '+label};
      if (!fitsLayer(close,point,world,DETAIL_EXIT)) continue;
      close.push(point);
      districts.add(district);
    }
    for (const point of list) {
      if (!districts.has(point.label) && point.tier!==4 && fitsLayer(close,point,world,DETAIL_EXIT))
        close.push(point);
    }
    closeByAtlas.set(list,close);
  }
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

// Only the overview's location readout follows the visitor.
function localTown(list,cursor,world) {
  let best=30, choice;
  for (const p of townsByAtlas.get(list)) {
    const dx=gap(p.x,cursor.x,world.width);
    if (dx>3) continue;
    const distance=Math.hypot(dx*9,gap(p.y,cursor.y,world.height)*26);
    if (distance<best) { choice=p; best=distance; }
  }
  return choice;
}

const DETAIL_EXIT=1.28;
const closeZoom=(zoom,held)=>zoom>=(held?DETAIL_EXIT:1.4);
function textRadius(p) {
  let width=6;
  for (const c of p.title || p.label) width+=/[ ·]/.test(c)?5:/[0-9]/.test(c)?8:12;
  return Math.min(58,Math.max(29,width/2));
}

// Plan at the smallest scale of each layer. Text stays the same size and
// landmark art grows with the cell. A pan cannot change a spacing decision.
function fitsLayer(points,point,world,scale) {
  const rx=textRadius(point);
  return !points.some(other=>{
    const dx=gap(point.x,other.x,world.width)*9*scale;
    if (dx>=rx+60) return false;
    const dy=gap(point.y,other.y,world.height)*26*scale;
    return (dx<35 && dy<88) || (dy<66 && dx<rx+textRadius(other)+2);
  });
}

const blocked = (p, boxes, rx, ry) => boxes.some(box => p.x + rx > box.left && p.x - rx < box.right && p.y + ry > box.top && p.y - ry < box.bottom);
const footprint = ({ x, y }, rx, ry) => ({ left: x - rx, right: x + rx, top: y - ry, bottom: y + ry });

// Each drawing and its caption share one anchor. The map clips at the
// viewport just like text. Passing hands never enter this calculation.
function fixedRoom(p,large,zoom) {
  const rx=Math.max(textRadius(p),large?20.5*zoom+2:29);
  const ry=large?19*zoom+9:33, dy=-ry-16;
  const center={x:p.x,y:p.y+dy};
  return {dx:0,dy,large,center,rx,ry,box:footprint(center,rx,ry)};
}

// Project the whole selected layer. Only the offscreen bearings compete
// for space on the rim. A drawing leaving the glass gets a 32px buffer.
export function placeLayout(atlas,state,people,holes,previous=[],
    detailed=closeZoom(state.zoom,previous[0]?.detailed)) {
  const {world,camera,size,cell,scenery,zoom}=state;
  if (size.width<190 || size.height<155) return [];
  const prior=new Map(previous.map(p=>[p.point,p]));
  const cx=wrap(camera.x+size.width/(2*cell.width),world.width);
  const layer=detailed && closeByAtlas.get(atlas) || atlas;
  const near=[], out=[];
  const limit=Math.min(760,size.height*.9);
  const keep=48, fringe=32;
  function add(point) {
    if (gap(point.x,cx,world.width)*cell.width>size.width/2+limit+keep+cell.width) return;
    const last=prior.get(point);
    const q=project(point,world,camera,cell,size);
    const beyond=Math.hypot(Math.max(0,Math.abs(q.dx)-size.width/2),Math.max(0,Math.abs(q.dy)-size.height/2));
    if (beyond>limit+(last?keep:0)) return;
    const p={...point,point,col:point.x,row:point.y,...q,beyond,detailed};
    const room=fixedRoom(p,!!p.title && size.height>=(last?.room?.large?440:470),zoom);
    const pad=last?.inside?fringe:0;
    p.inside=q.inside || (room.box.right>=-pad && room.box.left<=size.width+pad &&
      p.y>=-pad && room.box.top<=size.height+pad);
    if (p.inside) {
      p.room=room;
      near.push(p);
    } else out.push(p);
  }
  for (const point of layer) add(point);
  const sceneryBoxes=[];
  if (scenery) for (const item of scenery) {
    if (item.ground || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const q=project({x:item.x/9-.5,y:item.y/26-.5},world,camera,cell,size);
    const reach=item.members?42:22;
    sceneryBoxes.push(footprint({x:q.x,y:q.y-17*zoom},reach*zoom,25*zoom));
  }
  const boxes=[];
  const paper={...state,cursor:null};
  for (const p of near) {
    const {center,rx,ry}=p.room;
    // Ink and roofs can mute an illustration, but cannot move or resize it.
    const fade=prior.get(p.point)?.room?.dim?5:0;
    p.room.dim=!clearPaper(center,rx+fade,ry+fade,paper) || blocked(center,sceneryBoxes,rx+fade,ry+fade);
    p.pin=clearPaper(p,6,6,paper) && !blocked(p,sceneryBoxes,5,5);
    boxes.push(p.room.box,footprint(p,9,9));
  }
  const reserved=[...holes,...(state.labels||[]),...people.map(p=>p.box || footprint(p,28,21))];
  const edge=[], maxEdges=size.height<470 || people.length>=3?1:2;
  const cost=p=>p.beyond-(prior.get(p.point)?.inside===false?keep:0);
  const order=(a,b)=>cost(a)-cost(b) || Math.hypot(a.dx,a.dy)-Math.hypot(b.dx,b.dy) || a.tier-b.tier;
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
  return [...near,...edge];
}

export function createPlaces(host) {
  let list, shown = [], detailed=false;
  const active = new Map();
  return {
    draw(state, people, holes) {
      const next=atlas(state.world);
      if (list!==next) { list=next; shown=[]; }
      detailed=closeZoom(state.zoom,detailed);
      shown = placeLayout(list,state,people,holes,shown,detailed);
      const used = new Set();
      for (const p of shown) {
        const key = (p.title || p.label) + ':' + p.col + ',' + p.row;
        used.add(key);
        let node = active.get(key);
        if (!node) {
          node = document.createElement('div'); node.className = 'place';
          const label = document.createElement('span'), name = document.createElement('small');
          label.append(placeDrawing(p.art), name);
          node.append(document.createElement('i'), label);
          active.set(key, node); host.prepend(node);
        }
        node.style.transform = 'translate3d(' + p.x.toFixed(2) + 'px,' + p.y.toFixed(2) + 'px,0)';
        const caption=p.inside && p.title || p.label;
        const name=node.lastChild.lastChild;
        if (name.textContent!==caption) name.textContent=caption;
        node.classList.toggle('rim', !p.inside);
        node.classList.toggle('muted', !!p.room?.dim);
        node.classList.toggle('detail', !!p.room?.large);
        if (p.room?.large) node.style.setProperty('--place-size',state.zoom);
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
