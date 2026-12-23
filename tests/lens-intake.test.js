import test from 'node:test';
import assert from 'node:assert/strict';
import { intakePose } from '../public/lens-intake.js';

const center={x:400,y:320};
const distance=p=>Math.hypot(p.x-center.x,p.y-center.y);

test('the refracted glyph leaves the line, stretches toward the fold and waits for a confirmed swallow',()=>{
  const glyph={x:470,y:490,opacity:.42};
  const pose=(t,close=0)=>intakePose(glyph,center,0,1,t,close);
  const start=pose(0),lift=pose(.38),pull=pose(.76),held=pose(1.13),end=pose(1.13,1);
  assert.equal(start.x,glyph.x);assert.equal(start.y,glyph.y);
  assert.equal(start.opacity,glyph.opacity);
  assert.equal(start.freed,0);
  assert.equal(lift.freed,1);
  assert.ok(lift.along>1.5 && lift.across>1.45);
  assert.ok(pull.along>2*pull.across);
  assert.ok(distance(start)>distance(lift) && distance(lift)>distance(pull));
  assert.ok(distance(held)<10 && distance(held)>0);
  assert.ok(held.opacity>0 && held.across>0);
  assert.equal(distance(end),0);assert.equal(end.opacity,0);
});

test('a mouthful separates in reading order above or below the line, including reduced motion',()=>{
  for(const height of [-160,160])for(const side of [-70,70])for(const reduced of [true,false]){
    const row=t=>[-40,0,40].map((x,i)=>intakePose(
      {x:center.x+side+x,y:center.y+height,opacity:.7},center,i,3,t,0,reduced));
    const [first,middle,last]=row(.22);
    assert.ok(first.freed>middle.freed && middle.freed>last.freed);
    for(const t of [.18,.34,.48,.58,.66]){
      const [a,b,c]=row(t);
      assert.ok(a.x<b.x && b.x<c.x);
    }
    const landed=row(1.13);
    assert.ok(landed.every(p=>distance(p)<10 && p.opacity>0));
    if(reduced)assert.ok(row(.55).every(p=>p.bend<=.25));
  }
});
