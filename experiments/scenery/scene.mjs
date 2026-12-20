// A sizeable isometric landscape for the keyword things, as words to write.
// Coordinates are cells relative to the scene's top-left; Hangul is two cells.
// Every element the map knows is used: forests (round and pine), a lake, a
// river with tributary, ponds, stepping stones, a road grid with crossings,
// lamps and a signpost, bridges, flower fields, lone houses, a village and a
// city block. Spacing respects the scene rules (links within 56 px across at
// most one row) and keeps ink around 10% so event weathering does not retire it.

const W = [];
const put = (text, x, y) => W.push([text, Math.round(x), Math.round(y)]);

// Labels (no keywords) so the place reads as a place.
put('북쪽 숲', 2, 0); put('호숫가', 6, 12); put('시내 중심가', 80, 25); put('언덕 마을', 98, 1); put('꽃밭', 8, 33); put('강 건너', 132, 13);

// North forest: round trees with a few gaps, dense enough to be a forest.
for (const [x, y] of [[4, 2], [10, 2], [16, 3], [7, 4], [13, 5], [20, 4], [25, 3], [3, 6], [18, 7], [24, 6], [30, 5], [10, 8], [28, 8], [35, 4], [33, 7]]) put('나무', x, y);
// A lone tree here and there.
put('나무', 50, 4); put('나무', 60, 10); put('나무', 140, 30);

// Lake under the forest: water over three rows.
for (const [x, y] of [[8, 14], [13, 14], [18, 14], [6, 15], [11, 15], [16, 15], [21, 15], [9, 16], [14, 16], [19, 16]]) put('물', x, y);
// River from the lake to the east edge, wandering a row at a time.
const river = [[25, 16], [30, 17], [35, 17], [40, 18], [45, 18], [50, 19], [55, 19], [61, 18], [67, 18], [73, 17], [78, 17], [84, 16], [89, 16], [95, 15], [100, 15], [105, 16], [110, 16], [115, 17], [121, 17], [126, 18], [130, 18], [135, 17], [140, 17]];
for (const [x, y] of river) put('물', x, y);
// A tributary from the north joining at the bend.
for (const [x, y] of [[92, 9], [92, 10], [93, 11], [93, 12], [94, 13], [95, 14]]) put('물', x, y);
// Ponds on their own.
put('물', 44, 8); put('물', 128, 38); put('물', 56, 40);

// Roads: a main street east-west, two avenues north-south, a side street.
for (let x = 0; x <= 145; x += 5) put('길', x, 24);
for (let y = 3; y <= 42; y++) if (y !== 24) put('길', 70, y);
for (let y = 10; y <= 42; y++) if (y !== 24) put('길', 118, y);
for (let x = 75; x <= 113; x += 5) put('길', x, 34);
// A diagonal lane up to the village.
for (const [x, y] of [[74, 3], [79, 4], [84, 4], [89, 5], [94, 6]]) put('길', x, y);
// Stepping stones.
put('길', 40, 12); put('길', 150, 6);

// City block between the avenues, south of the main street.
for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) put('집', 76 + c * 6 + (r % 2) * 3, 27 + r);
// A second, smaller block south of the side street.
for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) put('집', 80 + c * 6 + (r % 2) * 3, 37 + r);
// Hill village: a few houses.
put('집', 100, 3); put('집', 106, 3); put('집', 103, 4); put('집', 109, 4);
// Lone houses by the lake and across the river.
put('집', 30, 12); put('집', 138, 21); put('우리 집', 46, 28);

// Flowers: a field, the lake shore, the river bank.
for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) if ((r + c) % 2 === 0) put('꽃', 6 + c * 5, 35 + r);
for (const [x, y] of [[4, 13], [24, 13], [3, 17], [22, 17], [48, 20], [62, 20], [102, 13], [112, 19], [60, 30], [130, 26]]) put('꽃', x, y);

// South-west pine wood: a dense forest (some become pines).
for (const [x, y] of [[40, 30], [46, 31], [42, 33], [48, 34], [36, 34], [44, 36], [50, 37], [38, 38], [56, 33], [53, 30]]) put('나무', x, y);

export const SCENE = W;
export const SIZE = { cols: 156, rows: 44 };
