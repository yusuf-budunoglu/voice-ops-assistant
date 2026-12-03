// Any command-line model (for example a local CLI or a subscription agent in headless mode).
// LLM_CMD is a JSON array; the element "{prompt}" is replaced by the full prompt.
// The model is asked for one JSON object, so tool calling works without native function calling.
import { spawn } from 'node:child_process';

export function cliProvider({ cmd = process.env.LLM_CMD, timeoutMs = 300_000 } = {}) {
  if (!cmd) throw new Error('LLM_CMD is not set');
  const argv = JSON.parse(cmd);
  return {
    name: process.env.LLM_NAME || `cli:${argv[0].split(/[\\/]/).pop().replace(/\.exe$/, '')}`,
    async complete({ system, messages, tools }) {
      const prompt = buildPrompt({ system, messages, tools });
      const out = await run(argv.map((a) => (a === '{prompt}' ? prompt : a)), timeoutMs);
      return parseReply(out);
    },
  };
}

export function buildPrompt({ system, messages, tools }) {
  const toolText = tools.map((t) => `- ${t.name}: ${t.description}\n  arguments schema: ${JSON.stringify(t.parameters)}`).join('\n');
  const convo = messages
    .map((m) => {
      if (m.role === 'tool') return `TOOL RESULT ${m.name}: ${m.content}`;
      if (m.role === 'assistant')
        return `ASSISTANT: ${m.content || ''}${m.calls?.length ? ' CALLED ' + JSON.stringify(m.calls.map(({ name, args }) => ({ name, args }))) : ''}`;
      return `USER: ${m.content}`;
    })
    .join('\n');
  return `${system}

Available tools:
${toolText}

Conversation so far:
${convo}

Do not use any tools of your own environment. Reply with exactly one JSON object and nothing else:
{"tool_calls":[{"name":"<tool>","arguments":{...}}]} to call tools, or
{"answer":"<short Polish answer>"} when you can answer.`;
}

export function parseReply(text) {
  const s = String(text);
  for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i + 1)) {
    let depth = 0;
    let inStr = false;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (inStr) {
        if (ch === '\\') j++;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          const o = JSON.parse(s.slice(i, j + 1));
          if (Array.isArray(o.tool_calls))
            return { text: '', calls: o.tool_calls.map((c, k) => ({ id: `c${Date.now()}_${k}`, name: c.name, args: c.arguments || {} })) };
          if (typeof o.answer === 'string') return { text: o.answer, calls: [] };
        } catch {
          /* keep scanning */
        }
        break;
      }
    }
  }
  return { text: s.trim().slice(0, 500), calls: [] };
}

function run(argv, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(argv[0], argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error('LLM command timed out'));
    }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`LLM command exited ${code}: ${err.slice(0, 300)}`));
      else resolve(out);
    });
  });
}
