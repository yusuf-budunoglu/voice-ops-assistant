// OpenAI-compatible chat completions with tool calling (works with OpenAI, Azure OpenAI via base URL, OpenRouter, local servers).
export function openaiProvider({
  apiKey = process.env.OPENAI_API_KEY,
  baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  model = process.env.OPENAI_MODEL || 'gpt-4.1-mini',
  fetchImpl = fetch,
} = {}) {
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set');
  return {
    name: `openai:${model}`,
    async complete({ system, messages, tools }) {
      const body = {
        model,
        temperature: 0,
        messages: [{ role: 'system', content: system }, ...messages.map(toOpenAI)],
        tools: tools.map((t) => ({ type: 'function', function: t })),
      };
      const res = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`openai ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const msg = (await res.json()).choices[0].message;
      return {
        text: msg.content || '',
        calls: (msg.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) })),
      };
    },
  };
}

function parseArgs(s) {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
}

function toOpenAI(m) {
  if (m.role === 'tool') return { role: 'tool', tool_call_id: m.id, content: m.content };
  if (m.role === 'assistant' && m.calls?.length)
    return {
      role: 'assistant',
      content: m.content || null,
      tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })),
    };
  return { role: m.role, content: m.content };
}
