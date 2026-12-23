import test from 'node:test';
import assert from 'node:assert/strict';
import { atlas, placeLayout, orientation } from '../public/places.js';
import { gpsToCell, cellKey } from '../shared/world.js';
import { CITIES } from '../public/place-points.js';

const base = { width:4096, height:2048 };
const seoul = gpsToCell(37.5665,126.978,base);
const camera = { x:seoul.x + .5 - 195 / 9, y:seoul.y + .5 - 390 / 26 };
const state = { camera, world:base, cell:{width:9,height:26}, size:{width:390,height:840}, peers:new Map(),
  cells:new Map(), zoom:1, cursor:seoul };

test('atlas spacing goes from continents to capitals to cities and landmark detail', () => {
  assert.equal(CITIES.length, 589);
  for (const [label,lat,lon] of CITIES) assert.ok(label && Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
  const places = width => atlas({ width,height:width/2 });
  assert.ok(places(512).every(p => !p.tier));
  assert.ok(places(1024).every(p => p.tier === 1));
  const local = places(4096);
  assert.ok(local.some(p => p.label === '서울' && p.x === seoul.x && p.y === seoul.y));
  assert.ok(local.some(p => p.label === '부산'));
  assert.ok(!local.some(p => p.label === '인천'));
  assert.ok(places(16384).some(p => p.label === '인천'));
  assert.ok(places(65536).some(p => p.label === '롯데월드타워'));
  assert.ok(places(131072).some(p => p.label === '경복궁'));
});

test('hands cross a stationary city, while words and roofs soften it and bearings take priority', () => {
  const points = atlas(base);
  const markers = placeLayout(points, state, [], []);
  const own = markers.find(p => p.label === '서울');
  assert.ok(!own.room.dim);
  assert.equal(own.room.dx,0);
  assert.equal(own.y-own.room.box.bottom,4);
  assert.ok(markers.filter(p => !p.inside).length <= 2);
  const other = {x:seoul.x,y:seoul.y,id:'other',name:'옆사람'};
  const here=extra=>placeLayout(points,{...state,...extra},[],[],markers).find(p=>p.label==='서울');
  assert.deepEqual(here({peers:new Map([['other',other]])}).room,own.room);
  for (let dy=-3;dy<=0;dy++) {
    const cursor={x:seoul.x,y:seoul.y+dy};
    const labels=[{left:139,right:255,top:300,bottom:390}];
    const q=here({cursor,labels});
    assert.deepEqual(q.room,own.room);
  }
  const edge = markers.find(p => !p.inside);
  assert.ok(!placeLayout(points,state,[edge],[]).some(p => p.label === edge.label));
  const cells = new Map();
  for (let i = -11; i <= 11; i++) for (let j = -6; j <= 6; j++) cells.set(cellKey(seoul.x+i, seoul.y+j),{text:'가'});
  assert.deepEqual(here({cells}).room,{...own.room,dim:true});
  const roof = {x:(seoul.x+.5)*9,y:seoul.y*26,kind:'house'};
  assert.deepEqual(here({scenery:[roof]}).room,{...own.room,dim:true});
});

test('the other writer’s name moves below the cursor when it would cover a question', async () => {
  const {namePlacement} = await import('../public/name-placement.js');
  const cells = new Map(), peer = { x:1,y:0 };
  for (let i = -9; i <= 9; i++) cells.set(cellKey((base.width+i)%base.width,base.height-1),{ text:'?' });
  const next = () => namePlacement(peer,150,180,34,{...state,cells,taken:[]});
  assert.ok(next().bounds.y > 180);
  for (let i = -9; i <= 9; i++) cells.set(cellKey((base.width+i)%base.width,1),{ text:'글' });
  assert.equal(next(),null);
});

test('the overview names the same place through a change of scale',()=>{
  const growth={width:4290,height:2242,geography:[[3488,416,98,98],[2080,288,96,96]]};
  for (const world of [base,growth]) {
    const names=orientation(world);
    assert.equal(names.nearby(gpsToCell(37.5665,126.978,world)),'서울');
    assert.equal(names.nearby(gpsToCell(35.1796,129.0756,world)),'부산');
    assert.equal(names.nearby(gpsToCell(0,-140,world)),'');
    assert.equal(names.continents.length,7);
  }
});

test('a close look reveals one of the co-located buildings and a growing city separates them',()=>{
  const layout=(world,zoom,lat,lon)=>{
    const cursor=gpsToCell(lat,lon,world);
    const cell={width:9*zoom,height:26*zoom};
    const camera={x:cursor.x+.5-195/cell.width,y:cursor.y+.5-363/cell.height};
    return placeLayout(atlas(world),{...state,world,zoom,cursor,camera,cell},[],[]);
  };
  const grown={width:4194,height:2146,geography:[[3488,416,98,98]]};
  const palace=[37.57988,126.9768], tower=[37.55122,126.98828];
  assert.ok(layout(base,1,...palace).some(p=>p.label==='서울'));
  const first=layout(base,2,...palace);
  const palaceMarker=first.find(p=>p.inside && p.title==='서울 · 경복궁');
  assert.equal(palaceMarker.col,seoul.x);
  assert.equal(palaceMarker.row,seoul.y);
  // Even centring the other building cannot replace the chosen illustration.
  assert.ok(layout(grown,2,...tower).some(p=>p.inside && p.label==='경복궁'));
  assert.ok(layout(grown,2,...palace).some(p=>p.inside && p.label==='롯데월드타워'));
  assert.ok(layout(base,2,35.14633,129.12864).some(p=>p.inside && p.label==='광안대교'));
  assert.ok(layout(base,2,35.83472,129.219).some(p=>p.inside && p.label==='첨성대'));
  assert.ok(!layout({width:1024,height:512},2,...palace).some(p=>p.title));
});

test('the overview still identifies a thinned town but a passing hand cannot promote it on the map',()=>{
  const towns=CITIES.filter(([,lat,lon])=>lat>32 && lat<42.4 && lon>124 && lon<130.8);
  const production={width:4143,height:2095,projection:1,geography:[[3488,416,17,17],[3552,416,30,30]]};
  const grown={width:4194,height:2146,geography:[[3488,416,98,98]]};
  for (const world of [base,production,grown]) {
    const list=atlas(world), names=orientation(world);
    for (const [name,lat,lon] of towns) {
      const cursor=gpsToCell(lat,lon,world);
      const camera={x:cursor.x+.5-195/9,y:cursor.y+.5-363/26};
      const local={...state,world,cursor,camera};
      assert.equal(names.nearby(cursor),name);
      const shown=placeLayout(list,local,[],[]);
      assert.equal(shown.some(p=>p.label===name && p.inside),list.some(p=>p.label===name));
      const people=new Map([['walker',{...cursor,id:'walker'}]]);
      const shifted=placeLayout(list,{...local,cursor:seoul,peers:people},[],[],shown);
      const ground=frame=>frame.filter(p=>p.inside).map(p=>[p.label,p.col,p.row,p.room]);
      assert.deepEqual(ground(shifted),ground(shown));
    }
  }
});

test('a large landmark yields to paper and gives a short viewport its normal size drawing',()=>{
  const at=gpsToCell(36.376658,127.388047,base);
  const cell={width:18,height:52};
  const view=(height,cells=new Map())=>{
    const camera={x:at.x+.5-195/18,y:at.y+.5-height/104};
    return placeLayout(atlas(base),{...state,cell,cells,cursor:at,zoom:2,camera,size:{width:390,height}},[],[])
      .find(p=>p.label==='한빛탑');
  };
  assert.ok(view(844).room.large);
  assert.equal(view(844).y-view(844).room.box.bottom,4);
  assert.equal(view(380).room.large,false);
  const cells=new Map();
  for(let dx=-8;dx<=8;dx++) for(let dy=-3;dy<=3;dy++) cells.set(cellKey(at.x+dx,at.y+dy),{text:'글'});
  assert.deepEqual(view(844,cells).room,{...view(844).room,dim:true});
});

test('zoom and the rim have buffers but crossings on the map never replace a city',()=>{
  const world={width:4143,height:2095,projection:1,geography:[[3488,416,17,17],[3552,416,30,30]]};
  const {x,y}=gpsToCell(37.5665,126.978,world);
  const list=atlas(world);
  let last=[];
  function draw(dx,dy,zoom=1) {
    const cell={width:9*zoom,height:26*zoom};
    const cursor={x:Math.round(x+dx),y:Math.round(y+dy)};
    const camera={x:x+dx+.5-195/cell.width,y:y+dy+.5-366/cell.height};
    last=placeLayout(list,{...state,world,camera,cell,zoom,cursor},[],[],last);
    return last.filter(p=>p.inside).map(p=>p.label);
  }
  assert.equal(draw(0,0,1.39)[0],'서울');
  for (let i=0;i<10;i++) {
    assert.equal(draw(0,0,1.41)[0],'경복궁');
    assert.equal(draw(0,0,1.39)[0],'경복궁');
  }
  assert.equal(draw(0,0,1.26)[0],'서울');
  for (const side of [-1,1]) {
    const at=side*195/9;
    draw(at,0);
    for (let i=0;i<12;i++) {
      assert.ok(draw(at+side*(i%2?4.2:2.7),0).includes('서울'));
    }
    assert.ok(!draw(at+side*8,0).includes('서울'));
    assert.ok(last.some(p=>!p.inside));
  }
  for (const dy of [0,1,2,3,4,5,6,7,8,7,5,3,0]) {
    const names=draw(0,dy);
    assert.ok(names.includes('서울') && names.includes('수원') && names.includes('원주'));
    assert.ok(!names.includes('성남') && !names.includes('안산'));
    if (dy===7) assert.ok(names.length>3);
  }
});

test('a city leaving the viewport waits for the drawing to clear before becoming an edge caption',()=>{
  const list=[{...seoul,label:'서울',tier:1}];
  let last=[];
  const at=x=>{
    const view={...state,camera:{...camera,x:seoul.x+.5-x/9}};
    last=placeLayout(list,view,[],[],last);
    return last[0]?.inside;
  };
  assert.ok(at(40));
  assert.ok(at(-28));
  assert.ok(at(-44));
  assert.ok(at(-52));
  assert.equal(at(-68),false);
  assert.equal(at(-33),false);
  assert.equal(at(-26),true);
});

test('rounded writing cells and clipped roofs cannot toggle names while the paper barely moves',()=>{
  const world={width:4143,height:2095,projection:1,geography:[[3488,416,17,17],[3552,416,30,30]]};
  const list=atlas(world), size={width:390,height:844};
  const holes=[{left:12,top:12,right:102,bottom:48},{left:331,top:15,right:374,bottom:201},
    {left:12,top:776,right:58,bottom:827}];
  for(const [x,y,scale,dx,dy,dz] of [
    [3515,399.46,1.7,0,.08,0], [3503,417.46,1,0,.08,0], [3495,449,1,0,1,0],
    [3509,429,1,1,0,0], [3513,415,1.39,0,0,.02]
  ]) {
    let last=[], selected;
    for(let i=0;i<12;i++) {
      const k=i%2, zoom=scale+dz*k;
      const cell={width:9*zoom,height:26*zoom};
      const cursor={x:Math.round(x+dx*k),y:Math.round(y+dy*k)};
      const camera={x:x+dx*k+.5-195/cell.width,y:y+dy*k+.5-366/cell.height};
      last=placeLayout(list,{...state,world,size,cell,cursor,camera,zoom},[],holes,last);
      const names=last.map(p=>[p.label,p.inside]).sort();
      if(i===2) selected=names;
      if(i>2) assert.deepEqual(names,selected,'unstable marker at '+[x,y,scale]);
    }
    assert.ok(selected.length);
  }
});

test('a rim name that crossed ink waits for a clear line before returning',()=>{
  const world={width:4143,height:2095,projection:1,geography:[[3488,416,17,17],[3552,416,30,30]]};
  // A distant caption whose roof is fully outside the viewport.
  const list=[{x:3527,y:424,label:'도시',tier:2}];
  const size={width:390,height:844}, cell={width:9,height:26};
  const cursor={x:3519,y:398};
  const cells=new Map([[cellKey(3525,414),{text:'글',width:2}],[cellKey(3526,414),{text:'',width:0}]]);
  let last=[];
  function down(pixels) {
    const camera={x:3519.5-195/9,y:398.5-(363+pixels)/26};
    last=placeLayout(list,{...state,size,cell,world,cursor,cells,camera},[],[],last);
    return last.some(p=>p.label==='도시' && !p.inside);
  }
  assert.equal(down(-26),true);
  assert.equal(down(0),true);
  assert.equal(down(27),false);
  for(let i=0;i<5;i++) {
    assert.equal(down(0),false,'the word is still too close');
    assert.equal(down(27),false);
  }
  assert.equal(down(-26),true);
});
