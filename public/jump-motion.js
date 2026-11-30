// One shared pose for the local DOM cursor and remote canvas cursors.
// The flight follows constant gravity; the final frames absorb the landing.
export const JUMP_DURATION = 480;

export function jumpPose(elapsed) {
  const progress = Math.max(0, Math.min(1, elapsed / JUMP_DURATION));
  const flight = Math.min(1, progress / 0.88);
  const rise = 1.8 * 4 * flight * (1 - flight);
  let width = 1, height = 1;
  if (progress < 0.12) {
    const t = progress / 0.12;
    width = 1.15 - 0.24 * t;
    height = 0.84 + 0.32 * t;
  } else if (progress < 0.3) {
    const t = (progress - 0.12) / 0.18;
    width = 0.91 + 0.09 * t;
    height = 1.16 - 0.16 * t;
  } else if (progress >= 0.75 && progress < 0.88) {
    const t = (progress - 0.75) / 0.13;
    width = 1 + 0.22 * t;
    height = 1 - 0.26 * t;
  } else if (progress >= 0.88) {
    const t = (progress - 0.88) / 0.12;
    width = 1.22 - 0.22 * t;
    height = 0.74 + 0.26 * t;
  }
  return { rise, width, height };
}
