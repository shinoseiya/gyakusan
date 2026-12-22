import { formatEquation } from './ast.js';
import { animate, capture, timing } from './animation.js';
import { categories, difficulty, fixedSeed, makeCourse, makePractice, practiceCategories, randomSeed } from './problems.js';
import { escapeHTML as esc, formulaHTML, paintSelection } from './render.js';
import { formatTime, Session } from './session.js';
import { best, history, save } from './storage.js';
import { createNakamaIntegration, hasBbsLaunch } from '../integration/adapter.js?v=1.0.5';

const main = document.querySelector('#main');
const modal = document.querySelector('#dialog');
const nakama = createNakamaIntegration();
const bbsReturn = nakama.returnUrl;
document.querySelector('header [data-action="nakama-return"]').hidden = !bbsReturn;
const config = { mode: 'attack', level: 'medium', course: 'fixed', seed: '', category: 'add', speed: 'standard' };
let page = 'home';
let game = null;
let runConfig;
let countdownFrame = 0;
let clockFrame = 0;
let feedbackTimer = 0;
const feedbackMs = 700;
let installEvent;
let drag;
let cancelClickUntil = 0;

const button = (label, action, style = 'quiet', extra = '') =>
  `<button type="button" class="${style}" data-action="${action}" ${extra}>${label}</button>`;
const options = (values, current) => Object.entries(values).map(([key, label]) =>
  `<option value="${key}"${key === current ? ' selected' : ''}>${label}</option>`).join('');
const focusHeading = () => main.querySelector('h1')?.focus({ preventScroll: true });

function nakamaHomeStatus() {
  if (!bbsReturn) return '';
  const message = nakama.session === 'start-error'
    ? (nakama.launch === 'invalid' ? '連携情報が無効です。なかまひろばから開き直してください。' :
      '連携を開始できませんでした。なかまひろばから開き直してください。')
    : config.mode === 'practice' ? '練習モードは報酬対象外です。'
    : nakama.session === 'ready' ? 'この起動での最初のタイムアタックが報酬対象です。'
    : nakama.session === 'starting' ? 'なかまひろばに接続しています…'
    : 'ここからのプレイは報酬対象外です。報酬対象として遊ぶには、なかまひろばから開き直してください。';
  return `<section class="card stack" aria-label="なかまひろば連携">
    <p role="status">${message}</p>
    ${nakama.session === 'start-error' ? button('報酬なしで遊ぶ', 'nakama-local') : ''}
    <div id="nakama-home-report"></div>
  </section>`;
}

