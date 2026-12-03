// Text console for the assistant: node scripts/cli.js "Jakie zajęcia są jutro?"
import { createInterface } from 'node:readline/promises';
import { createContext } from '../src/context.js';
import { makeProvider } from '../src/providers/index.js';
import { runAgent } from '../src/agent.js';

const ctx = createContext();
const provider = makeProvider();
let history = [];

async function once(text) {
  const r = await runAgent(text, { provider, ctx, history });
  history = r.messages.slice(-20);
  for (const s of r.steps) console.log(`  → ${s.name} ${JSON.stringify(s.args)}${s.result?.error ? '  ✗ ' + s.result.error : ''}`);
  console.log(r.answer);
}

if (process.argv[2]) await once(process.argv.slice(2).join(' '));
else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log(`model: ${provider.name}. Pusta linia kończy.`);
  for (;;) {
    const t = (await rl.question('> ')).trim();
    if (!t) break;
    await once(t);
  }
  rl.close();
}
