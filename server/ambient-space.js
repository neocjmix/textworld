import { keywordOf } from '../shared/thing-words.js';

// Only decorative preset lines yield to nearby ink. A sentence containing a
// tree, a manual action, a visitor's writing or an invitation is never edited.
export function decoration(action) {
  const words=[];
  for (const step of action.sequence) {
    if (step.type==='type') words.push(...step.text.trim().split(/\s+/u));
    else if (!['turn','move','wait'].includes(step.type)) return false;
  }
  return !!words.length && words.every(keywordOf);
}

// Measured before the resident makes its short step. A gap, not a quota:
// overwriting or weathering the last word frees the patch automatically.
// world.getCell handles seams and the second column of a wide character.
export function occupiedPatch(world,origin,rx=12,ry=7) {
  for (let y=-ry;y<=ry;y++) for(let x=-rx;x<=rx;x++) {
    const c=world.getCell(origin.x+x,origin.y+y);
    if (c && (c.width===0 || c.text?.trim())) return true;
  }
  return false;
}