function home(focus = false) {
  page = 'home';
  game = null;
  cancelAnimationFrame(countdownFrame);
  cancelAnimationFrame(clockFrame);
  clearTimeout(feedbackTimer);
  const practice = config.mode === 'practice';
  const courseKey = config.course === 'fixed' ? 'fixed' : config.course === 'random' ? 'random' : `seed:${config.seed.trim()}`;
  const record = best(history(), config.level, courseKey);
  main.innerHTML = `${bbsReturn ? '' : '<a class="escape-entry" href="./escape.html"><span>EQUATION ESCAPE<strong>数式迷宮からの脱出</strong></span><b>20門に挑戦</b></a>'}<section class="hero">
    <h1 tabindex="-1">式を動かして、<br><em>□をひとりに。</em></h1>
    <p>ブロックを選んで等号の向こうへ。式の形で解く、逆算パズル。</p>
    <div class="demo paper" aria-label="例。□＋5＝20 から □＝20−5 へ">
      <span class="demo-eq" aria-hidden="true">□<mark>＋5</mark>＝20</span>
      <span class="move" aria-hidden="true">→</span>
      <span class="demo-eq" aria-hidden="true">□＝20<mark>−5</mark></span>
    </div>
  </section>
  <nav class="tabs" aria-label="ゲームモード">
    ${button('タイムアタック', 'mode', '', `data-value="attack" aria-pressed="${!practice}"`)}
    ${button('練習モード', 'mode', '', `data-value="practice" aria-pressed="${practice}"`)}
  </nav>
  ${nakamaHomeStatus()}
  <section class="card stack" aria-label="ゲーム設定">
    ${practice ? `<div class="two-up">
      <label class="control-field">問題分類<select name="category">${options(Object.fromEntries(practiceCategories.map(key => [key, categories[key]])), config.category)}</select></label>
      <label class="control-field">アニメーション<select name="speed">${options({ standard: 'ふつう', slow: 'ゆっくり' }, config.speed)}</select></label>
    </div>
    ${button('練習を始める', 'start', 'primary')}` :
    `<fieldset><legend>難易度</legend><div class="choice-row">${Object.entries(difficulty).map(([key, item]) =>
      button(item.label, 'level', 'choice', `data-value="${key}" aria-pressed="${key === config.level}"`)).join('')}</div></fieldset>
    <div class="two-up">
      <label class="control-field">コース<select name="course">${options({ fixed: '固定コース', random: 'ランダムコース', seed: 'シードを指定' }, config.course)}</select></label>
      ${config.course === 'seed' ? `<label class="control-field">シード<input name="seed" maxlength="80" value="${esc(config.seed)}" autocomplete="off" placeholder="例　sample-123"></label>` :
        `<div class="control-field"><label>自己ベスト</label><span class="note">${Number.isFinite(record) ? formatTime(record) : '記録なし'}</span></div>`}
    </div>
    <p class="message" id="home-message" role="status"></p>
    ${button('20問をスタート', 'start', 'primary', nakama.session === 'start-error' ? 'disabled' : '')}`}
  </section>
  <div class="flex">
    ${button('プレイ履歴', 'history', 'link')}
    ${button('ホーム画面に追加', 'install', 'link')}
  </div>`;
  refreshNakamaReport();
  if (focus) focusHeading();
}

async function start() {
  if (nakama.session === 'starting') return;
  const practice = config.mode === 'practice';
  if (!practice && nakama.session === 'start-error') return;
  if (!practice && config.course === 'seed' && !config.seed.trim()) {
    document.querySelector('#home-message').textContent = 'シードを入力してください。';
    main.querySelector('input').focus();
    return;
  }
  const seed = practice || config.course === 'random' ? randomSeed() : config.course === 'fixed' ? fixedSeed : config.seed.trim();
  const course = config.course === 'seed' ? `seed:${seed}` : config.course;
  if (!practice && nakama.session === 'ready') {
    const pending = nakama.start();
    home();
    for (const control of main.querySelectorAll('button, select, input')) control.disabled = true;
    const linked = await pending;
    if (!linked) {
      if (page === 'home') {
        home();
        main.querySelector('[data-action="nakama-local"]')?.focus();
      }
      return;
    }
  }
  runConfig = { practice, seed, course, level: config.level, category: config.category, speed: practice ? config.speed : 'standard' };
  game = new Session(practice ? [makePractice(config.category, seed)] : makeCourse(config.level, seed));
  page = 'game';
  window.scrollTo(0, 0);
  if (practice) {
    game.start();
    gameScreen();
    focusHeading();
    return;
  }
  const started = performance.now();
  const session = game;
  main.innerHTML = `<section class="game">
    <div class="gamebar flex"><strong>${difficulty[config.level].label} · 20問</strong>${button('中断', 'home', 'link')}</div>
    <div class="countdown paper"><div><strong id="remaining" role="status">3</strong><span>まもなくスタート</span></div></div>
  </section>`;
  const countdown = () => {
    if (session !== game || session.phase !== 'countdown') return;
    const left = Math.ceil((started + 3000 - performance.now()) / 1000);
    const display = document.querySelector('#remaining');
    if (left > 0) {
      if (display.textContent !== String(left)) display.textContent = left;
      countdownFrame = requestAnimationFrame(countdown);
      return;
    }
    game.start();
    gameScreen();
    focusHeading();
    tick();
  };
  countdownFrame = requestAnimationFrame(countdown);
}
function tick() {
  const clock = document.querySelector('#clock');
  if (!clock || game?.phase !== 'active') return;
  clock.textContent = formatTime(game.elapsed());
  clockFrame = requestAnimationFrame(tick);
}

