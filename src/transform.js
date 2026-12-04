import { copy, formatEquation, group, materializeGroups, number, product, solved, structuralKey, sum, unit, unwrap } from './ast.js';
import { certainlyNonzero, validDivisors } from './math.js';
import { blockIndex } from './selection.js';

const flip = { '+': '-', '-': '+', '*': '/', '/': '*' };
const fail = message => { throw new Error(message); };
const asTerms = node => node.kind === 'sum' ? node.parts : node.identity && node.value === 0 ? [] : [unit(node)];
const asFactors = node => node.kind === 'product' ? node.parts : node.identity && node.value === 1 ? [] : [unit(node, '*')];

function transpose(eq, blocks, to) {
  const from = to === 'left' ? 'right' : 'left';
  if (blocks.some(block => block.side !== from)) fail(to === 'left' ? '右辺のブロックを選んでください。' : '左辺のブロックを選んでください。');
  const source = eq[from];
  const target = eq[to];
  if (blocks.length === 1 && blocks[0].id === from) {
    return { ...eq, [from]: number(0, true), [to]: sum([...asTerms(target),
      unit(source.kind === 'sum' ? group(source) : source, '-')]) };
  }
  const ids = new Set(blocks.map(block => block.id));
  if (blocks.every(block => asTerms(source).some(({node}) => node.id === block.id))) {
    const terms = asTerms(source);
    return { ...eq, [from]: sum(terms.filter(({node}) => !ids.has(node.id))),
      [to]: sum([...asTerms(target), ...terms.filter(({node}) => ids.has(node.id)).map(part => unit(part.node, flip[part.op]))]) };
  }
  if (source.kind !== 'product' || !blocks.every(block => block.parent?.id === source.id)) {
    fail(blocks.some(block => block.parent?.kind === 'group') ? 'カッコの内側にある項は直接移項できません。' :
      '同じ辺の最上位の項か、辺全体にかかる乗除算要素を選んでください。');
  }
  const moving = source.parts.filter(({node}) => ids.has(node.id));
  const guards = [...new Map([...eq.guards, ...moving.filter(part => part.op === '/').map(part => part.node)]
    .map(node => [structuralKey(node), node])).values()];
  if (moving.some(part => part.op === '*' && !certainlyNonzero(part.node, guards))) {
    fail('0になり得る式で両辺を割ることはできません。');
  }
  const remaining = source.parts.filter(({node}) => !ids.has(node.id));
  const rest = product(remaining);
  return { ...eq, guards, [from]: remaining.length === 1 ? unwrap(rest) : rest,
    [to]: product([...asFactors(target).map(part => unit(part.node.kind === 'sum' ? group(part.node) : part.node, part.op)),
      ...moving.map(part => unit(part.node, flip[part.op]))]) };
}

function replace(node, id, transform) {
  if (node.id === id) return transform(node);
  if (node.kind === 'group') {
    const inner = replace(node.inner, id, transform);
    return inner === node.inner ? node : { ...node, inner };
  }
  if (!node.parts) return node;
  let changed = false;
  const parts = node.parts.map(part => {
    const child = replace(part.node, id, transform);
    if (child === part.node) return part;
    changed = true;
    return unit(child, part.op);
  });
  return changed ? { ...node, parts } : node;
}

function distribute(parent, position, inner, links) {
  const division = parent.parts[position].op === '/';
  if (inner.kind === 'sum') {
    if (division) fail('除数の加減算には分配法則を使えません。');
    return sum(inner.parts.map((term, i) => unit(product(parent.parts.flatMap((factor, j) => {
      if (j !== position) return [i === 0 ? factor : unit(copy(factor.node, links), factor.op)];
      return asFactors(term.node);
    })), term.op)));
  }
  const factors = asFactors(inner).map(part => unit(part.node, division ? flip[part.op] : part.op));
  return product([...parent.parts.slice(0, position), ...factors, ...parent.parts.slice(position + 1)]);
}

