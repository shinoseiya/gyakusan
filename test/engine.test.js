import test from 'node:test';
import assert from 'node:assert/strict';
import { children, formatEquation, parseEquation, solved } from '../src/ast.js';
import { blockIndex, Selection } from '../src/selection.js';
import { transform } from '../src/transform.js';
import { rational, verifyProblem } from '../src/math.js';

const L = (...path) => ['left', ...path];
const R = (...path) => ['right', ...path];
const get = (eq, selection) => typeof selection === 'string' ? selection :
  selection.slice(1).reduce((node, index) => children(node)[index].node, eq[selection[0]]).id;
const act = (eq, action, ...paths) => transform(eq, action, paths.map(path => get(eq, path)));
function run(source, action, selection, result) {
  const state = act(parseEquation(source), action, ...selection);
  assert.ok(state.equation, state.error);
  assert.equal(formatEquation(state.equation), formatEquation(parseEquation(result)));
  return state;
}

test('移項の四則演算、減数、除数、辺全体', () => {
  run('□+5=20', 'right', [L(1)], '□=20-5');
  run('□-5=20', 'right', [L(1)], '□=20+5');
  run('□*5=20', 'right', [L(1)], '□=20/5');
  run('□/5=20', 'right', [L(1)], '□=20*5');
  run('20-□=5', 'right', [L(1)], '20=5+□');
  run('20/□=5', 'right', [L(1)], '20=5*□');
  run('□+(3*5)=20', 'right', [L(1)], '□=20-(3*5)');
  run('(□+3)*5=20', 'right', [L(1)], '□+3=20/5');
  run('□+5=20', 'left', ['right'], '□+5-20=0');
  run('20=5*□', 'left', [R(0)], '20/5=□');
});

test('一括移項と離れた項、乗除混合では表示順で移動する', () => {
  run('□+5-7=20', 'right', [L(1), L(2)], '□=20-5+7');
  run('8+□*3-5=30', 'right', [L(2), L(0)], '□*3=30-8+5');
  const result = run('□*3*5=60', 'right', [L(2), L(1)], '□=60/3/5');
  assert.equal(result.animation.selected.length, 2);
  assert.ok(result.animation.movements.some(([a, b]) => a === b && a === result.animation.selected[0]));
  run('□*3/5=12', 'right', [L(1), L(2)], '□=12/3*5');
});

test('分配法則・符号・結合法則を使った分解', () => {
  for (const [before, position, after] of [
    ['(□+4)*3', L(0), '□*3+4*3'], ['(□-4)*3', L(0), '□*3-4*3'],
    ['3*(□+4)', L(1), '3*□+3*4'], ['(□+4)/3', L(0), '□/3+4/3'],
    ['20+(□-4)', L(1), '20+□-4'], ['20-(□+4)', L(1), '20-□-4'],
    ['20-(□-4)', L(1), '20-□+4'], ['(□*3)*4', L(0), '□*3*4'],
    ['□/(3*4)', L(1), '□/3/4'], ['□/(3/4)', L(1), '□/3*4'],
    ['20-((□+4)*3)', L(1,0,0), '20-(□*3+4*3)'],
    ['2-(□-1)*3', L(1,0), '2-□*3+1*3']
  ]) run(before + '=60', 'expand', [position], after + '=60');
  run('(□+2)+(5-1)=9', 'expand', [L(0), L(1)], '□+2+5-1=9');
  const result = run('(□+2)*(3+1)=20', 'expand', [L(0), L(1)], '□*3+□*1+2*3+2*1=20');
  assert.ok(result.animation.movements.some(([a, b]) => a !== b));
});

test('共通因数、共通の除数、符号、乗除算要素のまとめ', () => {
  for (const [before, positions, after] of [
    ['□*3+4*3', [L(0,1), L(1,1)], '(□+4)*3'],
    ['□*3-4*3', [L(0,1), L(1,1)], '(□-4)*3'],
    ['□*3+□*5', [L(0,0), L(1,0)], '□*(3+5)'],
    ['□/3+4/3', [L(0,1), L(1,1)], '(□+4)/3'],
    ['20-□-4', [L(1), L(2)], '20-(□+4)'],
    ['20-□+4', [L(1), L(2)], '20-(□-4)'],
    ['□+3+4', [L(1), L(2)], '□+(3+4)'],
    ['□*3*4', [L(1), L(2)], '□*(3*4)'],
    ['□/3/4', [L(1), L(2)], '□/(3*4)'],
    ['□/3*4', [L(1), L(2)], '□/(3/4)']
  ]) run(before + '=60', 'gather', positions, after + '=60');
});