function gameScreen() {
  const practice = runConfig.practice;
  main.innerHTML = `<section class="game" aria-label="ゲーム盤">
    <div class="gamebar flex"><strong>${practice ? '練習モード' : difficulty[runConfig.level].label + ' · タイムアタック'}</strong>${button(practice ? '終了' : '中断', 'home', 'link')}</div>
    <div class="flex">
      <h1 class="${practice ? 'counter' : 'clock'}" id="${practice ? 'practice-name' : 'clock'}" tabindex="-1">${practice ? categories[game.problem.category] : formatTime(game.elapsed())}</h1>
      <span class="counter" aria-label="${practice ? '練習' : `第${game.index + 1}問、全20問`}">${practice ? '' : String(game.index + 1).padStart(2, '0') + '／20'}</span>
    </div>
    ${practice ? '' : `<div class="progress" role="progressbar" aria-label="クリアした問題" aria-valuemin="0" aria-valuemax="20" aria-valuenow="${game.index}">${Array.from({ length: 20 }, (_, i) => `<span class="${i < game.index ? 'done' : i === game.index ? 'current' : ''}"></span>`).join('')}</div>`}
    <section class="board paper" aria-label="数式">
      <div class="board-top"><span>${categories[game.problem.category]}</span><span>${button('左辺を選択', 'side', '', 'data-value="left"')}${button('右辺を選択', 'side', '', 'data-value="right"')}</span></div>
      <div class="formula-scroll" id="formula-scroll">${formulaHTML(game.equation)}</div>
      <div class="board-bottom" id="selection-label" aria-live="polite">変形するブロックを選んでください。</div>
    </section>
    <p class="message" id="message" role="status"></p>
    <div class="assist" aria-label="補助操作">
      ${button('範囲を縮小', 'shrink')}${button('範囲を拡張', 'enlarge')}${button('一手戻す', 'undo')}${button('選択解除', 'clear')}
    </div>
    <div class="actions" aria-label="式の変形">
      ${button('左に移項', 'left', 'action')}${button('右に移項', 'right', 'action')}
      ${button('カッコの分解', 'expand', 'action warm')}${button('カッコにまとめる', 'gather', 'action warm')}
    </div>
  </section>`;
  updateSelection();
}
function updateSelection() {
  const selection = game.selection;
  paintSelection(main, selection);
  for (const side of main.querySelectorAll('[data-action="side"]')) {
    side.setAttribute('aria-pressed', String(selection.ids.includes(side.dataset.value)));
  }
  const selected = selection.ids.map(id => selection.index.get(id).label);
  document.querySelector('#selection-label').textContent = selected.length ? `選択中 ${selected.join('、')}` : '変形するブロックを選んでください。';
  const enabled = {
    shrink: selection.path.length > 0,
    enlarge: selection.ids.length === 1 && selection.index.get(selection.ids[0]).parent !== null,
    clear: selection.ids.length > 0,
    undo: game.undoStack.length > 0
  };
  for (const [action, usable] of Object.entries(enabled)) {
    main.querySelector(`[data-action="${action}"]`).setAttribute('aria-disabled', String(!usable));
  }
}
function message(text, error = false) {
  const target = main.querySelector('#message');
  if (!target) return;
  target.classList.toggle('error', error);
  target.textContent = text;
}

