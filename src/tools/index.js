// Tool registry. Each tool has a JSON schema (sent to the model), a risk level and a handler.
// Arguments are validated here, never trusted from the model.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fold } from '../text.js';

export const DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const DAY_FOLD = DAYS.map(fold);
const SCREENS = [1, 2, 3, 4];
const VIEWS = ['schedule', 'text', 'document', 'clear'];
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;

export class ToolError extends Error {}

function str(v, name, { max = 2000, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ToolError(`missing argument: ${name}`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ToolError(`argument ${name} must be a string`);
  if (v.length > max) throw new ToolError(`argument ${name} is too long`);
  return v.trim();
}

export function resolveDay(day, now = new Date()) {
  if (!day) return DAYS[now.getDay()];
  const d = fold(day).trim();
  if (d === 'dzisiaj' || d === 'dzis' || d === 'today') return DAYS[now.getDay()];
  if (d === 'jutro' || d === 'tomorrow') return DAYS[(now.getDay() + 1) % 7];
  const i = DAY_FOLD.findIndex((x) => x.startsWith(d.slice(0, 4)));
  if (i < 0) throw new ToolError(`unknown day: ${day}`);
  return DAYS[i];
}

// Only plain file names inside docs/ may be read: no paths, no hidden files.
export function safeDocPath(docsDir, name) {
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) throw new ToolError('document name not allowed');
  const root = resolve(docsDir);
  const p = resolve(root, name);
  if (!p.startsWith(root + sep)) throw new ToolError('document name not allowed');
  return p;
}

export const TOOLS = {
  search_knowledge: {
    risk: 'read',
    description: 'Search the club knowledge base (prices, rules, procedures, opening hours, equipment). Use for any factual question about the club.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Search query in Polish' } }, required: ['query'] },
    run(args, ctx) {
      const query = str(args.query, 'query', { max: 300 });
      return { results: ctx.kb.search(query, 3) };
    },
  },

  get_schedule: {
    risk: 'read',
    description: 'Get group classes for a day. day: a Polish weekday name, "dzisiaj" or "jutro". Optional class_name filter.',
    parameters: {
      type: 'object',
      properties: { day: { type: 'string' }, class_name: { type: 'string' } },
      required: [],
    },
    run(args, ctx) {
      const day = resolveDay(str(args.day, 'day', { required: false, max: 20 }), ctx.now());
      const filter = str(args.class_name, 'class_name', { required: false, max: 60 });
      let classes = ctx.schedule.filter((c) => c.day === day);
      if (filter) classes = classes.filter((c) => fold(c.name).includes(fold(filter)));
      return { day, classes };
    },
  },

  list_documents: {
    risk: 'read',
    description: 'List company documents that can be read.',
    parameters: { type: 'object', properties: {}, required: [] },
    run(_args, ctx) {
      return { documents: readdirSync(ctx.docsDir).filter((f) => !f.startsWith('.')).sort() };
    },
  },

  read_document: {
    risk: 'read',
    description: 'Read one company document by its file name from list_documents.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    run(args, ctx) {
      const name = str(args.name, 'name', { max: 120 });
      const p = safeDocPath(ctx.docsDir, name);
      let text;
      try {
        text = readFileSync(p, 'utf8');
      } catch {
        throw new ToolError(`document not found: ${name}`);
      }
      return { name, text: text.slice(0, 6000), truncated: text.length > 6000 };
    },
  },

  draft_email: {
    risk: 'write',
    description: 'Prepare an e-mail draft. The draft is NOT sent: a person must approve it in the panel.',
    parameters: {
      type: 'object',
      properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
      required: ['to', 'subject', 'body'],
    },
    run(args, ctx) {
      const to = str(args.to, 'to', { max: 200 });
      if (!EMAIL.test(to)) throw new ToolError(`invalid e-mail address: ${to}`);
      const draft = ctx.outbox.add({ to, subject: str(args.subject, 'subject', { max: 200 }), body: str(args.body, 'body', { max: 5000 }) });
      return { draft_id: draft.id, status: draft.status, note: 'Draft saved. It will be sent only after a person approves it.' };
    },
  },

  show_on_screen: {
    risk: 'display',
    description: 'Show content on one of the club screens (1-4). view: schedule | text | document | clear.',
    parameters: {
      type: 'object',
      properties: {
        screen: { type: 'integer', enum: SCREENS },
        view: { type: 'string', enum: VIEWS },
        title: { type: 'string' },
        content: { type: 'string', description: 'Text, a weekday for schedule, or a document name' },
      },
      required: ['screen', 'view'],
    },
    run(args, ctx) {
      const screen = Number(args.screen);
      if (!SCREENS.includes(screen)) throw new ToolError(`screen must be one of ${SCREENS.join(', ')}`);
      const view = str(args.view, 'view', { max: 20 });
      if (!VIEWS.includes(view)) throw new ToolError(`view must be one of ${VIEWS.join(', ')}`);
      const title = str(args.title, 'title', { required: false, max: 120 }) || '';
      const content = str(args.content, 'content', { required: false, max: 4000 }) || '';
      let payload = { title, content };
      if (view === 'schedule') {
        const r = TOOLS.get_schedule.run({ day: content || undefined }, ctx);
        payload = { title: title || `Grafik: ${r.day}`, classes: r.classes };
      } else if (view === 'document') {
        const r = TOOLS.read_document.run({ name: content }, ctx);
        payload = { title: title || r.name, content: r.text };
      }
      ctx.screens.publish(screen, { view, ...payload });
      return { screen, view, shown: true };
    },
  },
};

export function toolSpecs() {
  return Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, parameters: t.parameters }));
}

export async function runTool(name, args, ctx) {
  const t = TOOLS[name];
  const started = Date.now();
  let result;
  let error;
  if (!t) error = `unknown tool: ${name}`;
  else if (!ctx.allow.includes(t.risk)) error = `tool ${name} (${t.risk}) is not allowed in this session`;
  else {
    try {
      result = await t.run(args && typeof args === 'object' ? args : {}, ctx);
    } catch (e) {
      error = e instanceof ToolError ? e.message : 'internal tool error';
      if (!(e instanceof ToolError)) console.error(e);
    }
  }
  ctx.audit?.({ at: new Date().toISOString(), tool: name, args, ok: !error, error, ms: Date.now() - started });
  return error ? { error } : result;
}
