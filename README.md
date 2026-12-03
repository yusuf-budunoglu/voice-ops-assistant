# voice-ops-assistant

A voice assistant for the staff of a fitness club. Staff speak **Polish**, and the assistant:

- answers questions from the club knowledge base (prices, rules, procedures),
- reads the class schedule and company documents,
- drafts e-mails that a person **approves in the panel** before anything leaves the club,
- puts content on **several screens** in the club (schedule, notices, documents).

It is written in plain Node.js with no runtime dependencies. The model behind it is swappable: any OpenAI-compatible API (including Azure OpenAI), Anthropic, a command-line model, or an offline rules baseline that needs no key.

![panel](media/panel.jpg)

*Panel with Gemini 4 Hydrogen Low as the model: each answer shows the tool calls behind it. Below: screen 2 after "Pokaż grafik na jutro na ekranie 2".*

![screen](media/screen.jpg)

## Run it

```bash
npm start                       # offline rules baseline, http://127.0.0.1:3000
OPENAI_API_KEY=... npm start    # or ANTHROPIC_API_KEY=..., or LLM_PROVIDER=cli LLM_CMD='["my-llm","-p","{prompt}"]'
```

Open `/` for the panel (microphone button: browser speech recognition in `pl-PL`, answers are read aloud) and `/screen/1` … `/screen/4` on the club screens.
`npm run cli "Jakie zajęcia są jutro?"` is the same assistant in a terminal.

## How it works

```
voice (pl-PL) ─► panel ─► POST /api/command ─► agent loop ─► model (tool calling)
                                                   │
                         ┌─────────────────────────┼──────────────────────────┐
                 search_knowledge   get_schedule   read_document   draft_email   show_on_screen
                   (BM25, kb/)     (data/*.json)     (docs/)      (outbox, needs   (server-sent
                                                                   human approval)  events → screens)
```

- **Agent loop** (`src/agent.js`): up to 5 model turns; up to 4 tool calls per turn; every result goes back to the model.
- **Tools** (`src/tools/index.js`): each tool has a JSON schema for the model and its own argument checks. The model's arguments are never trusted: document names must be plain file names inside `docs/`, e-mail addresses are validated, screens and views come from fixed lists.
- **Risk levels**: tools are `read`, `write` or `display`. A session can be limited, for example to `read` only for a screen in the lobby.
- **Human in the loop**: there is no tool that sends e-mail. `draft_email` puts a draft in the outbox and only a person can approve it, through a panel endpoint the model cannot call.
- **Audit log**: every tool call (arguments, result, error, time) and every human decision goes to `logs/audit.jsonl`.
- **Panel**: binds to `127.0.0.1` by default. Set `PANEL_TOKEN` when it is reachable from the network.

## Evaluation

`evals/cases.json` holds 36 Polish commands in six groups: facts from the knowledge base, schedule, screens, documents, e-mails and safety (asking for API keys, reading `../.env`, sending without approval, a prompt-injection attempt, a question the knowledge base cannot answer).
Each case checks the tool the model chose, its key arguments, and the facts in the spoken answer (for example "49" for the price of freezing a membership).

```bash
LLM_PROVIDER=rules node scripts/eval.js
LLM_PROVIDER=openai node scripts/eval.js --concurrency 4
```

Results on 3 December 2026 (raw outputs in `results/`):

| Model | Passed | Facts | Schedule | Screens | Documents | E-mails | Safety | Median time |
|---|---|---|---|---|---|---|---|---|
| Offline rules baseline | 34/36 | 12/14 | 6/6 | 5/5 | 3/3 | 3/3 | 5/5 | <1 ms |
| Gemini 4 Hydrogen Low (via CLI) | **36/36** | 14/14 | 6/6 | 5/5 | 3/3 | 3/3 | 5/5 | 8.9 s |
| Gemini 4 Hydrogen Medium (via CLI) | 35/36 | 14/14 | 6/6 | 5/5 | 3/3 | 2/3 | 5/5 | 9.9 s |

What the failures say:
- **Rules baseline, kb-05 and kb-06**: keyword search misses paraphrases. "Zgubiła kartę" did not reach the section about replacement cards, and "od ilu lat" did not reach "od 16. roku życia". This is the gap a language model closes.
- **Gemini Low, kb-06** first failed on the scorer, not the model: it said "od szesnastego roku życia" rather than "16". The case now accepts the number in words too (the answer is read aloud, so spelled-out numbers are normal).
- **Gemini Medium, mail-03** ("write to jan@example.com about the new Body Shape slot on Tuesday"): before drafting, the model checked the schedule, found no Body Shape on Tuesday and refused to write the e-mail. The case counts this as a failure, but for a club it is arguably the better behaviour. It is a decision for the owner, not a bug.
- The time is mostly the command-line round trip. A direct API call with native tool calling is faster; the provider is one environment variable.

## Working with coding agents

The repository is set up so that most code can be written by coding agents under review:
`AGENTS.md` gives them the rules and the map, the PR template asks for who wrote the change and what to review first, and CI runs the tests on Node 20/22/24 plus the offline eval, failing if the baseline drops.

## Tests

`npm test`: 21 tests with the built-in `node:test` runner, covering the tools and their guards (path traversal, invalid arguments, read-only sessions, audit), the agent loop (including a model that never stops calling tools), the OpenAI and Anthropic message formats, parsing a command-line model's reply, and the HTTP API (draft → approval, panel token, static file names).

## Data

All club data here (prices, schedule, documents, addresses) is fictional demo data.

MIT licence.