test('不正な移項、分解、くくり出しを拒否する', () => {
  for (const [source, action, paths] of [
    ['□*3+5=20', 'right', [L(0,1)]], ['(□+3)*5=20', 'right', [L(0,0,1)]],
    ['□+5=20', 'left', [L(1)]], ['□*3+5=20', 'right', [L(0,1), L(1)]],
    ['60/(□+4)=2', 'expand', [L(1)]], ['60/(□-4)=2', 'expand', [L(1)]],
    ['□*6+4*9=30', 'gather', [L(0,1), L(1,1)]],
    ['(□+2)+3/(4+5)=9', 'expand', [L(0), L(1,1)]]
  ]) assert.ok(act(parseEquation(source), action, ...paths).error, source);
  assert.equal(transform(parseEquation('□+3=5'), 'right').prompt, true);
});

test('同じ項を選んでまとめ方が複数あるときは候補を返す', () => {
  const eq = parseEquation('□+□=10');
  const result = act(eq, 'gather', L(0), L(1));
  assert.equal(result.choices.length, 2);
  for (const choice of result.choices) {
    const result = act(eq, choice.action, L(0), L(1));
    assert.ok(verifyProblem(result.equation, 5));
  }
});

test('ゼロ除算と定義域の縮小を防ぎ、移した除数の条件を保持する', () => {
  assert.match(act(parseEquation('□*0=0'), 'right', L(1)).error, /0/);
  assert.match(act(parseEquation('□/0=5'), 'right', L(1)).error, /0/);
  assert.match(act(parseEquation('3*□=0'), 'right', L(1)).error, /0/);
  assert.match(act(parseEquation('9/3*□=0'), 'gather', L(1), L(2)).error, /0/);
  const eq = parseEquation('20/(□-4)=5');
  const result = act(eq, 'right', L(1));
  assert.equal(result.equation.guards[0], eq.guards[0]);
  assert.equal(formatEquation(result.equation), '20＝5×(□−4)');
  const returnDivisor = act(result.equation, 'left', R(1));
  assert.ok(returnDivisor.equation);
  assert.equal(formatEquation(returnDivisor.equation), formatEquation(eq));
  const expanded = act(parseEquation('20/(□*2)=5'), 'expand', L(1));
  assert.equal(formatEquation(expanded.equation), '20÷□÷2＝5');
  assert.equal(expanded.equation.guards.length, 1);
  assert.equal(verifyProblem(eq, 4), false);
  assert.equal(verifyProblem(eq, 8), true);
  assert.deepEqual(rational(parseEquation('□*(8/3)=0').left), [[0n,8n],[3n]]);
});

test('階層拡縮、離れた複数選択と親子重複の防止', () => {
  const eq = parseEquation('(□+4)*3-7=29');
  const selection = new Selection(blockIndex(eq));
  selection.toggle(get(eq, L(0,0,0,1)));
  assert.equal(selection.index.get(selection.ids[0]).label, '＋4');
  assert.ok(selection.expand());
  assert.equal(selection.index.get(selection.ids[0]).label, '(□＋4)');
  assert.ok(selection.expand());
  assert.equal(selection.index.get(selection.ids[0]).label, '(□＋4)×3');
  assert.ok(selection.expand());
  assert.deepEqual(selection.ids, ['left']);
  assert.ok(selection.shrink());
  assert.ok(selection.shrink());
  assert.ok(selection.shrink());
  selection.toggle(get(eq, L(1)));
  assert.equal(selection.ids.length, 2);
  assert.equal(selection.expand(), false);
  selection.toggle('left');
  assert.deepEqual(selection.ids, ['left']);
  assert.equal(selection.clear(), true);
  assert.equal(selection.clear(), false);
});

test('左右交換とクリア判定、演算子付きの並べ替え', () => {
  assert.equal(solved(parseEquation('18=□')), false);
  assert.equal(solved(parseEquation('□=□+3')), false);
  assert.equal(run('30-12=□', 'swap', [], '□=30-12').solved, true);
  const eq = parseEquation('□-5+3=10');
  const reordered = transform(eq, 'reorder', [get(eq, L(1))], get(eq, L(2)));
  assert.equal(formatEquation(reordered.equation), '□＋3−5＝10');
  const product = parseEquation('□*3/4=12');
  const bad = transform(product, 'reorder', [get(product, L(2))], get(product, L(0)));
  assert.ok(bad.error);
});

test('同じ問題を逆演算と展開を使った別解でクリアできる', () => {
  const eq = parseEquation('(□+4)*3=36');
  const shorter = act(act(eq, 'right', L(1)).equation, 'right', L(1));
  let longer = act(eq, 'expand', L(0)).equation;
  longer = act(longer, 'right', L(1)).equation;
  const final = act(longer, 'right', L(1));
  assert.equal(shorter.solved, true);
  assert.equal(final.solved, true);
  assert.equal(verifyProblem(shorter.equation, 8), true);
  assert.equal(verifyProblem(final.equation, 8), true);
  assert.equal(formatEquation(final.equation), '□＝(36−4×3)÷3');
});
