import { NakamaGame } from './nakama-sdk.js';

export const bbsOrigin = 'https://bbs-aruka-proxy.seiya-shino.workers.dev';
export const gameIdentity = Object.freeze({ gameCode: 'gyakusan', gameVersion: '1.0.0' });
export const rewardMode = 'time-attack';
const nonnegativeInteger = n => Number.isSafeInteger(n) && n >= 0;

export function hasBbsLaunch(hash) {
  const params = new URLSearchParams(hash.slice(1));
  return ['bbs', 'session_id', 'ticket'].some(key => params.has(key));
}

export function buildResult(run, playMilliseconds) {
  if (run?.practice !== false || !Array.isArray(run.questions) || run.questions.length !== 20 ||
      typeof run.course !== 'string' || typeof run.ms !== 'number' || typeof playMilliseconds !== 'number') return null;
  const seconds = Math.floor(playMilliseconds / 1000);
  const recordMilliseconds = Math.floor(run.ms);
  const course = run.course.startsWith('seed:') ? 'seed' : run.course;
  if (!nonnegativeInteger(seconds) || seconds > 10000 ||
      !nonnegativeInteger(recordMilliseconds) || recordMilliseconds > playMilliseconds ||
      !['easy', 'medium', 'hard'].includes(run.level) || !['fixed', 'random', 'seed'].includes(course) ||
      typeof run.seed !== 'string' || !run.seed.length) return null;
  const counts = {};
  for (const field of ['steps', 'selections', 'mistakes', 'undos']) {
    const values = run.questions.map(question => question?.[field]);
    if (!values.every(nonnegativeInteger)) return null;
    counts[field] = values.reduce((sum, value) => sum + value, 0);
    if (!nonnegativeInteger(counts[field])) return null;
  }
  const metadata = Object.freeze({
    completed_units: run.questions.length,
    target_units: 20,
    course_completed: true,
    course_type: course,
    seed: run.seed,
    record_time_ms: recordMilliseconds,
    transform_count: counts.steps,
    selection_count: counts.selections,
    mistake_count: counts.mistakes,
    undo_count: counts.undos,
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
  let launch = 'standalone';
  let returnUrl = null;
  let session = 'standalone';
  let reportState = 'idle';
  let payload;
  let receipt;
  let testPlay = false;

  try {
    sdk = initialize();
    if (sdk.isLinked) {
      const url = new URL(sdk.getReturnUrl());
      if (url.protocol !== 'https:' || url.origin !== bbsOrigin || url.username || url.password) {
        throw new Error('Invalid BBS return URL');
      }
      launch = 'linked';
      returnUrl = url.href;
      session = 'ready';
    }
  } catch {
    launch = 'invalid';
    returnUrl = bbsOrigin + '/';
    session = 'start-error';
    sdk = null;
  }

  async function submit() {
    reportState = 'sending';
    try {
      receipt = await sdk.complete(payload);
      testPlay ||= receipt?.test === true;
      reportState = receipt?.ok === true ? 'sent' : 'failed';
    } catch (error) {
      reportState = sdk.state === 'expired' ? 'expired' :
        error?.retryable === true && sdk.state === 'started' ? 'retryable' : 'failed';
    }
    if (reportState !== 'retryable') {
      sdk = null;
      payload = null;
    }
  }

  return {
    launch, returnUrl,
    get session() { return session; },
    get reportState() { return reportState; },
    get pending() { return ['sending', 'retryable'].includes(reportState); },
    get receipt() { return receipt; },
    get testPlay() { return testPlay; },
    async start() {
      if (session !== 'ready') return false;
      session = 'starting';
      try {
        if (sdk.state !== 'ready') throw new Error('BBS session is not ready');
        const response = await sdk.start();
        if (session !== 'starting') return false;
        if (sdk.state !== 'started' || typeof response?.token !== 'string' || !response.token) {
          throw new Error('BBS session did not start');
        }
        testPlay = response?.test === true;
        session = 'started';
        return true;
      } catch {
        if (session === 'starting') {
          session = 'start-error';
          sdk = null;
        }
        return false;
      }
    },
    continueLocally() {
      if (session === 'start-error') session = 'used';
    },
    abandon() {
      if (['starting', 'started'].includes(session)) {
        session = 'used';
        sdk = null;
      }
    },
    complete(run, playMilliseconds) {
      if (session !== 'started' || run?.practice !== false ||
          !Array.isArray(run.questions) || run.questions.length !== 20) return null;
      payload = buildResult(run, playMilliseconds);
      session = 'used';
      if (payload && sdk.state === 'started') return submit();
      sdk = null;
      payload = null;
      reportState = 'failed';
      return null;
    },
    retry() {
      return reportState === 'retryable' ? submit() : null;
    }
  };
}