function drawFormula() {
  document.querySelector('#formula-scroll').innerHTML = formulaHTML(game.equation);
  updateSelection();
}
async function apply(action, ids, destination) {
  const session = game;
  if (!session || session.waiting || session.phase !== 'active') return;
  const before = capture(main);
  const focus = document.activeElement?.dataset;
  const result = session.attempt(action, ids, destination);
  if (!result) return;
  if (result.choices) {
    dialog('まとめ方を選ぶ', result.choices.map(choice =>
      button(esc(choice.label), 'gather-choice', 'quiet', `data-value="${choice.action}"`)).join('') +
      button('戻る', 'close', 'link'));
    return;
  }
  if (result.error) {
    message(runConfig.practice || result.prompt ? result.error : 'この変形はできません。', !result.prompt);
    if (!result.prompt) for (const id of ids ?? session.selection.ids) {
      const element = before.get(id)?.element;
      if (!element) continue;
      element.classList.add('wrong');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        element.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' },
          { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], 220);
      }
      setTimeout(() => element.classList.remove('wrong'), 270);
    }
    return;
  }
  drawFormula();
  message('');
  await animate(main, before, result.animation, timing[runConfig.speed]).catch(() => {});
  if (session !== game || session.phase !== 'active') return;
  session.settle(result);
  if (game.phase === 'finished') finish();
  else if (game.phase === 'feedback') showCorrect(session);
  else if (focus?.pick || focus?.action === 'swap') {
    (main.querySelector(`[data-pick="${focus.pick}"]`) ?? main.querySelector('.equals'))?.focus({ preventScroll: true });
  }
}

function showCorrect(session) {
  cancelAnimationFrame(clockFrame);
  main.querySelector('#clock').textContent = formatTime(session.elapsed());
  main.querySelector('.board').classList.add('correct');
  main.querySelector('#selection-label').textContent = '';
  const status = main.querySelector('#message');
  status.classList.add('success');
  status.textContent = '✓ 正解！';
  const progress = main.querySelector('.progress');
  progress.setAttribute('aria-valuenow', String(session.index + 1));
  progress.children[session.index].className = 'done';
  for (const control of main.querySelectorAll('.board button, .assist button, .actions button')) {
    control.setAttribute('aria-disabled', 'true');
  }
  feedbackTimer = setTimeout(() => {
    if (game !== session || !session.advance()) return;
    gameScreen();
    if (!modal.open) main.querySelector('#formula .token')?.focus({ preventScroll: true });
    tick();
  }, feedbackMs);
}

