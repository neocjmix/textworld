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

// A local exception to the spacing rule, within a line of the cursor.
// Coincident town cells retain the original atlas order.
function localTown(list,cursor,world) {
  if (!cursor) return;
  let closest=30*30, choice;
  for (const p of townsByAtlas.get(list) || []) {
    const dx=gap(p.x,cursor.x,world.width);
    if (dx>3) continue;
    const d=(dx*9)**2+(gap(p.y,cursor.y,world.height)*26)**2;
    if (d<closest) { choice=p; closest=d; }
  }
  return choice;
}

const blocked = (p, boxes, rx, ry) => boxes.some(box => p.x + rx > box.left && p.x - rx < box.right && p.y + ry > box.top && p.y - ry < box.bottom);
const footprint = ({ x, y }, rx, ry) => ({ left: x - rx, right: x + rx, top: y - ry, bottom: y + ry });
const fits = (p, size, rx, ry) => p.x >= rx && p.x <= size.width - rx && p.y >= ry && p.y <= size.height - ry;

// The pin stays on its GPS cell. Move the caption and the little drawing to an
// open side, suppressing them before they can cover someone's line.
function roomFor(p, state, boxes) {
  const {cell,size}=state;
  const textWidth = Math.min(58, Math.max(29, (p.title || p.label).length * 5.9 + 6));
  const clear = (point, rw, rh) => {
    if (!fits(point, size, rw, rh) || blocked(point, boxes, rw, rh)) return false;
    return clearPaper(point,rw,rh,state);
  };
  const close=p.title && size.height>=470;
  for (const drawing of close ? [82,54,0] : [54,0]) {
    const small=!drawing, large=drawing>54;
    const rw=Math.max(textWidth,large?43:29);
    const rh = small ? 9 : large ? 47 : 33, dist = rh + Math.max(13, cell.height * .6);
    for (const [dx, dy] of [[0, -dist], [-rw - 9, -dist + 8], [rw + 9, -dist + 8], [0, dist], [rw + 9, dist - 8], [-rw - 9, dist - 8]]) {
      const point = { x: p.x + dx, y: p.y + dy };
      if (clear(point, rw, rh)) return { dx, dy, small, large, box: footprint(point, rw, rh) };
    }
  }
  return null;
}

// One nearby building can replace its city when the player looks closely.
// Selection is local and reversible, never a link or a teleport destination.
function closeDetail(atlas,{cursor,world,zoom,cell}) {
  if (!cursor || zoom<1.4) return;
  let best, distance=108;
  for (const p of detailsByAtlas.get(atlas) || []) {
    if (p.scale*zoom<17.5) continue;
    const d=Math.hypot(gap(p.x,cursor.x,world.width)*cell.width,gap(p.y,cursor.y,world.height)*cell.height);
    if (d<distance) { distance=d;best=p; }
  }
  return best;
}

