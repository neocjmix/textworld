// One footprint for clipping, avoiding ink and drawing. No layout reads while
// panning. The label stays horizontal and only the nib turns with the ray.
const height = 20;
const tipSpace = 12;
export const rimY = height / 2 + tipSpace;
export function rimCaption({label, count}) {
  return label || (count > 1 ? count > 99 ? '99+' : String(count) : '');
}
export function rimWidth(p) {
  const text = rimCaption(p);
  if (!text) return height;
  return p.label ? 26 + Math.min(98, text.length * 11) : 22 + 8 * text.length;
}
export const rimX = p => rimWidth(p) / 2 + tipSpace;

// Intersect the ray with the capsule enlarged by the gap to the nib.
// At a diagonal either the straight side or the rounded end comes first.
export function tipDistance(width, angle) {
  const half = (width - height) / 2, radius = height / 2 + 5;
  const x = Math.abs(Math.cos(angle)), y = Math.abs(Math.sin(angle));
  if (half * y >= radius * x) return radius / y;
  return half * x + Math.sqrt(Math.max(0, radius ** 2 - (half * y) ** 2));
}

export function createRim(classes) {
  const node = document.createElement('div');
  node.className = 'rim-sign ' + classes;
  const tag = document.createElement('div');
  tag.className = 'rim-tag';
  tag.append(document.createElement('b'), document.createElement('i'), document.createElement('small'));
  node.append(tag);
  return node;
}

export function paintRim(node, p, scale = 1) {
  const tag = node.firstChild, text = rimCaption(p), width = rimWidth(p);
  node.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
  tag.style.width = width + 'px';
  tag.style.left = -width / 2 + 'px';
  tag.firstChild.style.transform = p.label ? 'rotate(45deg)' : 'scale(' + scale.toFixed(2) + ')';
  if (tag.lastChild.textContent !== text) tag.lastChild.textContent = text;
  tag.firstChild.nextSibling.style.transform = 'rotate(' + p.angle.toFixed(4) + 'rad) translateX(' +
    tipDistance(width, p.angle).toFixed(1) + 'px)';
}
