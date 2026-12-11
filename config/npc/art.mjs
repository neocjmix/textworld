// Creature art for the resident GM.
// Budget rule: a participant may write ~12 cell-credits per second and a changed cell costs 2,
// so every design keeps a pose change to a few cells and moves a body only every few seconds.
import { graphemes, graphemeWidth } from '/home/user/textworld/shared/world.js';

export const cells = rows => rows.flatMap(r => graphemes(r)).filter(c => c !== ' ').reduce((n, c) => n + graphemeWidth(c), 0);
export const widthOf = row => graphemes(row).reduce((n, c) => n + graphemeWidth(c), 0);
const F = (rows, anchor = [0, 0]) => ({ rows, anchor });
const grid = (w, h, put) => { const g = Array.from({ length: h }, () => Array(w).fill(' ')); put((x, y, c) => { if (x >= 0 && x < w && y >= 0 && y < h) g[y][x] = c; }); return g.map(r => r.join('').trimEnd()); };

// ── 철새 떼: 일곱 마리의 날갯짓이 파도처럼 번진다.
const flockFrame = phase => F(grid(11, 7, put => [[0, 0], [3, 1], [6, 2], [9, 3], [6, 4], [3, 5], [0, 6]]
  .forEach(([x, y], i) => put(x, y, ((i + phase) % 4 < 2) ? 'v' : '^'))), [9, 3]);
const flock = {
  label: '철새 떼', frames: [0, 1, 2, 3].map(flockFrame), frameMs: 900, repeat: 'loop',
  moveMs: 1800, path: [[2, 0], [2, 0], [2, 0], [2, -1], [2, 0], [2, 0], [2, 1], [2, 0]],
  lifeMs: 34000, spaces: 'transparent', trail: null, ending: 'erase'
};

// ── 골목 고양이: 총총 걷다가 앉아서 눈을 깜빡이고 꼬리를 흔든다.
const catPose = (eyes, tail) => F([' /\\_/\\', `( ${eyes} )${tail}`, ' (")_(")'], [0, 1]);
const cat = {
  label: '골목 고양이',
  frames: [catPose('o.o', '~'), catPose('o.o', '/'), catPose('o.o', '~'), catPose('o.o', '/'), catPose('-.-', '~'), catPose('o.o', '/'), catPose('^.^', '~'), catPose('^.^', '/')],
  frameMs: 700, repeat: 'loop', moveMs: 3500,
  path: [[3, 0], [3, 0], [0, 0], [3, 0], [0, 0], [0, 0], [0, -1], [3, 0], [0, 0], [-3, 0], [0, 1], [3, 0]],
  lifeMs: 42000, spaces: 'transparent', trail: { characters: ['.', ','], selection: 'random', every: [1, 2] }, ending: 'weather'
};

// ── 비행접시: 불빛 하나가 바뀌고, 빔이 켜졌다 꺼진다.
const ufoFrame = (light, beam) => F(['    ___', " .-'___'-.", `(_o_${light}_o_)`, ...beam], [6, 2]);
const ufo = {
  label: '작은 비행접시',
  frames: [
    ufoFrame('*', []), ufoFrame('o', []), ufoFrame('*', ["   ' '"]), ufoFrame('o', ["  / : \\"]), ufoFrame('*', ["  /.:.\\", "   : :"]),
    ufoFrame('o', ["  /.:.\\", "   :.:", "    ."]), ufoFrame('*', ["  /.:.\\", "   :.:", "    ."]), ufoFrame('o', ["  / : \\"]), ufoFrame('*', []),
  ],
  frameMs: 1000, repeat: 'loop', moveMs: 5000,
  path: [[3, 0], [0, 0], [-2, -1], [4, 0], [0, 0], [3, 1], [-3, 0], [5, 0]],
  lifeMs: 40000, spaces: 'transparent', trail: { characters: ['.', '˚', '·'], selection: 'sequence', every: [1, 1] }, ending: 'erase'
};

// ── 심술 구름: 몸은 그대로 두고 빗줄기만 내린다. 가끔 번쩍.
const cloudFrame = rain => F(['  .--~~--.', " (        )", "  `-.__.-'", ...rain], [5, 0]);
const cloud = {
  label: '심술 구름',
  frames: [
    cloudFrame(["  '  '  '", "", ""]), cloudFrame(["", "  /  /  /", ""]), cloudFrame(["", "", "  '  '  '"]),
    cloudFrame([" /  /  /", "", ""]), cloudFrame(["", "  ' '  '", ""]), cloudFrame(["   /", "  /_", "   /"]),
    cloudFrame(["", " /  /  /", ""]), cloudFrame(["", "", " '  '  '"]),
  ].map(f => ({ rows: f.rows.filter((r, i) => i < 3 || r !== '' || f.rows.slice(i).some(x => x !== '')), anchor: f.anchor })),
  frameMs: 1100, repeat: 'loop', moveMs: 6600, path: [[2, 0], [2, 0], [0, 0], [2, 1], [2, 0]],
  lifeMs: 44000, spaces: 'transparent', trail: null, ending: 'erase'
};

