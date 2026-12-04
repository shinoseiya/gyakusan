import test from 'node:test';
import assert from 'node:assert/strict';
import { children, formatEquation, parseEquation, solved } from '../src/ast.js';
import { difficulty, fixedSeed, followRoute, makeCourse, makePractice, practiceCategories } from '../src/problems.js';
import { verifyProblem } from '../src/math.js';
import { formatTime, Session } from '../src/session.js';
import { best, history, save } from '../src/storage.js';

test('難易度ごとの構成比、同一シード、重複防止、生成問題の唯一解と参考ルート', () => {
  for (const [level, detail] of Object.entries(difficulty)) {
    const first = makeCourse(level, fixedSeed).map(q => q.source);
    assert.deepEqual(makeCourse(level, fixedSeed).map(q => q.source), first);
    assert.notDeepEqual(makeCourse(level, 'another').map(q => q.source), first);
    for (let i = 0; i < 100; i++) {
      const course = makeCourse(level, `seed-${i}`);
      assert.equal(course.length, 20);
      assert.equal(new Set(course.map(q => q.source)).size, 20);
      for (const [category, count] of Object.entries(detail.mix)) assert.equal(course.filter(q => q.category === category).length, count);
      for (const q of course) {
        assert.ok(q.source.length <= 32, q.source);
        assert.ok(verifyProblem(q.equation, q.solution));
        const final = followRoute(q.equation, q.route);
        assert.ok(solved(final));
        assert.ok(verifyProblem(final, q.solution));
      }
    }
  }
  for (const category of practiceCategories) assert.ok(verifyProblem(makePractice(category, 'test').equation, makePractice(category, 'test').solution));
});

test('タイム計測、取り消し、操作ロック、全20問の進行', () => {
  let now = 8000;
  const course = makeCourse('hard', fixedSeed);
  const game = new Session(course, () => now);
  assert.equal(game.elapsed(), 0);
  assert.equal(game.attempt('swap'), null);
  game.start();
  const first = formatEquation(game.equation);
  now += 100;
  const turn = game.attempt('swap');
  assert.equal(game.attempt('swap'), null);
  game.settle(turn);
  now += 300;
  assert.ok(game.undo());
  assert.equal(formatEquation(game.equation), first);
  assert.equal(game.stats.undos, 1);
  assert.equal(game.stats.steps, 1);
  assert.equal(game.elapsed(), 400);
  assert.equal(game.attempt('left').prompt, true);
  assert.equal(game.stats.mistakes, 0);
  game.select('toggle', 'left');
  assert.ok(game.attempt('left').error);
  assert.equal(game.stats.mistakes, 1);
  let feedbackTime = 0;
  for (const puzzle of course) {
    for (const [action, ...paths] of puzzle.route) {
      const ids = paths.map(([side, ...path]) => path.reduce((node, i) => children(node)[i].node, game.equation[side]).id);
      const result = game.attempt(action, ids);
      assert.ok(result.equation, result.error);
      now += 250;
      game.settle(result);
    }
    if (game.phase === 'feedback') {
      const elapsed = game.elapsed();
      assert.ok(solved(game.equation));
      assert.equal(game.attempt('swap'), null);
      assert.equal(game.undo(), false);
      now += 700;
      feedbackTime += 700;
      assert.equal(game.elapsed(), elapsed);
      assert.ok(game.advance());
      assert.equal(game.elapsed(), elapsed);
    }
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.results.length, 20);
  assert.equal(game.results[0].undos, 1);
  assert.equal(game.results[0].mistakes, 1);
  assert.equal(game.results[0].selections, 1);
  assert.equal(game.results.reduce((sum, result) => sum + result.ms, 0), game.elapsed());
  now += 1000;
  assert.equal(game.elapsed(), now - 9000 - feedbackTime);
  assert.equal(formatTime(62349.9), '01:02.34');
});

test('正解表示中に中断すると次の問題へ進まず、タイムは正解時点で止まる', () => {
  let now = 0;
  const equation = parseEquation('□+2=5');
  const problem = { equation, source: formatEquation(equation), category: 'add', reference: 1 };
  const game = new Session([problem, problem], () => now);
  game.start();
  now = 400;
  const result = game.attempt('right', [equation.left.parts[1].node.id]);
  game.settle(result);
  now = 600;
  game.abort();
  assert.equal(game.phase, 'aborted');
  assert.equal(game.elapsed(), 400);
  assert.equal(game.advance(), false);
  assert.equal(game.index, 0);
});

test('中断したセッションはクリアにならない', () => {
  const game = new Session(makeCourse('easy', fixedSeed));
  game.start();
  const turn = game.attempt('swap');
  game.abort();
  game.settle(turn);
  assert.equal(game.phase, 'aborted');
  assert.equal(game.results.length, 0);
  assert.equal(game.attempt('swap'), null);
});

test('履歴保存、コースと難易度別ベスト、保存失敗', () => {
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const run = { course: 'fixed', level: 'medium', ms: 1000, questions: [{}] };
  assert.equal(save(run, storage).previous, Infinity);
  assert.equal(save({ ...run, ms: 900 }, storage).best, 900);
  save({ ...run, level: 'hard', ms: 850 }, storage);
  save({ ...run, course: 'random', ms: 800 }, storage);
  assert.equal(best(history(storage), 'medium', 'fixed'), 900);
  assert.equal(best(history(storage), 'hard', 'fixed'), 850);
  assert.equal(best(history(storage), 'medium', 'random'), 800);
  assert.equal(save(run, { getItem() { throw new Error(); }, setItem() { throw new Error(); } }).stored, false);
});
