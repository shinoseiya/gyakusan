import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { bbsOrigin, buildResult, createNakamaIntegration, gameIdentity, hasBbsLaunch, rewardMode } from '../integration/adapter.js';
import { NakamaGame } from '../integration/nakama-sdk.js';
import { children } from '../src/ast.js';
import { fixedSeed, makeCourse } from '../src/problems.js';
import { Session } from '../src/session.js';

const ticket = 'b'.repeat(64);
const token = 'mock-completion-token';
const launch = new URLSearchParams({
  bbs: bbsOrigin, session_id: 'a'.repeat(48), ticket, game_id: '30',
  game_code: gameIdentity.gameCode, game_version: gameIdentity.gameVersion, protocol_version: '1'
}).toString();
const testRun = {
  practice: false, course: 'seed:テスト', seed: 'テスト', level: 'hard', ms: 12345.9,
  questions: Array.from({ length: 20 }, () => ({ steps: 2, selections: 3, mistakes: 1, undos: 1 }))
};

function browser(t, hash = '', responder = () => { throw new Error('Unexpected network request'); }) {
  for (const [key, value] of Object.entries({
    location: new URL('https://example.test/game/' + hash),
    history: { state: {}, replaceState: t.mock.fn() }
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  return t.mock.method(globalThis, 'fetch', responder);
}

test('同梱SDKのハッシュとゲーム登録情報が本番仕様に一致する', async () => {
  const sdk = await readFile(new URL('../integration/nakama-sdk.js', import.meta.url));
  assert.equal(createHash('sha256').update(sdk).digest('hex'),
    '269eeab64de490bc802639a7f17fd6e1cde3bc4308e52b287ac5690e0362b358');
  const json = JSON.parse(await readFile(new URL('../integration/game.json', import.meta.url), 'utf8'));
  assert.equal(json.code, gameIdentity.gameCode);
  assert.equal(json.game_version, gameIdentity.gameVersion);
  assert.equal(json.sdk_version, NakamaGame.version);
  assert.equal(json.launch_url, 'https://shinoseiya.github.io/gyakusan/');
  assert.deepEqual(json.criteria, {
    min_questions: 20, min_seconds: 10, min_correct: 20, min_completed_units: 20,
    require_full_course: true, allowed_modes: [rewardMode]
  });
});

test('通常起動は一切通信せず、無効なBBS起動からは安全に通常プレイへ進める', async t => {
  const fetch = browser(t);
  const standalone = createNakamaIntegration();
  assert.equal(standalone.launch, 'standalone');
  assert.equal(standalone.returnUrl, null);
  assert.equal(await standalone.start(), false);
  assert.equal(standalone.complete(testRun, 20000), null);

  location.hash = launch.replace(encodeURIComponent(bbsOrigin), encodeURIComponent('https://invalid.example'));
  const invalid = createNakamaIntegration();
  assert.equal(invalid.launch, 'invalid');
  assert.equal(invalid.returnUrl, bbsOrigin + '/');
  assert.equal(invalid.session, 'start-error');
  assert.equal(history.replaceState.mock.calls[0].arguments[2], '/game/');
  invalid.continueLocally();
  assert.equal(invalid.session, 'used');
  assert.equal(invalid.returnUrl, bbsOrigin + '/');
  assert.equal(fetch.mock.callCount(), 0);
});

test('練習はチケットを消費せず、報酬プレイの途中終了後も復帰先は有効', async t => {
  const fetch = browser(t, '#' + launch, async () => Response.json({ token }));
  const integration = createNakamaIntegration();
  assert.equal(integration.launch, 'linked');
  assert.equal(integration.complete({ ...testRun, practice: true }, 20000), null);
  integration.abandon();
  assert.equal(integration.session, 'ready');
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(history.replaceState.mock.calls[0].arguments.slice(1), ['', '/game/']);
  assert.equal(await integration.start(), true);
  integration.abandon();
  assert.equal(integration.session, 'used');
  assert.equal(integration.returnUrl, bbsOrigin + '/');
  assert.equal(integration.complete(testRun, 20000), null);
  assert.equal(await integration.start(), false);
  assert.equal(fetch.mock.callCount(), 1);
});

test('開始失敗時は再起動を案内する状態と通常プレイへの切り替えを持つ', async t => {
  const fetch = browser(t, '#' + launch, async () => Response.json({}, { status: 410 }));
  const integration = createNakamaIntegration();
  assert.equal(await integration.start(), false);
  assert.equal(integration.session, 'start-error');
  assert.equal(integration.returnUrl, bbsOrigin + '/');
  integration.continueLocally();
  assert.equal(await integration.start(), false);
  assert.equal(fetch.mock.callCount(), 1);
});

test('開始・完了中の二重操作を防ぎ、再送にバイト単位で同じ結果を使用する', async t => {
  let completeCalls = 0;
  const fetch = browser(t, '#' + launch, async url => {
    if (url.endsWith('/start')) return Response.json({ token, test: true });
    if (++completeCalls === 1) return Response.json({}, { status: 503 });
    return Response.json({ ok: true, test: true, criteria_met: true, reward_eligible: false,
      mission: { completed: 1, required: 3 }, reward: { unlocked: false } });
  });
  const integration = createNakamaIntegration();
  const starting = integration.start();
  assert.equal(integration.session, 'starting');
  assert.equal(await integration.start(), false);
  assert.equal(await starting, true);
  assert.equal(integration.complete({ ...testRun, questions: testRun.questions.slice(1) }, 24001), null);
  const pending = integration.complete(testRun, 24001);
  assert.equal(integration.reportState, 'sending');
  assert.equal(integration.pending, true);
  integration.abandon();
  assert.equal(integration.returnUrl, bbsOrigin + '/');
  assert.equal(integration.retry(), null);
  assert.equal(integration.complete(testRun, 85000), null);
  await pending;
  assert.equal(integration.reportState, 'retryable');
  assert.equal(integration.returnUrl, bbsOrigin + '/');
  await integration.retry();
  assert.equal(integration.reportState, 'sent');
  assert.equal(integration.pending, false);
  assert.equal(integration.testPlay, true);
  assert.equal(integration.receipt.criteria_met, true);
  assert.equal(integration.receipt.reward_eligible, false);
  assert.equal(integration.retry(), null);
  assert.equal(await integration.start(), false);
  assert.equal(fetch.mock.callCount(), 3);
  const [start, sent, retried] = fetch.mock.calls.map(call => call.arguments);
  assert.equal(start[1].headers.Authorization, 'Bearer ' + ticket);
  assert.equal(sent[1].headers.Authorization, 'Bearer ' + token);
  assert.equal(sent[1].body, retried[1].body);
  const body = JSON.parse(sent[1].body);
  assert.equal(body.duration_seconds, 24);
  assert.equal(body.metadata.record_time_ms, 12345);
  assert.equal(body.metadata.transform_count, 40);
  assert.equal(body.metadata.selection_count, 60);
  assert.equal(body.metadata.mistake_count, 20);
  assert.equal(body.metadata.undo_count, 20);
  assert.equal(body.metadata.course_type, 'seed');
  assert.equal(body.metadata.seed, 'テスト');
  assert.equal(body.score, 0);
  assert.deepEqual([body.question_count, body.correct_count, body.incorrect_count], [20, 20, 0]);
  assert.equal(body.game_version, gameIdentity.gameVersion);
  assert.equal(body.protocol_version, 1);
});

test('SDKの復帰先取得や連携判定の例外と不許可URLを固定トップページに閉じ込める', () => {
  assert.equal(hasBbsLaunch('#' + launch), true);
  assert.equal(hasBbsLaunch('#main'), false);
  const linked = createNakamaIntegration(() => ({
    isLinked: true, getReturnUrl: () => bbsOrigin + '/portal?source=game'
  }));
  assert.equal(linked.launch, 'linked');
  assert.equal(linked.returnUrl, bbsOrigin + '/portal?source=game');
  for (const initialize of [
    () => ({ get isLinked() { throw new Error('link'); } }),
    () => ({ isLinked: true, getReturnUrl() { throw new Error('url'); } }),
    ...[null, '/bbs', 'https://unknown.example/', 'http:' + bbsOrigin.slice(6), 'blob:' + bbsOrigin + '/blob-id',
      bbsOrigin.replace('https://', 'https://user:password@'),
      bbsOrigin + '.invalid/'].map(url => () => ({ isLinked: true, getReturnUrl: () => url }))
  ]) {
    const invalid = createNakamaIntegration(initialize);
    assert.equal(invalid.launch, 'invalid');
    assert.equal(invalid.session, 'start-error');
    assert.equal(invalid.returnUrl, bbsOrigin + '/');
  }
});

test('期限切れの完了報告は再送せず、セッション消費後も復帰先を維持する', async t => {
  const fetch = browser(t, '#' + launch, async url => url.endsWith('/start') ? Response.json({ token }):
    Response.json({}, { status: 410 }));
  const integration = createNakamaIntegration();
  assert.equal(await integration.start(), true);
  await integration.complete(testRun, 22000);
  assert.equal(integration.reportState, 'expired');
  assert.equal(integration.session, 'used');
  assert.equal(integration.launch, 'linked');
  assert.equal(integration.returnUrl, bbsOrigin + '/');
  assert.equal(await integration.start(), false);
  assert.equal(integration.retry(), null);
  assert.equal(fetch.mock.callCount(), 2);
});

test('開始応答が不正な場合や、開始を待っている間に離脱した場合は報酬プレイを開始しない', async t => {
  const fetch = browser(t, '#' + launch, async () => Response.json({}));
  const missingToken = createNakamaIntegration();
  assert.equal(await missingToken.start(), false);
  assert.equal(missingToken.session, 'start-error');
  assert.equal(missingToken.returnUrl, bbsOrigin + '/');
  fetch.mock.mockImplementation(async () => Response.json({ token }));
  const abandoned = createNakamaIntegration();
  const pending = abandoned.start();
  abandoned.abandon();
  assert.equal(await pending, false);
  assert.equal(abandoned.session, 'used');
  assert.equal(abandoned.returnUrl, bbsOrigin + '/');
  assert.equal(abandoned.complete(testRun, 22000), null);
});

test('競技タイムや集計が欠損・範囲外の場合は不正な成績を送信しない', () => {
  for (const value of [NaN, Infinity, -1, '123', null, undefined]) {
    assert.equal(buildResult({ ...testRun, ms: value }, 24000), null);
    assert.equal(buildResult(testRun, value), null);
  }
  for (const value of [undefined, NaN, Infinity, -1, .5, '3']) {
    const questions = [{ ...testRun.questions[0], steps: value }, ...testRun.questions.slice(1)];
    assert.equal(buildResult({ ...testRun, questions }, 24000), null);
  }
  assert.equal(buildResult({ ...testRun, course: 'unknown' }, 24000), null);
});

test('全難易度・全コースで実プレイ時間だけが正解表示時間を含む', () => {
  const courses = { fixed: fixedSeed, random: 'random-sample', 'seed:例': '例' };
  for (const level of ['easy', 'medium', 'hard']) for (const [course, seed] of Object.entries(courses)) {
    let now = 10000;
    const game = new Session(makeCourse(level, seed), () => now);
    now += 8500;
    assert.equal(game.playElapsed(), 0);
    game.start();
    for (const puzzle of game.problems) {
      for (const [action, ...paths] of puzzle.route) {
        const ids = paths.map(([side, ...path]) =>
          path.reduce((node, i) => children(node)[i].node, game.equation[side]).id);
        const result = game.attempt(action, ids);
        assert.ok(result.equation, result.error);
        now += 650;
        game.settle(result);
      }
      if (game.phase === 'feedback') {
        now += 700;
        game.advance();
      }
    }
    assert.equal(game.phase, 'finished');
    now += 24000;
    assert.equal(game.playElapsed() - game.elapsed(), 19 * 700);
    const report = buildResult({ practice: false, course, seed, level, ms: game.elapsed(), questions: game.results },
      game.playElapsed());
    assert.equal(report.difficulty, level);
    assert.equal(report.duration_seconds, Math.floor(game.playElapsed() / 1000));
    assert.equal(report.metadata.record_time_ms, game.elapsed());
    assert.equal(report.metadata.seed, seed);
    assert.equal(report.metadata.course_type, course.startsWith('seed:') ? 'seed' : course);
    assert.ok(new TextEncoder().encode(JSON.stringify(report.metadata)).length <= 2048);
  }
  assert.equal(buildResult(testRun, 10001000), null);
  assert.equal(buildResult({ ...testRun, seed: 'あ'.repeat(900) }, 20000), null);
});