const stat = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
const total = (questions, key) => questions.reduce((sum, q) => sum + q[key], 0);
const courseLabel = course => course === 'fixed' ? '固定コース' : course === 'random' ? 'ランダムコース' : 'シード指定';
const signed = (number, render = v => v) => `${number > 0 ? '＋' : number < 0 ? '−' : '±'}${render(Math.abs(number))}`;
const resultReturn = () => bbsReturn ? button('なかまひろばに戻る', 'nakama-return', 'primary') : '';
function finish() {
  cancelAnimationFrame(clockFrame);
  if (modal.open) modal.close();
  if (runConfig.practice) {
    page = 'practice-result';
    const q = game.results[0];
    main.innerHTML = `<section class="game">
      <div class="gamebar">${categories[q.category]} · 練習モード</div>
      <div class="paper finished"><h1 tabindex="-1">クリア！</h1><div class="formula">${esc(formatEquation(game.equation))}</div></div>
      <dl class="stats">${stat('変形手数', q.steps)}${stat('操作ミス', q.mistakes)}${stat('一手戻す', q.undos)}</dl>
      ${bbsReturn ? '<p class="note">練習モードは報酬対象外です。</p>' : ''}
      ${resultReturn()}
      ${button('同じ分類で次の問題', 'start', bbsReturn ? 'quiet' : 'primary')}${button('モード選択に戻る', 'home')}
    </section>`;
    focusHeading();
    return;
  }
  const run = { ...runConfig, ms: game.elapsed(), questions: game.results, date: new Date().toISOString() };
  const record = save(run);
  const linked = nakama.session === 'started';
  const sending = linked ? nakama.complete(run, game.playElapsed()) : null;
  showResult(run, record, linked ? 'linked' : 'local');
  sending?.then(refreshNakamaReport);
}
function showResult(run, record, origin = 'history') {
  page = 'result';
  const questions = run.questions;
  const byType = new Map();
  for (const question of questions) {
    if (!byType.has(question.category)) byType.set(question.category, []);
    byType.get(question.category).push(question);
  }
  const delta = Number.isFinite(record.previous) ? signed(run.ms - record.previous, formatTime) : '初回記録';
  main.innerHTML = `<section class="results stack">
    <p class="note">${difficulty[run.level]?.label ?? ''} · ${courseLabel(run.course)}</p>
    <h1 tabindex="-1">20問クリア！</h1>
    ${resultReturn()}
    <div class="card stack"><div class="clock">${formatTime(run.ms)}</div>
    <dl class="stats">
      ${stat('自己ベスト', formatTime(record.best))}${stat('記録との差', delta)}${stat('平均クリア時間', formatTime(run.ms / questions.length))}
      ${stat('総変形手数', total(questions, 'steps'))}${stat('操作ミス', total(questions, 'mistakes'))}${stat('一手戻す', total(questions, 'undos'))}
      ${stat('選択操作', total(questions, 'selections'))}
    </dl>
    <p class="note">シード　${esc(run.seed)}</p>
    ${record.stored === false ? '<p class="message error">端末に成績を保存できませんでした。</p>' : ''}
    </div>
    ${bbsReturn && origin !== 'history' ? `<section class="card stack" aria-label="なかまひろば連携">
      <h2>なかまひろば連携</h2>
      ${origin === 'linked' ? '<div id="nakama-result" aria-live="polite"></div>' : '<p>このプレイは報酬対象外です。</p>'}
    </section>` : ''}
    <details class="card" open><summary>問題分類ごとの成績</summary><div class="table-wrap"><table>
      <thead><tr><th>分類</th><th>平均時間</th><th>操作ミス</th></tr></thead><tbody>
      ${[...byType].map(([key, rows]) => `<tr><td>${categories[key]}</td><td>${formatTime(total(rows, 'ms') / rows.length)}</td><td>${total(rows, 'mistakes')}</td></tr>`).join('')}
      </tbody></table></div></details>
    <details class="card"><summary>問題ごとの成績</summary><div class="table-wrap"><table>
      <thead><tr><th>問</th><th>出題</th><th>時間</th><th>手数</th><th>参考手順</th></tr></thead><tbody>
      ${questions.map((q, i) => `<tr><td>${i + 1}</td><td>${esc(q.source)}</td><td>${formatTime(q.ms)}</td><td>${q.steps}</td><td>${q.reference}（差 ${signed(q.steps - q.reference)}）</td></tr>`).join('')}
      </tbody></table></div></details>
    <div class="actions">${button('モード選択に戻る', 'home', bbsReturn ? 'quiet' : 'primary')}${button('プレイ履歴', 'history')}</div>
  </section>`;
  refreshNakamaReport();
  window.scrollTo(0, 0);
  focusHeading();
}

function refreshNakamaReport() {
  const panel = main.querySelector('#nakama-result');
  const homeReport = main.querySelector('#nakama-home-report');
  if (homeReport) {
    homeReport.hidden = !nakama.pending;
    homeReport.innerHTML = nakama.reportState === 'retryable'
      ? '<p>先ほどの学習結果を送信できませんでした。</p>' + button('学習結果を再送する', 'nakama-retry')
      : '<p role="status">先ほどの学習結果を送信中です…</p>';
  }
  if (!panel) return;
  const text = {
    idle: '学習結果を準備しています。',
    sending: '学習結果を送信中です…',
    sent: '学習結果を受け付けました。',
    retryable: '学習結果を送信できませんでした。再送できます。',
    expired: '連携セッションの有効期限が切れました。なかまひろばから開き直してください。',
    failed: '学習結果を送信できませんでした。なかまひろばから開き直してください。'
  };
  const receipt = nakama.receipt;
  const badge = value => value === true ? '達成' : value === false ? '未達成' : '情報なし';
  const mission = receipt?.mission;
  const stamp = receipt?.reward;
  const missionCount = Number.isSafeInteger(mission?.completed) && Number.isSafeInteger(mission?.required)
    ? `${mission.completed}／${mission.required}種類` : '情報なし';
  const stampStatus = stamp?.newly_unlocked === true ? '今回解禁' :
    stamp?.unlocked === true ? '解禁済み' : stamp?.unlocked === false ? '未解禁' : '情報なし';
  panel.innerHTML = `<div class="stack">
    <p>${text[nakama.reportState]}</p>
    ${nakama.testPlay ? '<p class="note">テストプレイのため、なかまひろばの学習記録・報酬は付与されません。</p>' : ''}
    ${nakama.reportState === 'sent' ? `<dl class="stats">
      ${stat('今日のチャレンジ', missionCount)}
      ${stat('完了条件', badge(receipt.criteria_met))}
      ${stat('報酬対象', receipt.reward_eligible === true ? '対象' : receipt.reward_eligible === false ? '対象外' : '情報なし')}
      ${stat('限定スタンプ', stampStatus)}
    </dl>` : ''}
    ${nakama.reportState === 'retryable' ? button('学習結果を再送する', 'nakama-retry') : ''}
  </div>`;
}

