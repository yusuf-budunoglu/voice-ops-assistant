# Instructions for coding agents

This file is read by coding agents (Claude Code, Codex, Cursor, Grok) before they change this repository.
A person plans the task, an agent writes the change on a branch, CI runs, and a person reviews and merges the pull request.

## Ground rules
- Node.js ≥ 20, ES modules, **no new runtime dependencies** without asking in the PR description.
- Every change comes with tests in `test/`. Run `npm test` and `LLM_PROVIDER=rules npm run eval` before opening the PR.
- Do not weaken a guard to make a test pass. Guards live in `src/tools/index.js` (argument validation, `safeDocPath`, risk levels) and `src/server.js` (panel token, body limit, static file names).
- Tools with side effects never act on their own: e-mail is only drafted; a person approves it in the panel. Do not add a tool that sends, deletes or pays.
- Secrets come from environment variables only. Never commit `.env`, keys, logs or real customer data. Demo data is fictional.
- User-facing text is Polish; code, comments and commit messages are English.

## Where things are
| Path | What |
|---|---|
| `src/agent.js` | agent loop and system prompt |
| `src/tools/index.js` | tool schemas, validation, audit |
| `src/providers/` | OpenAI-compatible, Anthropic, command-line model, offline rules |
| `src/server.js`, `web/` | panel, screens (server-sent events), API |
| `kb/`, `docs/`, `data/` | knowledge base, readable documents, class schedule |
| `evals/cases.json`, `scripts/eval.js` | evaluation set and runner |

## Definition of done
1. Tests and the rules eval pass in CI.
2. If behaviour the model sees changed (tool schema, prompt), add or update an eval case.
3. The PR description says what changed, how it was checked, and what the reviewer should look at first.
