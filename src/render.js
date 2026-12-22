import { children, decorate, formatEquation, prefix, variableOf, variableSymbol } from './ast.js';

export function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function formulaHTML(eq, formulaId = 'formula') {
  function render(node, parent = '', op = '', i = 0) {
    const sign = prefix(parent, op, i);
    const token = (text, options = '') => `<button type="button" class="token ${options}" data-pick="${node.id}">${text}</button>`;
    let content;
    if (node.kind === 'group') {
      content = token(sign + '(', 'edge') + render(node.inner) + token(')', 'edge');
    } else if (node.parts) {
      const chain = node.parts.map((part, j) => render(part.node, node.kind, part.op, j)).join('');
      const leading = node.kind === 'product' && children(node)[0].op === '/' ? '1' : '';
      if (decorate(node, parent, op, i)) content = token(sign + '(', 'edge') + leading + chain + token(')', 'edge');
      else content = (sign ? `<span aria-hidden="true">${sign}</span>` : '') + leading + chain;
    } else content = token(sign + (node.kind === 'unknown' ? variableSymbol(node) : node.value), node.kind === 'unknown' ? 'unknown variable-' + variableOf(node) : '');
    return `<span class="block" data-block="${node.id}">${content}</span>`;
  }
  return `<div class="formula ${formatEquation(eq).length > 23 ? 'dense' : ''}" id="${formulaId}" role="group" aria-label="${escapeHTML(formatEquation(eq))}">
    <span class="block" data-block="left">${render(eq.left)}</span>
    <button class="equals" type="button" data-action="swap" aria-label="等号。左辺と右辺を入れ替える">＝</button>
    <span class="block" data-block="right">${render(eq.right)}</span>
  </div>`;
}
export function paintSelection(root, selection) {
  const selected = new Set(selection.ids);
  for (const node of root.querySelectorAll('[data-block]')) node.classList.toggle('selected', selected.has(node.dataset.block));
  for (const button of root.querySelectorAll('[data-pick]')) {
    const id = button.dataset.pick;
    const active = selected.has(id) || selection.ids.some(key => selection.isAncestor(key, id));
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', selection.index.get(id).label);
  }
}