function navigateToBbs() {
  if (bbsReturn) location.assign(bbsReturn);
}
function returnToBbs() {
  if (!bbsReturn) return;
  if (nakama.pending || ['starting', 'started'].includes(nakama.session)) {
    dialog('なかまひろばに戻りますか？', `<p>プレイ中または未送信の結果は、戻ると失われることがあります。</p>
      <div class="actions">${button('ゲームに残る', 'close')}${button('なかまひろばに戻る', 'nakama-return-confirm', 'primary')}</div>`);
    return;
  }
  navigateToBbs();
}

function historyScreen() {
  page = 'history';
  const runs = history();
  main.innerHTML = `<section class="results stack"><h1 tabindex="-1">プレイ履歴</h1>
  <div class="card">${runs.length ? runs.map((run, i) => `<div class="flex run-row"><div>
    <strong>${difficulty[run.level]?.label ?? ''} · ${courseLabel(run.course)}</strong>
    <p class="note">${esc(new Date(run.date).toLocaleString('ja-JP'))}</p></div>
    ${button(formatTime(run.ms), 'record', 'quiet', `data-value="${i}"`)}
  </div>`).join('') : '<p>まだタイムアタックの記録がありません。</p>'}</div>
  ${resultReturn()}
  ${button('モード選択に戻る', 'home', bbsReturn ? 'quiet' : 'primary')}</section>`;
  focusHeading();
}
function dialog(title, content) {
  modal.querySelector('#dialog-content').innerHTML = `<div class="stack"><h2 id="dialog-title">${title}</h2>${content}</div>`;
  if (!modal.open) modal.showModal();
}
function leave() {
  if (game && ['active', 'countdown', 'feedback'].includes(game.phase) && !runConfig.practice) {
    dialog('タイムアタックを中断しますか？', `<p>ここまでのタイムは記録対象外になります。</p>
      <div class="actions">${button('続ける', 'close')}${button('中断する', 'abort', 'primary')}</div>`);
  } else {
    game?.abort();
    home(true);
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target || target.getAttribute('aria-disabled') === 'true') return;
  const { action, value, pick } = target.dataset;
  if (nakama.session === 'starting' && !['nakama-return', 'nakama-return-confirm', 'close'].includes(action)) return;
  if (pick) {
    if (performance.now() > cancelClickUntil && game?.select('toggle', pick)) { updateSelection(); message(''); }
    return;
  }
  switch (action) {
    case 'mode':
    case 'level':
      config[action] = value;
      home();
      main.querySelector(`[data-action="${action}"][data-value="${value}"]`)?.focus();
      break;
    case 'start': start(); break;
    case 'home': leave(); break;
    case 'abort': modal.close(); game?.abort(); nakama.abandon(); home(true); break;
    case 'nakama-local': nakama.continueLocally(); home(true); break;
    case 'nakama-return': returnToBbs(); break;
    case 'nakama-return-confirm': navigateToBbs(); break;
    case 'nakama-retry': {
      const sending = nakama.retry();
      refreshNakamaReport();
      sending?.then(refreshNakamaReport);
      break;
    }
    case 'close': modal.close(); break;
    case 'gather-choice': modal.close(); apply(value); break;
    case 'history': historyScreen(); break;
    case 'record': {
      const runs = history();
      const run = runs[Number(value)];
      const currentBest = best(runs, run.level, run.course);
      showResult(run, { previous: currentBest, best: currentBest });
      break;
    }
    case 'help':
      dialog('遊びかた', `<ol>
        <li>式の数字や□を押して、ブロックを選びます。別のブロックを押すと追加、もう一度押すと解除できます。</li>
        <li>カッコの端を押すと中身ごと選べます。「範囲を拡張」で一つ外側へ、「範囲を縮小」で直前の範囲に戻ります。</li>
        <li>移項、分解、まとめを使い、左辺を□だけにします。等号を押すと左右が入れ替わります。</li>
        <li>項を横にドラッグして、同じ階層の項と並べ替えられます。</li>
      </ol>${button('閉じる', 'close', 'primary')}`); break;
    case 'install':
      if (installEvent) {
        installEvent.prompt();
        installEvent = undefined;
      } else dialog('ホーム画面に追加', `<p>iPhoneのSafariでは共有メニューから「ホーム画面に追加」を選びます。AndroidやPCではブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選びます。</p>
        ${button('閉じる', 'close', 'primary')}`);
      break;
    case 'side':
    case 'enlarge':
    case 'shrink':
    case 'clear':
      game?.select(action === 'side' ? 'toggle' : action === 'enlarge' ? 'expand' : action, value);
      if (game) { updateSelection(); message(''); }
      break;
    case 'undo': if (game?.undo()) { drawFormula(); message('一手戻しました。'); } break;
    case 'left': case 'right': case 'expand': case 'gather': case 'swap':
      apply(action); break;
  }
});
main.addEventListener('input', event => { if (event.target.name === 'seed') config.seed = event.target.value; });
main.addEventListener('change', event => {
  const { name, value } = event.target;
  if (!['course', 'speed', 'category'].includes(name)) return;
  config[name] = value;
  if (name === 'course') {
    home();
    main.querySelector(value === 'seed' ? 'input[name="seed"]' : 'select[name="course"]')?.focus();
  }
});
main.addEventListener('pointerdown', event => {
  const token = event.target.closest('[data-pick]');
  if (!token || game?.phase !== 'active' || game.waiting || !event.isPrimary || event.button !== 0) return;
  const id = token.dataset.pick;
  const block = game.selection.index.get(id);
  if (!['sum', 'product'].includes(block.parent?.kind)) return;
  drag = { id, element: token.closest('[data-block]'), x: event.clientX, y: event.clientY, pointer: event.pointerId };
});
document.addEventListener('pointermove', event => {
  if (!drag || drag.pointer !== event.pointerId) return;
  if (Math.abs(event.clientX - drag.x) > 12 && Math.abs(event.clientX - drag.x) > Math.abs(event.clientY - drag.y)) {
    drag.active = true;
    drag.element.classList.add('drag-source');
  }
});
function endDrag(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { active, element, id } = drag;
  drag = null;
  element.classList.remove('drag-source');
  if (!active || event.type === 'pointercancel') return;
  cancelClickUntil = performance.now() + 350;
  if (!game || game.phase !== 'active') return;
  const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-block]');
  const index = game.selection.index;
  const sourceParent = index.get(id)?.parent?.id;
  for (let target = index.get(hit?.dataset.block); target?.parent; target = index.get(target.parent.id)) {
    if (target.parent.id !== sourceParent) continue;
    if (target.id !== id) apply('reorder', [id], target.id);
    break;
  }
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installEvent = event; });
window.addEventListener('pagehide', () => nakama.abandon());
window.addEventListener('hashchange', () => {
  // The browser can deliver a new BBS launch to an already open game document.
  if (hasBbsLaunch(location.hash)) location.reload();
});
home();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready).then(() => {
    document.querySelector('#pwa-status').textContent = 'オフラインでプレイ可能';
  }).catch(() => {});
}
