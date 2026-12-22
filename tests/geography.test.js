import test from 'node:test';
import assert from 'node:assert/strict';
import { CHART, geography, addressOf, readAddress, reproject } from '../shared/geography.js';
import { gpsToCell } from '../shared/world.js';

const chart = (...areas) => ({ width:CHART.width + areas.reduce((s,p)=>s+p[2],0),
  height:CHART.height + areas.reduce((s,p)=>s+p[3],0), geography:areas });
const korea = [3488,416,64,64], europe = [2080,288,64,64];
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const gap = w => dist(gpsToCell(37.5665,126.978,w),gpsToCell(35.1796,129.0756,w));

test('a new hotspot grows the world and does not take the Korean allocation', () => {
  const base = chart(), local = chart(korea), both = chart(korea,europe);
  assert.ok(gap(local) > gap(base)*1.85);
  assert.ok(gap(both) >= gap(local)-1);
  assert.ok(both.width > local.width && both.height > local.height);
  assert.ok(gap(chart(europe)) < gap(local)*.6);
  const a = geography(local);
  // At this latitude, longitude alone is not enough to inherit the expansion.
  const elsewhere = a.forward(3510,1040).x-a.forward(3490,1040).x;
  assert.ok(elsewhere < 21);
});

test('composed projections invert across dense cores, adjacent poles and the international date line', () => {
  const w = chart(korea,europe,[32,32,192,192],[4064,2016,192,192],[3424,416,192,192],[3488,352,192,192]);
  const map = geography(w);
  for (let i=0; i<10000; i++) {
    const x = (i*37.1)%w.width-40, y = (i*1.71)%w.height-32;
    const p = map.forward(x,y), q = map.inverse(p.x,p.y);
    assert.ok(dist({x,y},q) < 1e-6);
    assert.ok(dist(map.forward(x+CHART.width,y+CHART.height),{x:p.x+w.width,y:p.y+w.height}) < 1e-7);
    const r = map.forward(x+.001,y), s = map.forward(x,y+.001);
    assert.ok((r.x-p.x)*(s.y-p.y) - (s.x-p.x)*(r.y-p.y) > 0);
  }
  for (const lat of [-90,-75,0,75,90]) assert.deepEqual(gpsToCell(lat,-180,w),gpsToCell(lat,180,w));
});

test('shared reference is a cell, round-trips across growth and accepts old links', () => {
  const before=chart(), after=chart(korea,europe);
  for (const point of [{x:0,y:0},{x:3492,y:399},{x:4095,y:2047}]) {
    const address = new URLSearchParams(addressOf(point,before));
    assert.deepEqual(readAddress(address,before),point);
    const moved = reproject(point,before,after);
    assert.deepEqual(readAddress(address,after),moved);
    assert.deepEqual(readAddress(new URLSearchParams(addressOf(moved,after)),after),moved);
  }
  assert.deepEqual(readAddress(new URLSearchParams('x=40&y=60&at=nope'),after),{x:40,y:60});
  assert.equal(readAddress(new URLSearchParams('x=false'),after),null);
});
