const historyKey = 'gyakusan.history.v1';
export function history(storage) {
  try {
    const runs = JSON.parse((storage ?? globalThis.localStorage).getItem(historyKey) ?? '[]');
    return Array.isArray(runs) ? runs.filter(run => run && Number.isFinite(run.ms) && Array.isArray(run.questions)) : [];
  } catch { return []; }
}
export function best(runs, level, course) {
  return runs.filter(run => run.level === level && run.course === course)
    .reduce((time, run) => Math.min(time, run.ms), Infinity);
}
export function save(run, storage) {
  const runs = history(storage);
  const previous = best(runs, run.level, run.course);
  let stored = false;
  try {
    (storage ?? globalThis.localStorage).setItem(historyKey, JSON.stringify([run, ...runs]));
    stored = true;
  } catch { /* The current result is still available on screen. */ }
  return { previous, best: Math.min(previous, run.ms), stored };
}
