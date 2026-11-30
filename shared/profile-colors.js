// Stable palette IDs are persisted in the world database. Never reorder them.
export const PROFILE_COLORS = Object.freeze([
  { name: '검정', ink: '#303030', cursor: '#d6d6d6' },
  { name: '빨강', ink: '#9b2431', cursor: '#ffd2d4' },
  { name: '주황', ink: '#984900', cursor: '#ffdbb8' },
  { name: '갈색', ink: '#775124', cursor: '#ecdfc5' },
  { name: '올리브', ink: '#5e6400', cursor: '#ebefa4' },
  { name: '초록', ink: '#236638', cursor: '#c6edc9' },
  { name: '청록', ink: '#006863', cursor: '#b4ece5' },
  { name: '파랑', ink: '#235a9c', cursor: '#c5e1ff' },
  { name: '남색', ink: '#39488a', cursor: '#d5ddff' },
  { name: '보라', ink: '#694292', cursor: '#e7d8ff' },
  { name: '자주', ink: '#922d73', cursor: '#ffd6ef' },
  { name: '회색', ink: '#626262', cursor: '#e5e5e5' },
]);
export function profileColor(index) {
  return Number.isInteger(index) && index >= 0 && index < PROFILE_COLORS.length ? PROFILE_COLORS[index] : null;
}
