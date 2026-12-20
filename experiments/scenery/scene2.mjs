// The rest of the vocabulary, written into the gaps of scene.mjs (same origin):
// mountains and clouds, farms, people, cars on the streets, boats on the
// lake and river, a downtown of named buildings, a grove, a second lake.
import { SCENE as FIRST } from './scene.mjs';

const W = [];
const put = (text, x, y) => W.push([text, x, y]);
// Mountains beyond the river, clouds and birds in the open sky.
put('산', 128, 2); put('산', 136, 3); put('산', 145, 2); put('산', 140, 6);
put('구름', 54, 1); put('구름', 116, 0); put('구름', 82, 9); put('새', 64, 2); put('새', 150, 11); put('새', 44, 5);
// Rocks and grass here and there.
put('바위', 36, 20); put('돌', 150, 22); put('바위', 126, 7); put('풀', 10, 22); put('풀', 100, 42); put('풀', 58, 21);
// A farm with a fence above the flower field.
put('밭', 6, 28); put('밭', 14, 28); put('밭', 22, 28); put('밭', 10, 30); put('밭', 18, 30); put('울타리', 2, 31);
// People, benches and a fountain.
put('사람', 62, 26); put('사람', 111, 32); put('사람', 16, 19); put('의자', 8, 19); put('의자', 64, 31); put('분수', 54, 27); put('우물', 104, 7);
// Cars on the streets, boats on the lake and the river.
put('차', 37, 25); put('차', 96, 23); put('차', 73, 12); put('차', 122, 38); put('배', 14, 12); put('배', 107, 18); put('배', 132, 19);
// Signs, a bridge with no road, a pine, a grove.
put('표지판', 2, 23); put('다리', 41, 20); put('소나무', 60, 6); put('숲', 146, 35); put('숲', 150, 40);
// Downtown: named buildings east of the second avenue.
put('빌딩', 124, 28); put('가게', 131, 28); put('시청', 124, 30); put('아파트', 131, 30); put('빌딩', 138, 29);
// A flower bed by our house and a second lake.
put('꽃밭', 34, 27); put('호수', 138, 42);

// Refuse any word that touches another (same row, no blank between).
const span = t => [...t].reduce((n, ch) => n + (ch === ' ' ? 1 : 2), 0);
const all = [...FIRST, ...W];
for (const a of W) for (const b of all) {
  if (a === b || a[2] !== b[2]) continue;
  if (a[1] < b[1] + span(b[0]) + 1 && b[1] < a[1] + span(a[0]) + 1) throw new Error(`touching: ${a} / ${b}`);
}
export const SCENE = W;
export const SIZE = { cols: 156, rows: 44 };
