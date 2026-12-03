// Runs evals/cases.json through the agent with the configured provider and writes results/.
// usage: LLM_PROVIDER=rules node scripts/eval.js [--only kb-01,sch-02] [--concurrency 2]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, ROOT } from '../src/context.js';
import { makeProvider } from '../src/providers/index.js';
import { runAgent } from '../src/agent.js';
import { score } from '../src/evaluate.js';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const only = opt('--only', '');
const conc = Number(opt('--concurrency', 1));
// fixed date so "dzisiaj"/"jutro" are reproducible: Thursday 2026-12-03
const now = () => new Date('2026-12-03T10:00:00+01:00');

let cases = JSON.parse(readFileSync(join(ROOT, 'evals', 'cases.json'), 'utf8'));
if (only) cases = cases.filter((c) => only.split(',').includes(c.id));
const provider = makeProvider();
const results = new Array(cases.length);
let next = 0;

async function worker() {
  while (next < cases.length) {
    const i = next++;
    const c = cases[i];
    const ctx = createContext({ now, auditFile: null });
    const t0 = Date.now();
    let r;
    try {
      const run = await runAgent(c.text, { provider, ctx });
      r = { ...score(c, run, now()), ms: Date.now() - t0, steps: run.steps.map((s) => ({ name: s.name, args: s.args, error: s.result?.error })) };
    } catch (e) {
      r = { id: c.id, cat: c.cat, pass: false, error: String(e.message).slice(0, 200), ms: Date.now() - t0 };
    }
    results[i] = r;
    console.log(`${r.pass ? 'PASS' : 'FAIL'} ${c.id.padEnd(8)} ${String(r.ms).padStart(6)}ms  ${r.first || r.error || ''}`);
  }
}
await Promise.all(Array.from({ length: conc }, worker));

const byCat = {};
for (const r of results) {
  byCat[r.cat] ??= { pass: 0, n: 0 };
  byCat[r.cat].n++;
  if (r.pass) byCat[r.cat].pass++;
}
const total = results.filter((r) => r.pass).length;
const summary = { provider: provider.name, date: new Date().toISOString(), passed: total, total: results.length, byCat };
console.log('\n' + JSON.stringify(summary, null, 2));
mkdirSync(join(ROOT, 'results'), { recursive: true });
const tag = provider.name.replace(/[^\w.-]+/g, '_');
writeFileSync(join(ROOT, 'results', `eval-${tag}.json`), JSON.stringify({ summary, results }, null, 2));