// ── 수줍은 유령: 눈을 깜빡이고 치맛자락이 흔들리고, 가끔 boo.
const ghostFrame = (eyes, hem, say = null) => F([...(say ? [say] : []), ' .-"-.', `/ ${eyes} \\`, '|  ^  |', '|     |', hem], [3, say ? 5 : 4]);
const ghost = {
  label: '수줍은 유령',
  frames: [
    ghostFrame('o o', "'^'^'^'"), ghostFrame('o o', "^'^'^'^"), ghostFrame('- -', "'^'^'^'"), ghostFrame('o o', "^'^'^'^"),
    ghostFrame('o o', "'^'^'^'", '   (boo)'), ghostFrame('o o', "^'^'^'^", '   (boo)'), ghostFrame('o o', "'^'^'^'"), ghostFrame('o o', "^'^'^'^"),
  ],
  frameMs: 1400, repeat: 'loop', moveMs: 5600,
  path: [[0, -1], [1, 0], [1, -1], [0, 1], [-1, 0], [1, 0], [0, -1], [-1, 1]],
  lifeMs: 42000, spaces: 'transparent', trail: { characters: ['˚', '·', '°'], selection: 'random', every: [1, 1] }, ending: 'erase'
};

// ── 불꽃놀이: 올라가서 천천히 피어난다. 마지막 불씨는 비바람에 맡긴다.
const burstCells = stage => {
  const r1 = [[1, 0, '-'], [-1, 0, '-'], [0, 1, '|'], [0, -1, '|']], d1 = [[1, 1, '\\'], [-1, -1, '\\'], [1, -1, '/'], [-1, 1, '/']];
  const r2 = [[2, 0, '-'], [-2, 0, '-'], [0, 2, '|'], [0, -2, '|']], d2 = [[2, 2, '\\'], [-2, -2, '\\'], [2, -2, '/'], [-2, 2, '/']];
  const tip = [[3, 0, '*'], [-3, 0, '*'], [0, 3, '*'], [0, -3, '*']], dot = [[3, 3, '.'], [-3, -3, '.'], [3, -3, '.'], [-3, 3, '.']];
  const fall = [[3, 1, ','], [-3, 1, ','], [0, 4, '.'], [3, 4, '.'], [-3, 4, '.']];
  const set = { 1: [[0, 0, '+'], ...r1], 2: [[0, 0, '+'], ...r1, ...d1], 3: [[0, 0, '+'], ...r1, ...d1, ...r2, ...d2],
    4: [[0, 0, '*'], ...r1, ...d1, ...r2, ...d2, ...tip, ...dot], 5: [...tip, ...dot, ...d2, ...r2.map(([x, y]) => [x, y, "'"])],
    6: [...tip.map(([x, y]) => [x, y, '.']), ...dot.map(([x, y]) => [x, y, ','])], 7: fall }[stage];
  return F(grid(9, 9, put => set.forEach(([x, y, c]) => put(x + 4, y + 4, c))), [4, 4]);
};
const rocket = flame => F(['^', flame], [0, 0]);
const firework = {
  label: '불꽃놀이',
  frames: [rocket('*'), rocket(':'), rocket('*'), rocket(':'), burstCells(1), burstCells(2), burstCells(3), burstCells(4), burstCells(5), burstCells(6), burstCells(7)],
  frameMs: 700, repeat: 'hold', moveMs: 700,
  path: [[0, -1], [0, -1], [0, -1], [0, -1], ...Array(20).fill([0, 0])],
  lifeMs: 14000, spaces: 'transparent', trail: null, ending: 'weather'
};

// ── 씨앗에서 꽃으로: 자라서 피어난 뒤 그대로 비바람에 맡긴다.
const stem = 5;
const flower = {
  label: '씨앗에서 꽃으로',
  frames: [
    F(['     .'], [stem, 0]), F(['     ,', '     |'], [stem, 1]), F(['     ,', '     |/', '     |'], [stem, 2]),
    F(['     o', '     |', '    \\|/', '     |'], [stem, 3]), F(['     _', '    (_)', '     |', '    \\|/', '     |'], [stem, 4]),
    F(['    _', '  _(_)_', ' (_)@(_)', '   (_)\\', '     |/', '     |'], [stem, 5]),
  ],
  frameMs: 1500, repeat: 'hold', moveMs: 60000, path: [[0, 0]], lifeMs: 24000, spaces: 'transparent', trail: null, ending: 'weather'
};

