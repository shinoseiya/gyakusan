import { children, format, prefix } from './ast.js';

export function blockIndex(eq) {
  const index = new Map();
  function add(node, parent, side, op = '', position = 0) {
    const block = { id: node.id, node, side, parent, op, position,
      label: prefix(parent.kind, op, position) + format(node) };
    index.set(block.id, block);
    children(node).forEach((part, i) => add(part.node, { id: node.id, kind: node.kind }, side, part.op, i));
  }
  for (const side of ['left', 'right']) {
    index.set(side, { id: side, node: eq[side], side, parent: null, label: format(eq[side]) });
    add(eq[side], { id: side, kind: 'side' }, side);
  }
  return index;
}
export class Selection {
  constructor(index) { this.index = index; this.clear(); }
  clear() {
    const changed = Boolean(this.ids?.length);
    this.ids = [];
    this.path = [];
    return changed;
  }
  isAncestor(parent, id) {
    for (let block = this.index.get(id); block?.parent; block = this.index.get(block.parent.id)) {
      if (block.parent.id === parent) return true;
    }
    return false;
  }
  toggle(id) {
    if (!this.index.has(id)) return false;
    this.path = [];
    if (this.ids.includes(id)) this.ids = this.ids.filter(selected => selected !== id);
    else this.ids = [...this.ids.filter(selected => !this.isAncestor(id, selected) && !this.isAncestor(selected, id)), id];
    return true;
  }
  expand() {
    if (this.ids.length !== 1) return false;
    let parent = this.index.get(this.ids[0]).parent;
    if (!parent) return false;
    const container = this.index.get(parent.id).parent;
    // A chain inside parentheses or spanning a side shares its visible scope with that boundary.
    if (['sum', 'product'].includes(parent.kind) && ['side', 'group'].includes(container?.kind)) parent = container;
    this.path.push(this.ids[0]);
    this.ids = [parent.id];
    return true;
  }
  shrink() {
    if (this.ids.length !== 1 || !this.path.length) return false;
    this.ids = [this.path.pop()];
    return true;
  }
}
