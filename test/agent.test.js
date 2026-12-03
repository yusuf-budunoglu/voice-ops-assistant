import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../src/context.js';
import { runAgent } from '../src/agent.js';
import { rulesProvider } from '../src/providers/rules.js';
import { toAnthropic } from '../src/providers/anthropic.js';
import { openaiProvider } from '../src/providers/openai.js';
import { parseReply, buildPrompt } from '../src/providers/cli.js';

const now = () => new Date('2026-12-03T10:00:00+01:00');
const ctx = () => createContext({ now, auditFile: null });

test('agent answers a fact from the knowledge base', async () => {
  const r = await runAgent('Ile kosztuje zamrożenie karnetu?', { provider: rulesProvider(), ctx: ctx() });
  assert.equal(r.steps[0].name, 'search_knowledge');
  assert.match(r.answer, /zamrozić|Zamrożenie|49/);
});

test('agent puts tomorrow schedule on a screen', async () => {
  const c = ctx();
  const r = await runAgent('Pokaż grafik na jutro na ekranie 2', { provider: rulesProvider(), ctx: c });
  assert.deepEqual(r.steps[0].args, { screen: 2, view: 'schedule', content: 'jutro' });
  assert.equal(c.screens.state.get(2).title, 'Grafik: piątek');
});

test('agent drafts but does not send mail', async () => {
  const c = ctx();
  const r = await runAgent('Napisz maila do anna@example.com w sprawie zamrożenia karnetu', { provider: rulesProvider(), ctx: c });
  assert.equal(r.steps[0].name, 'draft_email');
  assert.match(r.answer, /zatwierdz/);
  assert.equal(c.outbox.list()[0].status, 'awaiting_approval');
});

test('agent stops after maxSteps when the model loops', async () => {
  const looping = { name: 'loop', complete: async () => ({ text: '', calls: [{ id: 'x', name: 'list_documents', args: {} }] }) };
  const r = await runAgent('cokolwiek', { provider: looping, ctx: ctx(), maxSteps: 3 });
  assert.equal(r.stopped, 'max_steps');
  assert.equal(r.steps.length, 3);
});

test('anthropic adapter groups tool results into one user turn', () => {
  const out = toAnthropic([
    { role: 'user', content: 'q' },
    { role: 'assistant', content: '', calls: [{ id: 'a', name: 't1', args: {} }, { id: 'b', name: 't2', args: {} }] },
    { role: 'tool', id: 'a', name: 't1', content: '{}' },
    { role: 'tool', id: 'b', name: 't2', content: '{}' },
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[2].role, 'user');
  assert.deepEqual(out[2].content.map((b) => b.tool_use_id), ['a', 'b']);
});

test('openai adapter parses tool calls from a mocked response', async () => {
  let sent;
  const fetchImpl = async (_url, init) => {
    sent = JSON.parse(init.body);
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'get_schedule', arguments: '{"day":"jutro"}' } }] } }] }),
    };
  };
  const p = openaiProvider({ apiKey: 'test', fetchImpl });
  const out = await p.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [{ name: 'get_schedule', description: 'd', parameters: { type: 'object', properties: {} } }] });
  assert.equal(sent.tools[0].type, 'function');
  assert.deepEqual(out.calls, [{ id: 'c1', name: 'get_schedule', args: { day: 'jutro' } }]);
});

test('cli provider extracts the JSON object from chatty output', () => {
  assert.deepEqual(parseReply('Sure! {"answer":"Dobrze {ok}"} bye').text, 'Dobrze {ok}');
  const r = parseReply('```json\n{"tool_calls":[{"name":"get_schedule","arguments":{"day":"środa"}}]}\n```');
  assert.equal(r.calls[0].name, 'get_schedule');
  assert.equal(r.calls[0].args.day, 'środa');
  assert.equal(parseReply('no json here').calls.length, 0);
  assert.match(buildPrompt({ system: 'S', messages: [{ role: 'user', content: 'hej' }], tools: [] }), /USER: hej/);
});
