// Basic-jamo arithmetic for keyboards that edit Hangul by replacement
// (delete the last character, insert the recomposed one) instead of
// composition events. Compound vowels and finals split into the keys typed.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const PAIRS = {
  ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ',
  ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ'
};
const JOIN = Object.fromEntries(Object.entries(PAIRS).map(([whole, parts]) => [parts, whole]));
const isVowel = jamo => JUNG.includes(jamo);
const split = jamo => (jamo ? [...(PAIRS[jamo] || jamo)] : []);

export function isHangul(ch) {
  const code = ch?.codePointAt(0);
  return (code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3131 && code <= 0x3163);
}

/** One Hangul character as the basic keys that produce it, or null. */
export function decompose(ch) {
  if (!ch || [...ch].length !== 1 || !isHangul(ch)) return null;
  const code = ch.codePointAt(0) - 0xac00;
  if (code < 0) return split(ch);
  return [CHO[Math.floor(code / 588)], ...split(JUNG[Math.floor((code % 588) / 28)]), ...split(JONG[code % 28])];
}

/** The text a 2-set keyboard shows for a sequence of basic keys. */
export function compose(keys) {
  let out = '', cho = '', jung = '', jong = '';
  const syllable = () => String.fromCodePoint(0xac00 + (CHO.indexOf(cho) * 21 + JUNG.indexOf(jung)) * 28 + JONG.indexOf(jong));
  const flush = () => {
    out += cho && jung ? syllable() : cho || jung || '';
    cho = jung = jong = '';
  };
  for (const key of keys) {
    if (isVowel(key)) {
      if (jong) {
        const parts = split(jong), moved = parts.pop();
        jong = JOIN[parts.join('')] || parts.join('');
        flush();
        cho = moved; jung = key;
      } else if (jung && JOIN[jung + key]) jung = JOIN[jung + key];
      else if (cho && !jung) jung = key;
      else { flush(); jung = key; }
    } else if (cho && jung && !jong && JONG.includes(key)) jong = key;
    else if (jong && JOIN[jong + key]) jong = JOIN[jong + key];
    else { flush(); cho = key; }
  }
  flush();
  return out;
}

export const startsWith = (keys, prefix) => prefix.length <= keys.length && prefix.every((key, i) => keys[i] === key);