function expandGroups(eq, blocks, links) {
  if (blocks.some(block => block.node.kind !== 'group' || block.id === block.side)) fail('カッコの端を押して、カッコ全体を選んでください。');
  // Resolve each ID again because a previous independent expansion can change its parent.
  let next = eq;
  const aliases = new Map(blocks.map(block => [block.id, [block.id]]));
  for (const original of blocks) {
    for (const id of aliases.get(original.id)) {
      const index = blockIndex(next);
      const block = index.get(id);
      if (!block) fail('選んだカッコは一括で分解できません。');
      const { side, parent, node, position } = block;
      const base = next[side];
      const previousLinks = links.length;
      let root;
      if (parent.kind === 'product') {
        const owner = index.get(parent.id);
        const expanded = distribute(owner.node, position, node.inner, links);
        if (expanded.kind === 'sum' && owner.parent.kind === 'sum') {
          root = replace(base, owner.parent.id, additive => {
            const sign = additive.parts[owner.position].op;
            return { ...additive, parts: additive.parts.flatMap((part, i) => i !== owner.position ? [part] :
              expanded.parts.map(p => unit(p.node, sign === '-' ? flip[p.op] : p.op))) };
          });
        } else root = replace(base, parent.id, () => expanded);
      } else if (parent.kind === 'sum') {
        root = replace(base, parent.id, additive => sum(additive.parts.flatMap((part, i) =>
          i !== position ? [part] : asTerms(node.inner).map(p => unit(p.node, part.op === '-' ? flip[p.op] : p.op)))));
      } else root = replace(base, node.id, () => node.inner);
      next = { ...next, [side]: root };
      for (const [originalId, targets] of aliases) {
        const clones = links.slice(previousLinks).filter(([source]) => targets.includes(source)).map(([, target]) => target);
        if (clones.length) aliases.set(originalId, [...targets, ...clones]);
      }
    }
  }
  return next;
}

function gatherCommon(eq, blocks, index, links) {
  const factors = blocks.map(block => {
    if (block.parent?.kind === 'product') return { block, holder: index.get(block.parent.id), op: block.op };
    return { block, holder: block, op: '*' };
  });
  const first = factors[0];
  if (first.holder.parent?.kind !== 'sum' ||
    !factors.every(({block, holder, op}) => holder.parent?.id === first.holder.parent.id &&
      op === first.op && structuralKey(block.node) === structuralKey(first.block.node)) ||
    new Set(factors.map(({holder}) => holder.id)).size !== blocks.length) return null;
  factors.sort((a, b) => a.holder.position - b.holder.position);
  const anchor = factors[0];
  const sign = anchor.holder.op;
  const inside = factors.map(({block, holder}) => {
    const remaining = holder === block ? [] : holder.node.parts.filter(part => part.node.id !== block.id);
    return unit(product(remaining), sign === holder.op ? '+' : '-');
  });
  const parens = group(sum(inside));
  const outside = unit(anchor.block.node, anchor.op);
  const combined = product(anchor.op === '*' && anchor.block.position === 0 && anchor.holder !== anchor.block ?
    [outside, unit(parens, '*')] : [unit(parens, '*'), outside]);
  const removed = new Set(factors.map(({holder}) => holder.id));
  for (const {block} of factors.slice(1)) links.push([block.id, anchor.block.id]);
  const root = replace(eq[first.holder.side], first.holder.parent.id, node => sum(node.parts.flatMap(part => {
    if (part.node.id === anchor.holder.id) return [unit(combined, sign)];
    return removed.has(part.node.id) ? [] : [part];
  })));
  return { ...eq, [first.holder.side]: root };
}