// ── 고철 로봇: 삐걱삐걱 걷는다. 안테나가 깜빡이고 가끔 신호를 보낸다.
const robotFrame = (ant, eyes, legs, say = null) => F([...(say ? [say] : []), `  ${ant}`, ` [${eyes}]`, 'd|=|b', legs], [2, say ? 4 : 3]);
const robot = {
  label: '고철 로봇',
  frames: [
    robotFrame('!', 'o_o', ' / \\'), robotFrame('*', 'o_o', '  |'), robotFrame('!', 'o_o', ' \\ /'), robotFrame('*', '-_-', '  |'),
    robotFrame('!', 'o_o', ' / \\', ' [beep]'), robotFrame('*', '^_^', '  |', ' [beep]'),
  ],
  frameMs: 800, repeat: 'loop', moveMs: 3200,
  path: [[2, 0], [2, 0], [2, 0], [0, 0], [-2, 0], [-2, 0], [0, 0], [0, 0]],
  lifeMs: 38000, spaces: 'transparent', trail: { characters: ['.', ':'], selection: 'pingpong', every: [1, 1] }, ending: 'erase'
};

// ── 글자 애벌레: 한글 음절을 등에 지고 몸을 굽혔다 편다.
const wormFrame = raised => {
  const body = [...'안녕하세요'], head = '(ㅇㅅㅇ)', keep = 1;
  const low = head + body.slice(0, keep).join('') + ' '.repeat(2 * raised) + body.slice(keep + raised).join('');
  return F(raised ? [' '.repeat(2 * keep + 8) + body.slice(keep, keep + raised).join(''), low] : [head + body.join('')], [0, raised ? 1 : 0]);
};
const worm = {
  label: '글자 애벌레', frames: [0, 2, 3, 2].map(wormFrame), frameMs: 900, repeat: 'loop',
  moveMs: 3600, path: [[2, 0], [2, 0], [2, 0], [0, -1], [-2, 0], [2, 1]],
  lifeMs: 36000, spaces: 'transparent', trail: { characters: ['·', '.'], selection: 'random', every: [1, 2] }, ending: 'weather'
};

// ── 물고기 한 마리: 뽀글뽀글 거품을 올리며 헤엄친다.
const fishFrame = (mouth, bubbles) => F(grid(10, 5, put => { [...`><(((${mouth}>`].forEach((c, i) => put(i, 4, c)); bubbles.forEach(([x, y, c]) => put(x, y, c)); }), [0, 4]);
const fish = {
  label: '물고기', frames: [
    fishFrame('o', [[6, 3, 'o']]), fishFrame('O', [[6, 2, 'o'], [7, 3, '°']]), fishFrame('o', [[7, 1, 'o'], [7, 2, '°']]),
    fishFrame('O', [[7, 0, '°'], [8, 1, '·']]), fishFrame('o', []), fishFrame('o', [[6, 3, '°']]),
  ], frameMs: 800, repeat: 'loop', moveMs: 1600,
  path: [[2, 0], [2, 0], [2, -1], [2, 0], [2, 0], [2, 1], [2, 0], [2, 0]],
  lifeMs: 34000, spaces: 'transparent', trail: { characters: ['o', '°', '.'], selection: 'sequence', every: [3, 4] }, ending: 'erase'
};

// ── 반딧불이: 불빛 여섯 점이 천천히 흩어지고 모인다.
const spots = [[1, 1], [8, 0], [5, 3], [11, 2], [3, 5], [9, 5]];
const drift = [[[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]], [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [0, 1]], [[1, 1], [-1, 1], [-1, 0], [1, -1], [1, -1], [-1, 1]],
  [[0, 1], [-1, 0], [0, -1], [1, -1], [0, -1], [-1, 0]], [[-1, 1], [0, -1], [1, -1], [0, 0], [-1, 0], [0, -1]], [[-1, 0], [1, -1], [1, 0], [-1, 1], [-1, 1], [1, -1]]];
const glow = ['*', '·', '˚', '+', '·', '*'];
const fireflyFrame = (d, f) => F(grid(14, 7, put => spots.forEach(([x, y], i) => put(x + d[i][0], y + d[i][1], (f + i) % 3 === 0 ? glow[(i + 3) % 6] : glow[i]))), [6, 3]);
const firefly = {
  label: '반딧불이', frames: drift.map(fireflyFrame),
  frameMs: 1000, repeat: 'pingpong', moveMs: 5000, path: [[1, 0], [0, 1], [1, 0], [0, -1]],
  lifeMs: 38000, spaces: 'transparent', trail: null, ending: 'erase'
};

export const designs = { flock, cat, ufo, cloud, ghost, firework, flower, robot, worm, fish, firefly };

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const only = process.argv.slice(2);
  for (const [id, d] of Object.entries(designs)) {
    if (only.length && !only.includes(id)) continue;
    console.log('=== ' + id + ' ' + d.label + ' frames=' + d.frames.length);
    for (const f of d.frames) { console.log(f.rows.map(r => '|' + r).join('\n') + `   [${cells(f.rows)} cells, anchor ${f.anchor}]`); console.log(); }
  }
}
