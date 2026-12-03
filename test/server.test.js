import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { createContext } from '../src/context.js';
import { rulesProvider } from '../src/providers/rules.js';

async function start(opts = {}) {
  const { server } = createApp({ ctx: createContext({ auditFile: null }), provider: rulesProvider(), ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

test('command → draft → human approval', async () => {
  const { base, close } = await start();
  try {
    const r = await fetch(`${base}/api/command`, { method: 'POST', body: JSON.stringify({ text: 'Napisz maila do jan@example.com o nowym grafiku' }) }).then((r) => r.json());
    assert.equal(r.steps[0].name, 'draft_email');
    const { drafts } = await fetch(`${base}/api/drafts`).then((r) => r.json());
    assert.equal(drafts.length, 1);
    const ok = await fetch(`${base}/api/drafts/${drafts[0].id}/approve`, { method: 'POST' });
    assert.equal(ok.status, 200);
    const again = await fetch(`${base}/api/drafts/${drafts[0].id}/approve`, { method: 'POST' });
    assert.equal(again.status, 404);
  } finally {
    await close();
  }
});

test('panel token protects the API', async () => {
  const { base, close } = await start({ token: 'secret' });
  try {
    assert.equal((await fetch(`${base}/api/drafts`)).status, 401);
    assert.equal((await fetch(`${base}/api/drafts`, { headers: { 'x-panel-token': 'secret' } })).status, 200);
  } finally {
    await close();
  }
});

test('static files cannot escape web/', async () => {
  const { base, close } = await start();
  try {
    assert.equal((await fetch(`${base}/screen/2`)).status, 200);
    assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
    assert.equal((await fetch(`${base}/api/command`, { method: 'POST', body: '{bad' })).status, 400);
  } finally {
    await close();
  }
});
