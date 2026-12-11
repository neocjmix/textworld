import { readFileSync, writeFileSync } from 'node:fs';
import { validateGMConfig } from '/home/user/textworld/server/gm-config.js';
import { designs } from './art.mjs';
import pictures from './pictures.mjs';
import * as P from './phrases.mjs';

const jellyfish = JSON.parse(readFileSync(new URL('./jellyfish.json', import.meta.url), 'utf8'));
const creatures = { jellyfish, ...designs };
const wait = (a, b) => ({ type: 'wait', ms: [a, b] });
const move = (dx, dy, rotate = true) => ({ type: 'move', dx, dy, ...(rotate ? { rotate: true } : {}) });

// 생활 동작 (상태에서 고르는 것)
const actions = {
  step: { label: '한두 칸 걷기', cooldownMs: 0, sequence: [move(1, 0)] },
  stride: { label: '성큼성큼', cooldownMs: 0, sequence: [move(2, 0), wait(120, 260), move(2, 0)] },
  tiptoe: { label: '살금살금', cooldownMs: 0, sequence: [move(1, 0), wait(500, 900), move(1, 0), wait(500, 900)] },
  turn: { label: '방향 바꾸기', cooldownMs: 0, sequence: [{ type: 'turn' }, wait(300, 500)] },
  look: { label: '두리번두리번', cooldownMs: 0, sequence: [{ type: 'turn' }, wait(400, 900), { type: 'turn' }, wait(300, 700)] },
  pause: { label: '잠깐 멈추기', cooldownMs: 0, sequence: [wait(500, 1400)] },
  sit: { label: '앉아서 쉬기', cooldownMs: 0, sequence: [wait(2500, 4500)] },
  small_jump: { label: '점프', cooldownMs: 0, sequence: [{ type: 'jump' }, wait(250, 500)] },
  hop_walk: { label: '점프하고 걷기', cooldownMs: 0, sequence: [{ type: 'jump' }, move(1, 0), wait(250, 500), move(1, 0)] },
  skip: { label: '폴짝폴짝', cooldownMs: 0, sequence: [{ type: 'jump' }, move(2, 0), wait(100, 200), { type: 'jump' }, move(2, 0), wait(250, 500)] },
  spin: { label: '빙글빙글', cooldownMs: 0, sequence: [{ type: 'turn' }, wait(150, 250), { type: 'turn' }, wait(150, 250), { type: 'turn' }, wait(150, 250), { type: 'jump' }, wait(300, 500)] },
  dash: { label: '후다닥', cooldownMs: 0, sequence: [move(3, 0), wait(40, 90), move(3, 0), wait(40, 90), move(3, 0), wait(300, 600)] },
  backstep: { label: '뒷걸음', cooldownMs: 0, sequence: [move(-1, 0), wait(250, 500), move(-1, 0), wait(400, 800)] },
  // 말하기
  mutter: { label: '혼잣말', cooldownMs: 0, sequence: [{ type: 'choose', list: 'mutter' }, wait(500, 1000)] },
  ponder: { label: '사색', cooldownMs: 0, sequence: [{ type: 'choose', list: 'ponder' }, wait(900, 1800)] },
  lore: { label: '세계 이야기', cooldownMs: 0, sequence: [{ type: 'choose', list: 'lore' }, wait(900, 1800)] },
  greet: { label: '인사', cooldownMs: 0, sequence: [{ type: 'jump' }, { type: 'choose', list: 'greet' }, wait(500, 1000)] },
  chat: { label: '말 걸기', cooldownMs: 0, sequence: [{ type: 'turn' }, wait(200, 400), { type: 'choose', list: 'chat' }, wait(700, 1400)] },
  reading: { label: '남의 글 읽기', cooldownMs: 0, sequence: [wait(300, 700), { type: 'choose', list: 'reading' }, wait(700, 1400)] },
  mark: { label: '작은 표식', cooldownMs: 0, sequence: [{ type: 'choose', list: 'marks' }, move(-1, 0), wait(250, 500)] },
  drawing: { label: '그림', cooldownMs: 0, sequence: [{ type: 'choose', list: 'sketch' }, wait(500, 900), { type: 'special', name: 'picture' }, wait(300, 600)] },
};

