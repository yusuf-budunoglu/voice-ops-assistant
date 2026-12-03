// Everything a tool may touch lives here, so tests can build an isolated context.
import { EventEmitter } from 'node:events';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Index, loadSections } from './kb.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export class Outbox {
  constructor() {
    this.items = new Map();
  }
  add({ to, subject, body }) {
    const d = { id: randomUUID().slice(0, 8), to, subject, body, status: 'awaiting_approval', created: new Date().toISOString() };
    this.items.set(d.id, d);
    return d;
  }
  // Approval comes from a person in the panel, never from the model: there is no tool for it.
  decide(id, approve) {
    const d = this.items.get(id);
    if (!d || d.status !== 'awaiting_approval') return null;
    d.status = approve ? 'approved' : 'rejected';
    d.decided = new Date().toISOString();
    return d;
  }
  list() {
    return [...this.items.values()];
  }
}

export class Screens extends EventEmitter {
  constructor() {
    super();
    this.state = new Map();
  }
  publish(screen, payload) {
    const msg = { ...payload, at: new Date().toISOString() };
    this.state.set(screen, msg);
    this.emit('update', screen, msg);
  }
}

export function createContext({
  root = ROOT,
  allow = ['read', 'write', 'display'],
  now = () => new Date(),
  auditFile = join(root, 'logs', 'audit.jsonl'),
} = {}) {
  const kb = new Index(loadSections(join(root, 'kb')));
  const schedule = JSON.parse(readFileSync(join(root, 'data', 'schedule.json'), 'utf8'));
  let audit;
  if (auditFile) {
    mkdirSync(dirname(auditFile), { recursive: true });
    audit = (entry) => appendFileSync(auditFile, JSON.stringify(entry) + '\n');
  }
  return { kb, schedule, docsDir: join(root, 'docs'), outbox: new Outbox(), screens: new Screens(), allow, now, audit };
}
