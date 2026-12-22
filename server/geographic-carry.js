// Keep fractional translation out of the public cell and participant records.
// One representative per connected patch is sufficient. Replacing that cell
// releases the old hint, just as writing a new line starts at integer cells.
export const residual = new WeakMap();
export const idleAnchor = new WeakMap();
