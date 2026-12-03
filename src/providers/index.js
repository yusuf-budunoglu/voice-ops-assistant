import { openaiProvider } from './openai.js';
import { anthropicProvider } from './anthropic.js';
import { cliProvider } from './cli.js';
import { rulesProvider } from './rules.js';

// LLM_PROVIDER=openai|anthropic|cli|rules. Without configuration the offline rules provider is used.
export function makeProvider(name = process.env.LLM_PROVIDER) {
  if (!name) name = process.env.OPENAI_API_KEY ? 'openai' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : process.env.LLM_CMD ? 'cli' : 'rules';
  if (name === 'openai') return openaiProvider();
  if (name === 'anthropic') return anthropicProvider();
  if (name === 'cli') return cliProvider();
  if (name === 'rules') return rulesProvider();
  throw new Error(`unknown provider: ${name}`);
}