export function placeLayout(atlas, state, people, holes) {
  const { world, camera, size, cell, peers, selfId, scenery, zoom } = state;
  if (size.width < 190 || size.height < 155) return [];
  const near = [], out = [];
  const town=zoom>=.9 && localTown(atlas,state.cursor,world);
  let detail=closeDetail(atlas,state);
  if (detail && town && detail.district!==town.label &&
      (detail.x!==state.cursor.x || detail.y!==state.cursor.y)) detail=undefined;
  const boxes = [...holes, ...(state.labels||[]), ...people.map(p => p.box || footprint(p, 28, 21))];
  for (const peer of peers.values()) {
    if (peer.id === selfId) continue;
    const q = project(peer, world, camera, cell, size);
    if (q.inside) boxes.push(footprint(q,cell.width/2+3,cell.height/2+2));
  }
  const limit = Math.min(760, size.height * .9);
  const shownDetail=detail && project(detail,world,camera,cell,size);
  if (shownDetail?.inside) near.push({...detail,...shownDetail,col:detail.x,row:detail.y,
    title:detail.district+' · '+detail.label,dist:-1,beyond:0});
  const local=town && !shownDetail?.inside && !atlas.includes(town) && project(town,world,camera,cell,size);
  if (local?.inside) near.push({...town,...local,col:town.x,row:town.y,dist:-1,beyond:0});
  for (const point of atlas) {
    if (local?.inside && Math.hypot(gap(point.x,town.x,world.width)*cell.width,
        gap(point.y,town.y,world.height)*cell.height)<91) continue;
    if (shownDetail?.inside && (point.label===detail.label || point.label===detail.district ||
        Math.hypot(gap(point.x,detail.x,world.width)*cell.width,gap(point.y,detail.y,world.height)*cell.height)<91)) continue;
    if (gap(point.x, wrap(camera.x + size.width / (2 * cell.width), world.width), world.width) * cell.width > size.width / 2 + limit + cell.width) continue;
    const q = project(point, world, camera, cell, size);
    const beyond = Math.hypot(Math.max(0, Math.abs(q.dx) - size.width / 2), Math.max(0, Math.abs(q.dy) - size.height / 2));
    if (beyond > limit) continue;
    const p = { ...point, col: point.x, row: point.y, ...q, beyond, dist: Math.hypot(q.dx, q.dy) };
    (q.inside ? near : out).push(p);
  }
  // Most keyword objects rise above their word. Do not lay a landmark over
  // the roof of a house just because the cells above it are technically blank.
  const sceneryBoxes = [];
  if (near.length && scenery) for (const item of scenery) {
    if (item.ground || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const q = project({ x: item.x / 9 - .5, y: item.y / 26 - .5 }, world, camera, cell, size);
    const reach = item.members ? 42 : 22;
    sceneryBoxes.push(footprint({ x: q.x, y: q.y - 17 * zoom }, reach * zoom, 25 * zoom));
  }
  const result = [], order = (a, b) => a.dist - b.dist || a.tier - b.tier;
  const maxNear = size.height < 470 ? 2 : 3;
  for (const p of near.sort(order)) {
    if (blocked(p, boxes, 6, 6)) continue;
    const room = roomFor(p, state, [...boxes, ...sceneryBoxes]);
    const pin=clearPaper(p,6,6,state) && !blocked(p,sceneryBoxes,5,5);
    if (!room && !pin) continue;
    if (room) boxes.push(room.box);
    boxes.push(footprint(p, 9, 9));
    result.push({ ...p, room, pin });
    if (result.length === maxNear) break;
  }
  const edge = [], maxEdges = size.height < 470 || people.length >= 3 ? 1 : 2;
  for (const p of out.sort((a,b) => a.beyond - b.beyond || order(a,b))) {
    const rx = Math.min(62, Math.max(23, p.label.length * 5.4 + 12));
    const rim = edgePosition(p, size, holes, rx + 6, 18);
    if (!rim || !clearPaper(rim,rx,10,state) || blocked(rim, sceneryBoxes,rx,12) || blocked(rim, boxes, rx, 16) || edge.some(e => Math.cos(e.angle - rim.angle) > .78)) continue;
    edge.push({ ...p, ...rim });
    boxes.push(footprint(rim, rx + 12, 24));
    if (edge.length === maxEdges) break;
  }
  return [...result, ...edge];
}

export function createPlaces(host) {
  let world, list, shown = [];
  const active = new Map();
  return {
    draw(state, people, holes) {
      if (world !== state.world) { world = state.world; list = atlas(world); }
      shown = placeLayout(list, state, people, holes);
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
        node.classList.toggle('small', !!p.room?.small);
        node.classList.toggle('detail', !!p.room?.large);
        node.firstChild.hidden = p.inside && !p.pin;
        node.lastChild.hidden = p.inside && !p.room;
        if (p.inside && p.room) {
          node.lastChild.style.transform = 'translate(' + p.room.dx + 'px,' + p.room.dy + 'px) translate(-50%,-50%)';
        } else if (!p.inside) {
          const radius = Math.min(Math.min(54, p.label.length * 5.4 + 3) / Math.abs(Math.cos(p.angle)), 8 / Math.abs(Math.sin(p.angle)));
          node.firstChild.style.transform = 'rotate(' + p.angle + 'rad) translateX(' + (radius + 2).toFixed(1) + 'px)';
          node.lastChild.style.transform = 'translate(-50%,-50%)';
        }
        if (p.inside) node.firstChild.style.transform = '';
      }
      for (const [key, node] of active) if (!used.has(key)) { node.remove(); active.delete(key); }
    },
    clear() { for (const node of active.values()) node.remove(); active.clear(); shown = []; },
    inspect: () => shown.map(({label, col, row, x, y, inside, room}) =>
      ({ label, col, row, x, y, inside, mode: !inside ? 'rim' : !room ? 'pin' : room.small ? 'label' : 'drawing' })),
  };
}
