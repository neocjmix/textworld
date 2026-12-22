// Words that draw something, and what. A few name a variant (a pine, a
// building type) or a small group (a grove, a flower bed).
export const WORDS = {
  '나무': ['tree'], '소나무': ['tree', { pine: true }], '숲': ['grove'],
  '집': ['house'], '건물': ['house', { type: 'apartment' }], '아파트': ['house', { type: 'apartment' }], '빌딩': ['house', { type: 'tower' }],
  '가게': ['house', { type: 'shops' }], '상점': ['house', { type: 'shops' }], '시청': ['house', { type: 'hall' }],
  '꽃': ['flower'], '꽃밭': ['flowerbed'], '물': ['water'], '연못': ['water'], '호수': ['lakeword'], '길': ['path'], '도로': ['path'],
  '산': ['mountain'], '바위': ['rock'], '돌': ['rock'], '풀': ['grass'], '밭': ['field'], '사람': ['person'], '의자': ['bench'], '벤치': ['bench'],
  '차': ['car'], '자동차': ['car'], '배': ['boat'], '보트': ['boat'], '구름': ['cloud'], '새': ['bird'],
  '우물': ['well'], '분수': ['well'], '울타리': ['fence'], '다리': ['bridgeword'], '가로등': ['lamp'], '표지판': ['signpost'],
};
export const KEYWORDS = Object.fromEntries(Object.entries(WORDS).map(([w, [k]]) => [w, k]));
const FIRST = new Set(['나무', '집', '꽃', '물', '길']);
// A keyword followed by one common particle still counts: "물을", "집에".
const PARTICLES = new Set(['', '이', '가', '은', '는', '을', '를', '에', '도', '들', '야', '의', '로', '으로', '에서', '처럼', '다', '이다', '아', '요']);
// Later words are mostly one syllable that ends many verbs and adverbs ("새로",
// "돌아", "산다", "차다"), so they take only plain noun particles.
const NOUN_PARTICLES = new Set(['', '이', '가', '은', '는', '을', '를', '에', '도', '들', '의', '에서', '처럼']);
/** The keyword a whole word stands for. */
export function keywordOf(text) {
  let best = null;
  for (const word of Object.keys(WORDS)) {
    if (text.startsWith(word) && (FIRST.has(word) ? PARTICLES : NOUN_PARTICLES).has(text.slice(word.length)) && (!best || word.length > best.length)) best = word;
  }
  return best;
}
