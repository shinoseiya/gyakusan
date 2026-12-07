import { blockIndex, Selection } from './selection.js';
import { transform } from './transform.js';

const stats = () => ({ steps: 0, mistakes: 0, undos: 0, selections: 0 });
export const formatTime = ms => {
  const cs = Math.floor(Math.max(0, ms) / 10);
  return `${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
export class Session {
  constructor(problems, now = () => performance.now()) {
    this.problems = problems;
    this.now = now;
    this.phase = 'countdown';
    this.results = [];
    this.completedMs = 0;
    this.index = 0;
    this.load();
  }
  load() {
    this.problem = this.problems[this.index];
    this.equation = this.problem.equation;
    this.stats = stats();
    this.undoStack = [];
    this.waiting = false;
    this.selectFresh();
  }
  selectFresh() { this.selection = new Selection(blockIndex(this.equation)); }
  start() {
    if (this.phase !== 'countdown') return;
    this.playStarted = this.questionStarted = this.now();
    this.phase = 'active';
  }
  elapsed() {
    if (this.phase === 'aborted') return this.abortedMs;
    return this.completedMs + (this.phase === 'active' ? this.now() - this.questionStarted : 0);
  }
  playElapsed() {
    return this.playStarted === undefined ? 0 : (this.playFinished ?? this.now()) - this.playStarted;
  }
  select(method, id) {
    if (this.phase !== 'active' || this.waiting) return false;
    const changed = this.selection[method](id);
    if (changed) this.stats.selections++;
    return changed;
  }
  attempt(action, ids = this.selection.ids, destination) {
    if (this.phase !== 'active' || this.waiting) return null;
    const result = transform(this.equation, action, ids, destination);
    if (result.error || result.choices) {
      if (result.error && !result.prompt) this.stats.mistakes++;
      return result;
    }
    this.undoStack.push(this.equation);
    this.equation = result.equation;
    this.stats.steps++;
    this.waiting = true;
    this.selectFresh();
    return result;
  }
  settle(result) {
    if (!this.waiting || this.phase !== 'active') return;
    this.waiting = false;
    if (!result.solved) return;
    const now = this.now();
    const ms = now - this.questionStarted;
    this.completedMs += ms;
    this.results.push({ ...this.stats, ms, source: this.problem.source,
      category: this.problem.category, reference: this.problem.reference });
    this.phase = this.index === this.problems.length - 1 ? 'finished' : 'feedback';
    if (this.phase === 'finished') this.playFinished = now;
  }
  advance() {
    if (this.phase !== 'feedback') return false;
    this.index++;
    this.load();
    this.questionStarted = this.now();
    this.phase = 'active';
    return true;
  }
  undo() {
    if (this.phase !== 'active' || this.waiting || !this.undoStack.length) return false;
    this.equation = this.undoStack.pop();
    this.selectFresh();
    this.stats.undos++;
    return true;
  }
  abort() {
    if (['active', 'countdown', 'feedback'].includes(this.phase)) {
      this.abortedMs = this.elapsed();
      this.playFinished = this.now();
      this.phase = 'aborted';
    }
  }
}
