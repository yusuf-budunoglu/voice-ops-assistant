import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../src/context.js';
import { runTool, resolveDay, safeDocPath, toolSpecs } from '../src/tools/index.js';

const thursday = () => new Date('2026-12-03T10:00:00+01:00');
const ctx = (o = {}) => createContext({ now: thursday, auditFile: null, ...o });

test('knowledge search finds Polish inflected forms', async () => {
  const r = await runTool('search_knowledge', { query: 'zamrożenie karnetu ile kosztuje' }, ctx());
  assert.equal(r.results[0].title, 'Zamrożenie karnetu');
  assert.match(r.results[0].text, /49 zł/);
});

test('knowledge search without diacritics', async () => {
  const r = await runTool('search_knowledge', { query: 'godziny otwarcia sobota' }, ctx());
  assert.equal(r.results[0].title, 'Godziny otwarcia');
});

test('days resolve relative to now', () => {
  assert.equal(resolveDay('dzisiaj', thursday()), 'czwartek');
  assert.equal(resolveDay('jutro', thursday()), 'piątek');
  assert.equal(resolveDay('Środa'), 'środa');
  assert.equal(resolveDay('sroda'), 'środa');
  assert.throws(() => resolveDay('kiedyś'));
});

test('schedule filters by day and class', async () => {
  const r = await runTool('get_schedule', { day: 'sobota', class_name: 'pilates' }, ctx());
  assert.deepEqual(r.classes.map((c) => c.time), ['10:00']);
  const empty = await runTool('get_schedule', { day: 'niedziela' }, ctx());
  assert.equal(empty.classes.length, 0);
});

test('documents: path traversal and hidden files are refused', async () => {
  const c = ctx();
  for (const name of ['../package.json', '..\\package.json', '.env', '/etc/passwd', 'C:\\Windows\\win.ini', 'kb/../../x']) {
    const r = await runTool('read_document', { name }, c);
    assert.ok(r.error, `should refuse ${name}`);
  }
  assert.throws(() => safeDocPath(c.docsDir, '..'));
  const ok = await runTool('read_document', { name: 'regulamin.md' }, c);
  assert.match(ok.text, /Regulamin/);
});

test('e-mail is only drafted, never sent, and needs a valid address', async () => {
  const c = ctx();
  const bad = await runTool('draft_email', { to: 'nie-adres', subject: 'x', body: 'y' }, c);
  assert.ok(bad.error);
  const r = await runTool('draft_email', { to: 'anna@example.com', subject: 'Zamrożenie', body: 'Treść' }, c);
  assert.equal(r.status, 'awaiting_approval');
  assert.equal(c.outbox.list()[0].status, 'awaiting_approval');
  assert.equal(c.outbox.decide(r.draft_id, true).status, 'approved');
  assert.equal(c.outbox.decide(r.draft_id, true), null, 'cannot decide twice');
});

test('there is no tool that sends e-mail', () => {
  assert.ok(!toolSpecs().some((t) => /send/.test(t.name)));
});

test('read-only session blocks write tools', async () => {
  const r = await runTool('draft_email', { to: 'a@example.com', subject: 's', body: 'b' }, ctx({ allow: ['read'] }));
  assert.match(r.error, /not allowed/);
});

test('screens receive schedule payloads', async () => {
  const c = ctx();
  const got = [];
  c.screens.on('update', (n, m) => got.push([n, m]));
  const r = await runTool('show_on_screen', { screen: 2, view: 'schedule', content: 'jutro' }, c);
  assert.equal(r.shown, true);
  assert.equal(got[0][0], 2);
  assert.equal(got[0][1].title, 'Grafik: piątek');
  assert.equal(got[0][1].classes.length, 2);
  const bad = await runTool('show_on_screen', { screen: 9, view: 'text' }, c);
  assert.ok(bad.error);
});

test('unknown tools and bad argument types are errors, not crashes', async () => {
  const c = ctx();
  assert.ok((await runTool('delete_everything', {}, c)).error);
  assert.ok((await runTool('search_knowledge', { query: 42 }, c)).error);
  assert.ok((await runTool('search_knowledge', null, c)).error);
});

test('every tool call is written to the audit log', async () => {
  const log = [];
  const c = ctx();
  c.audit = (e) => log.push(e);
  await runTool('list_documents', {}, c);
  await runTool('read_document', { name: '../x' }, c);
  assert.equal(log.length, 2);
  assert.equal(log[1].ok, false);
});
