const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const timing = { standard: 250, slow: 650 };

export function capture(root) {
  const blocks = new Map();
  for (const element of root.querySelectorAll('[data-block]')) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    blocks.set(element.dataset.block, { element, rect, text: element.textContent, font: style.font, spacing: style.letterSpacing });
  }
  return blocks;
}
const isLeaf = data => !data.element.querySelector('[data-block]');
const delay = duration => new Promise(resolve => setTimeout(resolve, duration));

export async function animate(root, before, info, duration) {
  if (reduced()) { await delay(duration); return; }
  const after = capture(root);
  const layer = document.createElement('div');
  layer.className = 'motion-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const selected = new Set(info.selected);
  const emphasized = new Set(info.movements.filter(([a, b]) => a !== b).flat());
  const flights = [];
  for (const [a, b] of info.movements) {
    const start = before.get(a), end = after.get(b);
    if (!start || !end) continue;
    if (info.action === 'swap' && !isLeaf(end)) continue;
    if (!isLeaf(end) && !selected.has(a) && !emphasized.has(a)) continue;
    if ([...selected].some(id => id !== a && before.get(id)?.element.contains(start.element) &&
      info.movements.some(([from]) => from === id) && id !== 'left' && id !== 'right')) continue;
    if (start.text === end.text && Math.abs(start.rect.left - end.rect.left) < 1 && Math.abs(start.rect.top - end.rect.top) < 1) continue;
    flights.push({ start, end, active: selected.has(a) || emphasized.has(a) ||
      [...selected].some(id => before.get(id)?.element.contains(start.element)) });
  }
  const hidden = new Set();
  const equals = root.querySelector('.equals')?.getBoundingClientRect();
  for (const flight of flights) {
    const { start, end, active } = flight;
    const covered = flights.some(parent => parent !== flight && parent.start.element !== start.element &&
      parent.start.element.contains(start.element) && parent.end.element.contains(end.element));
    if (covered) continue;
    const clone = document.createElement('span');
    clone.className = `motion-token${active ? ' active' : ''}`;
    clone.textContent = start.text;
    const a = start.rect, b = end.rect;
    Object.assign(clone.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`,
      font: start.font, letterSpacing: start.spacing });
    layer.append(clone);
    end.element.classList.add('displaced');
    hidden.add(end.element);
    const dx = b.left - a.left, dy = b.top - a.top;
    const rise = active ? 17 : 0;
    clone.animate([
      { transform: 'translate(0, 0)', opacity: 1 },
      { transform: `translate(${dx * .5}px, ${dy * .5 - rise}px)`, opacity: 1, offset: .5 },
      { transform: `translate(${dx}px, ${dy}px)`, opacity: .68 }
    ], { duration, easing: 'ease-in-out', fill: 'forwards' });
    if (start.text !== end.text) {
      const crossing = dx && equals ? (equals.left + equals.width / 2 - a.left - a.width / 2) / dx : .5;
      const fraction = ['left', 'right'].includes(info.action) && crossing > 0 && crossing < 1 ? crossing : .5;
      setTimeout(() => { clone.textContent = end.text; }, duration * fraction);
    }
  }
  if (info.action === 'expand') for (const id of info.removed) {
    const start = before.get(id);
    const edges = start?.element.querySelectorAll(':scope > .edge');
    if (!edges?.length) continue;
    for (const edge of edges) {
      // The original DOM is detached, so derive the endpoint from the saved block rectangle.
      const left = edge === edges[0] ? start.rect.left : start.rect.right - 14;
      const clone = document.createElement('span');
      clone.className = 'motion-token active';
      clone.textContent = edge.textContent;
      Object.assign(clone.style, { left: `${left}px`, top: `${start.rect.top}px`, height: `${start.rect.height}px`, font: start.font });
      layer.append(clone);
      clone.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-12px)' }], { duration, fill: 'forwards' });
    }
  }
  for (const id of info.added) {
    const data = after.get(id);
    for (const edge of data?.element.querySelectorAll(':scope > .edge') ?? []) {
      edge.animate([{ opacity: 0, transform: 'scale(.72)' }, { opacity: 1, transform: 'scale(1)' }], { duration, fill: 'both' });
    }
  }
  await delay(duration);
  hidden.forEach(element => element.classList.remove('displaced'));
  layer.remove();
}