function grouping(eq, blocks) {
  if (blocks.length < 2 || blocks.some(block => block.side !== blocks[0].side)) fail('同じ辺のブロックを2つ以上選んでください。');
  const { side, parent } = blocks[0];
  if (!['sum', 'product'].includes(parent?.kind) || !blocks.every(block => block.parent?.id === parent.id)) {
    fail('同じ階層の項や乗除算要素、または共通因数を選んでください。');
  }
  const ids = new Set(blocks.map(block => block.id));
  return { ...eq, [side]: replace(eq[side], parent.id, node => {
    const selected = node.parts.filter(part => ids.has(part.node.id));
    const op = selected[0].op;
    // Factoring a division across the group inverts every selected operator.
    // An original multiplier may become a divisor only if it cannot be zero.
    if (op === '/' && selected.some(part => part.op === '*' && !certainlyNonzero(part.node, eq.guards))) {
      fail('0になり得る因数を除数の内側にまとめることはできません。');
    }
    const inside = selected.map(part => unit(part.node, node.kind === 'sum' ?
      (part.op === op ? '+' : '-') : (op === '/' ? flip[part.op] : part.op)));
    const grouped = unit(group(node.kind === 'sum' ? sum(inside) : product(inside)), op);
    const parts = node.parts.flatMap(part => part === selected[0] ? [grouped] :
      ids.has(part.node.id) ? [] : [part]);
    return node.kind === 'sum' ? sum(parts) : product(parts);
  }) };
}

function reorder(eq, source, destination) {
  if (!destination || source.id === destination.id || source.parent?.id !== destination.parent?.id ||
      !['sum', 'product'].includes(source.parent?.kind)) fail('同じ階層の項に重ねてください。');
  return { ...eq, [source.side]: replace(eq[source.side], source.parent.id, node => {
    const parts = [...node.parts];
    const [part] = parts.splice(source.position, 1);
    parts.splice(destination.position, 0, part);
    if (node.kind === 'product' && parts[0].op === '/') fail('先頭に除数を置くことはできません。');
    return { ...node, parts };
  }) };
}

export function transform(eq, action, ids = [], destinationId) {
  const index = blockIndex(eq);
  const blocks = [...new Set(ids)].map(id => index.get(id));
  const links = [];
  if (!blocks.length && action !== 'swap') return { prompt: true, error: '変形するブロックを選んでください。' };
  try {
    if (!validDivisors(eq)) fail('0で割る式には変形を適用できません。');
    for (const block of blocks) {
      if (!block) fail('選択をやり直してください。');
      for (let parent = block.parent; parent; parent = index.get(parent.id).parent) {
        if (ids.includes(parent.id)) fail('選択範囲が重なっています。');
      }
    }
    let next;
    switch (action) {
      case 'left':
      case 'right': next = transpose(eq, blocks, action); break;
      case 'expand': next = expandGroups(eq, blocks, links); break;
      case 'gather': {
        if (blocks.length < 2 || blocks.some(block => block.side !== blocks[0].side)) {
          fail('同じ辺のブロックを2つ以上選んでください。');
        }
        const common = gatherCommon(eq, blocks, index, links);
        if (common && blocks.every(block => block.parent.id === blocks[0].parent.id)) {
          const grouped = grouping(eq, blocks);
          return { choices: [
            { action: 'gather-group', label: formatEquation(grouped) },
            { action: 'gather-factor', label: formatEquation(common) }
          ] };
        }
        next = common ?? grouping(eq, blocks);
        break;
      }
      case 'gather-group': next = grouping(eq, blocks); break;
      case 'gather-factor':
        if (blocks.length < 2) fail('共通因数を2つ以上選んでください。');
        next = gatherCommon(eq, blocks, index, links);
        if (!next) fail('共通因数を選んでください。');
        break;
      case 'swap': next = { ...eq, left: eq.right, right: eq.left }; break;
      case 'reorder': next = reorder(eq, blocks[0], index.get(destinationId)); break;
      default: fail('操作を確認してください。');
    }
    next = { ...next, left: materializeGroups(next.left), right: materializeGroups(next.right) };
    if (!validDivisors(next)) fail('0で割る式には変形できません。');
    const after = blockIndex(next);
    const movements = [...links];
    const removed = [];
    for (const id of index.keys()) {
      if (id === 'left' || id === 'right') continue;
      if (after.has(id)) movements.push([id, id]);
      else if (!links.some(([from]) => from === id)) removed.push(id);
    }
    const added = [...after.keys()].filter(id => !index.has(id) && !links.some(([, to]) => to === id));
    return { equation: next, solved: solved(next), animation: { action, movements, removed, added, selected: ids } };
  } catch (error) {
    return { error: error.message };
  }
}

export const diagnostic = result => result.equation ? formatEquation(result.equation) : result.error;
