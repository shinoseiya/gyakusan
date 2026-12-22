let nextId = 0;
const make = (kind, props = {}) => ({ kind, id: String(++nextId), ...props });
export const number = (value, identity = false) => make('number', { value, identity });
export const unknown = (variable = 'x') => make('unknown', { variable });
export const variableOf = node => node.variable ?? 'x';
export const variableSymbol = node => variableOf(node) === 'y' ? '△' : '□';
export const group = inner => make('group', { inner });
export const unit = (node, op = '+') => ({ node, op });
export const sum = parts => {
  if (!parts.length) return number(0, true);
  if (parts.length === 1 && parts[0].op === '+') return parts[0].node;
  return make('sum', { parts });
};
export const product = parts => {
  if (!parts.length) return number(1, true);
  if (parts.length === 1 && parts[0].op === '*') return parts[0].node;
  return make('product', { parts });
};
export const unwrap = node => node.kind === 'group' ? node.inner : node;
export function children(node) {
  if (node.kind === 'group') return [unit(node.inner, '')];
  return node.parts ?? [];
}
export const containsUnknown = node => node.kind === 'unknown' || children(node).some(part => containsUnknown(part.node));
export const symbols = { '+': '＋', '-': '−', '*': '×', '/': '÷' };
export function decorate(node, parentKind, op, index) {
  if (parentKind === 'sum' && node.kind === 'sum') return true;
  return parentKind === 'product' && (node.kind === 'sum' ||
    (node.kind === 'product' && (op === '/' || (index > 0 && node.parts.some(part => part.op === '/')))));
}
export function materializeGroups(node) {
  if (node.kind === 'group') {
    const inner = materializeGroups(node.inner);
    return inner === node.inner ? node : { ...node, inner };
  }
  if (!node.parts) return node;
  const parts = node.parts.map((part, index) => {
    const child = materializeGroups(part.node);
    if (decorate(child, node.kind, part.op, index)) return unit(group(child), part.op);
    return child === part.node ? part : unit(child, part.op);
  });
  return parts.every((part, index) => part === node.parts[index]) ? node : { ...node, parts };
}
export function prefix(kind, op, index) {
  return index === 0 && (op === '+' || op === '*') ? '' : (symbols[op] ?? '');
}
export function format(node) {
  if (node.kind === 'unknown') return variableSymbol(node);
  if (node.kind === 'number') return String(node.value);
  if (node.kind === 'group') return `(${format(node.inner)})`;
  const leading = node.kind === 'product' && node.parts[0].op === '/' ? '1' : '';
  return leading + node.parts.map(({node: child, op}, i) => {
    const content = format(child);
    return prefix(node.kind, op, i) + (decorate(child, node.kind, op, i) ? `(${content})` : content);
  }).join('');
}
export const formatEquation = eq => `${format(eq.left)}＝${format(eq.right)}`;
export function structuralKey(node) {
  if (node.kind === 'group') return structuralKey(node.inner);
  if (node.kind === 'number') return String(node.value);
  if (node.kind === 'unknown') return variableOf(node);
  return `${node.kind}[${node.parts.map(({op, node: child}) => op + structuralKey(child)).join(',')}]`;
}
export function visit(node, fn) {
  fn(node);
  children(node).forEach(({node: child}) => visit(child, fn));
}
export function divisors(...nodes) {
  const result = [];
  nodes.forEach(root => visit(root, node => {
    if (node.kind === 'product') node.parts.forEach(part => {
      if (part.op === '/') result.push(part.node);
    });
  }));
  return result;
}
export const equation = (left, right) => ({
  kind: 'equation', operator: '=', left, right, guards: divisors(left, right).filter(containsUnknown)
});
export const solved = eq => eq.left.kind === 'unknown' && !containsUnknown(eq.right);
export function copy(node, links) {
  let result = { ...node, id: String(++nextId) };
  if (node.kind === 'group') result = { ...result, inner: copy(node.inner, links) };
  if (node.parts) result = { ...result, parts: node.parts.map(part => ({ ...part, node: copy(part.node, links) })) };
  links.push([node.id, result.id]);
  return result;
}
export function parseEquation(input) {
  const source = input.replace(/[\s]/g, '').replace(/[＋−×÷＝（）]/g, c => ({'＋':'+','−':'-','×':'*','÷':'/','＝':'=','（':'(','）':')'})[c]);
  let index = 0;
  const peek = () => source[index];
  function atom() {
    if (peek() === '(') {
      index++;
      const inner = expression();
      if (source[index++] !== ')') throw new SyntaxError('閉じカッコが必要です');
      return group(inner);
    }
    if (peek() === '□' || peek() === '△') { return unknown(source[index++] === '△' ? 'y' : 'x'); }
    const digits = /^\d+/.exec(source.slice(index))?.[0];
    if (!digits || !Number.isSafeInteger(Number(digits))) throw new SyntaxError('整数、□、またはカッコが必要です');
    index += digits.length;
    return number(Number(digits));
  }
  function chain(read, operators, build, leading) {
    const parts = [unit(read(), leading)];
    while (peek() && operators.includes(peek())) {
      const op = source[index++];
      parts.push(unit(read(), op));
    }
    return build(parts);
  }
  const term = () => chain(atom, '*/', product, '*');
  function expression() {
    const sign = peek() === '-' ? source[index++] : '+';
    return chain(term, '+-', sum, sign);
  }
  const left = expression();
  if (source[index++] !== '=') throw new SyntaxError('等号が必要です');
  const right = expression();
  if (index !== source.length) throw new SyntaxError('式の末尾を確認してください');
  return equation(left, right);
}
