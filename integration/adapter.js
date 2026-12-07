import { NakamaGame } from './nakama-sdk.js';

export const bbsOrigin = 'https://bbs-aruka-proxy.seiya-shino.workers.dev';
export const gameIdentity = Object.freeze({ gameCode: 'gyakusan', gameVersion: '1.0.0' });
export const rewardMode = 'time-attack';

export function buildResult(run, playMilliseconds) {
  if (run.practice !== false || run.questions.length !== 20) return null;
  const seconds = Math.floor(playMilliseconds / 1000);
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 10000) return null;
  const sum = field => run.questions.reduce((count, question) => count + question[field], 0);
  const metadata = Object.freeze({
    completed_units: run.questions.length,
    target_units: 20,
    course_completed: true,
    course_type: run.course.startsWith('seed:') ? 'seed' : run.course,
    seed: String(run.seed),
    record_time_ms: Math.floor(run.ms),
    transform_count: sum('steps'),
    selection_count: sum('selections'),
    mistake_count: sum('mistakes'),
    undo_count: sum('undos'),
    score_type: 'none'
  });
  if (new TextEncoder().encode(JSON.stringify(metadata)).length > 2048) return null;
  return Object.freeze({
    completed: true,
    score: 0,
    question_count: 20,
    correct_count: 20,
    incorrect_count: 0,
    duration_seconds: seconds,
    difficulty: run.level,
    mode: rewardMode,
    metadata
  });
}

export function createNakamaIntegration(initialize = () => NakamaGame.init({
  ...gameIdentity,
  allowedBbsOrigins: [bbsOrigin]
})) {
  let sdk;
  let launchError = false;
  try {
    sdk = initialize();
  } catch {
    launchError = true;
  }
  const launched = sdk?.isLinked === true;
  const returnUrl = launched ? sdk.getReturnUrl() : null;
  let play = launched ? 'ready' : launchError ? 'blocked' : 'local';
  let report = 'idle';
  let payload;
  let receipt;
  let testPlay = false;

  async function submit() {
    report = 'sending';
    try {
      receipt = await sdk.complete(payload);
      testPlay ||= receipt?.test === true;
      report = receipt?.ok === true ? 'accepted' : 'rejected';
    } catch (error) {
      report = error?.retryable === true && sdk.state === 'started' ? 'retryable' : 'rejected';
    }
    if (report !== 'retryable') {
      sdk = null;
      payload = null;
    }
  }

  return {
    launched, launchError, returnUrl,
    get play() { return play; },
    get report() { return report; },
    get receipt() { return receipt; },
    get testPlay() { return testPlay; },
    async start() {
      if (play !== 'ready') return false;
      play = 'starting';
      try {
        const response = await sdk.start();
        if (play !== 'starting') return false;
        testPlay = response?.test === true;
        play = 'active';
        return true;
      } catch {
        if (play === 'starting') {
          play = 'blocked';
          sdk = null;
        }
        return false;
      }
    },
    continueLocally() {
      if (play === 'blocked') play = 'local';
    },
    abandon() {
      if (['starting', 'active'].includes(play)) {
        play = 'local';
        sdk = null;
      }
    },
    complete(run, playMilliseconds) {
      if (play !== 'active' || run.practice !== false || run.questions.length !== 20) return null;
      payload = buildResult(run, playMilliseconds);
      play = 'local';
      if (payload) return submit();
      sdk = null;
      report = 'invalid-result';
      return null;
    },
    retry() {
      return report === 'retryable' ? submit() : null;
    }
  };
}
