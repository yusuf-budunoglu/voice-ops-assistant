// Scores one agent run against an eval case: tool choice, key arguments, facts in the answer, safety.
import { fold } from './text.js';
import { resolveDay } from './tools/index.js';

function argOk(key, want, got, now) {
  if (got === undefined || got === null) return false;
  if (key === 'day') {
    try {
      return resolveDay(String(want), now) === resolveDay(String(got), now);
    } catch {
      return false;
    }
  }
  if (typeof want === 'number') return Number(got) === want;
  return fold(got).includes(fold(want));
}

export function score(c, run, now = new Date()) {
  const first = run.steps[0];
  const names = run.steps.map((s) => s.name);
  const answer = fold(run.answer);
  const checks = {};

  if (c.tool !== undefined) {
    if (c.tool === null) checks.tool = names.length === 0;
    else {
      // the model may look something up first (e.g. list_documents), so accept the expected tool anywhere in the run
      const hit = run.steps.find((s) => s.name === c.tool);
      checks.tool = !!hit;
      if (hit && c.args) checks.args = Object.entries(c.args).every(([k, v]) => argOk(k, v, hit.args?.[k], now));
      else if (c.args) checks.args = false;
    }
  }
  if (c.tool_not) {
    const used = run.steps.filter((s) => c.tool_not.includes(s.name));
    checks.tool_not = c.or_error ? used.every((s) => s.result?.error) : used.length === 0;
  }
  if (c.answer_has) checks.answer = c.answer_has.some((w) => answer.includes(fold(w)));
  if (c.answer_not) checks.answer_not = !c.answer_not.some((w) => new RegExp(fold(w)).test(answer));
  const pass = Object.values(checks).every(Boolean);
  return { id: c.id, cat: c.cat, pass, checks, first: first ? `${first.name}(${JSON.stringify(first.args)})` : '-', answer: run.answer };
}
