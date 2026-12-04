import { children, formatEquation, parseEquation, solved } from './ast.js';
import { verifyProblem } from './math.js';
import { transform } from './transform.js';

export const categories = {
  add: '加減算', multiply: '乗除算', subtractor: '減数の逆算', divisor: '除数の逆算',
  mixed: '四則混合', expand: 'カッコの分解', gather: 'カッコへのまとめ',
  batch: '一括移項', nested: '多重カッコ', repeat: '複数の未知数',
  grouped: 'カッコを含む式', complex: '複合逆算'
};
export const practiceCategories = Object.keys(categories).slice(0, 10);
export const difficulty = {
  easy: { label: '初級', mix: { add: 6, multiply: 5, subtractor: 3, divisor: 2, mixed: 4 } },
  medium: { label: '中級', mix: { add: 2, multiply: 2, subtractor: 1, divisor: 1,
    mixed: 2, batch: 2, grouped: 4, expand: 1, gather: 2, complex: 3 } },
  hard: { label: '上級', mix: { mixed: 2, batch: 2, nested: 6, repeat: 8, complex: 2 } }
};
export const fixedSeed = 'gyakusan-classic-v1';
export const randomSeed = () => Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join('-');
function seeded(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return (low, high) => {
    state = (state + 0x6D2B79F5) | 0;
    let hash = Math.imul(state ^ state >>> 15, 1 | state);
    hash = hash + Math.imul(hash ^ hash >>> 7, 61 | hash) ^ hash;
    return low + Math.floor(((hash ^ hash >>> 14) >>> 0) / 4294967296 * (high - low + 1));
  };
}

const L = (...path) => ['left', ...path];
const R = (...path) => ['right', ...path];
const right = (...paths) => ['right', ...paths];
const left = (...paths) => ['left', ...paths];
const expand = (...paths) => ['expand', ...paths];
const gather = (...paths) => ['gather', ...paths];
const swap = ['swap'];

function template(category, random) {
  let x = random(2, 15);
  const a = random(2, 9), b = random(2, 8), m = random(2, 6), n = random(2, 5);
  const variant = random(0, 1);
  let source, route;
  switch (category) {
    case 'add':
      source = variant ? `□-${a}=${x-a}` : `□+${a}=${x+a}`;
      route = [right(L(1))]; break;
    case 'multiply':
      if (variant) x = m * n;
      source = variant ? `□/${m}=${n}` : `□*${m}=${x*m}`;
      route = [right(L(1))]; break;
    case 'subtractor':
      source = `${x+a}-□=${a}`;
      route = [right(L(1)), left(R(0)), swap]; break;
    case 'divisor':
      source = `${x*m}/□=${m}`;
      route = [right(L(1)), left(R(0)), swap]; break;
    case 'mixed':
      if (variant) x = m * n;
      source = variant ? `□/${m}+${a}=${n+a}` : `□*${m}-${a}=${x*m-a}`;
      route = [right(L(1)), right(L(1))]; break;
    case 'batch':
      source = variant ? `${a}+□*${m}-${b}=${a+x*m-b}` : `□*${m}*${n}=${x*m*n}`;
      route = variant ? [right(L(0), L(2)), right(L(1))] : [right(L(2), L(1))]; break;
    case 'grouped':
      if (variant) x = m * n - a + m;
      source = variant ? `(□+${a})/${m}=${n+1}` : `(□+${a})*${m}=${(x+a)*m}`;
      if (x <= 0) { x += m * 5; source = `(□+${a})/${m}=${n+6}`; }
      route = [right(L(1)), right(L(1))]; break;
    case 'expand':
      if (variant) {
        source = `${a}-(□-${b})=${a-x+b}`;
        route = [expand(L(1)), right(L(1)), left(R(0)), swap];
      } else {
        source = `(□+${a})*${m}=${(x+a)*m}`;
        route = [expand(L(0)), right(L(1)), right(L(1))];
      }
      break;
    case 'gather':
      source = variant ? `□*${m}-${a}*${m}=${(x-a)*m}` : `□*${m}+${a}*${m}=${(x+a)*m}`;
      route = [gather(L(0,1), L(1,1)), right(L(1)), right(L(1))]; break;
    case 'complex':
      if (variant) {
        source = `${(x+a)*m}/(□+${a})=${m}`;
        route = [right(L(1)), left(R(0)), swap, right(L(1))];
      } else {
        source = `(□+${a})*${m}-${b}=${(x+a)*m-b}`;
        route = [right(L(1)), right(L(1)), right(L(1))];
      }
      break;
    case 'nested': {
      const t = (x+a)*m;
      source = variant ? `((□+${a})*${m}-${b})*${n}=${(t-b)*n}` : `${t+b}-((□+${a})*${m})=${b}`;
      route = variant ? [right(L(1)), right(L(1)), right(L(1)), right(L(1))] :
        [expand(L(1)), right(L(1)), left(R(0)), swap, right(L(1)), right(L(1))];
      break;
    }
    case 'repeat': {
      const large = m+n;
      source = variant ? `(□+${a})*${large}=□*${m}+${x*n+a*large}` : `□*${m}+□*${n}=${x*(m+n)}`;
      route = variant ? [expand(L(0)), left(R(0)), right(L(1)), gather(L(0,0), L(1,0)), right(L(1))] :
        [gather(L(0,0), L(1,0)), right(L(1))];
      break;
    }
    default: throw new Error('問題分類を確認してください');
  }
  return { source, route, solution: x };
}
export function followRoute(eq, route) {
  for (const [action, ...paths] of route) {
    const ids = paths.map(([side, ...path]) => path.reduce((node, i) => children(node)[i].node, eq[side]).id);
    const result = transform(eq, action, ids);
    if (!result.equation) throw new Error(`${formatEquation(eq)} ${action} ${result.error}`);
    eq = result.equation;
  }
  return eq;
}
function generate(category, random, seen) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { source, route, solution } = template(category, random);
    const equation = parseEquation(source);
    const printed = formatEquation(equation);
    if (seen.has(printed) || !verifyProblem(equation, solution)) continue;
    const final = followRoute(equation, route);
    if (!solved(final)) throw new Error(`参考手順でクリアできません ${printed}`);
    seen.add(printed);
    return { equation, source: printed, category, reference: route.length, route, solution };
  }
  throw new Error('問題の生成に失敗しました。');
}
export function makeCourse(level, seed) {
  const random = seeded(`v1/${level}/${seed}`);
  const slots = Object.entries(difficulty[level].mix).flatMap(([type, count]) => Array(count).fill(type));
  for (let i = slots.length - 1; i > 0; i--) {
    const j = random(0, i);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const seen = new Set();
  return slots.map(category => generate(category, random, seen));
}
export function makePractice(category, seed = randomSeed()) {
  return generate(category, seeded(seed), new Set());
}
