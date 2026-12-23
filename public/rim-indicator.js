// Keep captions horizontal. Only the chevron turns with the ray.
const tipSpace = 13;
export const rimY = 7 + tipSpace;
export function rimCaption({label, count}) {
  return label || (count > 1 ? count > 99 ? '99+' : String(count) : '');
}
export function rimWidth(p) {
  const text = rimCaption(p);
  return p.label ? Math.min(98, text.length * 11) : 8 * text.length;
}
export const rimX = p => rimWidth(p) / 2 + tipSpace;

// A single person's arrow sits directly on the anchor. Otherwise stop
// just outside the text rectangle without measuring layout during a pan.
export function tipDistance(width, angle) {
  if (!width) return 0;
  return Math.min((width / 2 + 6) / Math.abs(Math.cos(angle)), 13 / Math.abs(Math.sin(angle)));
}

export function createRim(classes) {
  const node = document.createElement('div');
  node.className = 'rim-sign ' + classes;
  const tag = document.createElement('div');
  tag.className = 'rim-tag';
  tag.append(document.createElement('i'), document.createElement('small'));
  node.append(tag);
  return node;
}

export function paintRim(node, p, scale = 1) {
  const tag = node.firstChild, text = rimCaption(p), width = rimWidth(p);
  node.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
  tag.style.width = width + 'px';
  tag.style.left = -width / 2 + 'px';
  if (tag.lastChild.textContent !== text) tag.lastChild.textContent = text;
  tag.firstChild.style.transform = 'rotate(' + p.angle.toFixed(4) + 'rad) translateX(' +
    tipDistance(width, p.angle).toFixed(1) + 'px) scale(' + scale.toFixed(2) + ')';
}