// 생명체 등장: 첫마디 → (본체가 첫마디를 가리지 않게 비켜서기) → 본체 → (남은 모습 아래로 비켜서서) 한마디
const bounds = d => {
  const all = [...d.frames, ...Object.values(d.facings || {}).flat()];
  return { left: Math.max(...all.map(f => f.anchor[0])), below: Math.max(...all.map(f => f.rows.length - 1 - f.anchor[1])) };
};
for (const [id, design] of Object.entries(creatures)) {
  const b = bounds(design);
  const sequence = [{ type: 'choose', list: 'intro_' + id }, wait(500, 900)];
  if (b.left > 0) sequence.push(move(Math.min(8, b.left), 0, false));
  sequence.push({ type: 'special', name: 'creature', design: id });
  if (design.ending === 'weather') sequence.push(move(0, Math.min(8, b.below + 1), false));
  sequence.push({ type: 'choose', list: 'after' }, wait(400, 800));
  actions['show_' + id] = { label: design.label, cooldownMs: 0, sequence };
}

const phrases = { mutter: P.mutter, ponder: P.ponder, lore: P.lore, greet: P.greet, chat: P.chat, reading: P.reading, marks: P.marks, sketch: P.sketch, after: P.after };
for (const [id, list] of Object.entries(P.intros)) phrases['intro_' + id] = list;

const min = 60_000;
const events = [
  { action: 'mutter', intervalMs: [50_000, 110_000], condition: 'always' },
  { action: 'ponder', intervalMs: [3 * min, 6 * min], condition: 'always' },
  { action: 'lore', intervalMs: [4 * min, 8 * min], condition: 'always' },
  { action: 'greet', intervalMs: [45_000, 100_000], condition: 'near' },
  { action: 'chat', intervalMs: [70_000, 150_000], condition: 'near' },
  { action: 'reading', intervalMs: [40_000, 100_000], condition: 'text' },
  { action: 'mark', intervalMs: [30_000, 80_000], condition: 'empty' },
  { action: 'drawing', intervalMs: [4 * min, 8 * min], condition: 'empty' },
  ...Object.keys(creatures).map((id, i) => ({ action: 'show_' + id, intervalMs: [(9 + (i % 4)) * min, (17 + (i % 5)) * min], condition: 'empty' })),
];

const states = [
  { id: 'wander', label: '돌아다니기', weight: 5, durationMs: [9000, 24000], actions: ['step', 'step', 'step', 'stride', 'turn', 'pause'] },
  { id: 'stroll', label: '산책', weight: 3, durationMs: [8000, 22000], actions: ['stride', 'step', 'tiptoe', 'look', 'step', 'turn'] },
  { id: 'dawdle', label: '두리번거리기', weight: 3, durationMs: [6000, 18000], actions: ['step', 'look', 'pause', 'small_jump', 'turn', 'backstep'] },
  { id: 'playful', label: '신나서 뛰놀기', weight: 2, durationMs: [5000, 14000], actions: ['hop_walk', 'skip', 'small_jump', 'spin', 'dash', 'step'] },
  { id: 'rest', label: '앉아서 쉬기', weight: 2, durationMs: [5000, 14000], actions: ['sit', 'pause', 'look', 'sit', 'small_jump'] },
];

export const config = {
  version: 2,
  identity: { id: 'gm-0001', name: 'bot-0001' },
  rhythm: { stepPauseMs: [350, 900], idlePollMs: [500, 1200], nearbyCells: 12 },
  states, events, phrases, pictures, creatures, actions,
};
export const checked = validateGMConfig(config);
if (process.argv[1] === new URL(import.meta.url).pathname) {
  writeFileSync(new URL('./gm-npc.json', import.meta.url), JSON.stringify(config, null, 2) + '\n');
  const lists = Object.entries(phrases).map(([k, v]) => `${k}:${v.length}`).join(' ');
  console.log('valid. creatures', Object.keys(creatures).length, 'actions', Object.keys(actions).length, 'events', events.length, 'pictures', pictures.length);
  console.log(lists, 'total phrases', Object.values(phrases).reduce((n, v) => n + v.length, 0));
}
