// HTTP server: control panel, screen pages (server-sent events) and the command API.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, ROOT } from './context.js';
import { makeProvider } from './providers/index.js';
import { runAgent } from './agent.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export function createApp({ ctx = createContext(), provider = makeProvider(), token = process.env.PANEL_TOKEN } = {}) {
  const sessions = new Map();

  const send = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };

  const body = (req) =>
    new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c) => {
        data += c;
        if (data.length > 20_000) {
          reject(new Error('too large'));
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          reject(new Error('bad json'));
        }
      });
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    try {
      if (path.startsWith('/api/') && token && req.headers['x-panel-token'] !== token) return send(res, 401, { error: 'unauthorized' });

      if (req.method === 'POST' && path === '/api/command') {
        const { text, session = 'default' } = await body(req);
        if (!text || typeof text !== 'string') return send(res, 400, { error: 'text required' });
        const history = sessions.get(session) || [];
        const t0 = Date.now();
        const r = await runAgent(text, { provider, ctx, history });
        sessions.set(session, r.messages.slice(-20));
        return send(res, 200, { answer: r.answer, steps: r.steps, ms: Date.now() - t0, provider: provider.name });
      }
      if (req.method === 'GET' && path === '/api/drafts') return send(res, 200, { drafts: ctx.outbox.list() });
      const m = path.match(/^\/api\/drafts\/(\w+)\/(approve|reject)$/);
      if (req.method === 'POST' && m) {
        const d = ctx.outbox.decide(m[1], m[2] === 'approve');
        ctx.audit?.({ at: new Date().toISOString(), human: m[2], draft: m[1], ok: !!d });
        return d ? send(res, 200, { draft: d }) : send(res, 404, { error: 'no pending draft' });
      }
      const ev = path.match(/^\/events\/screen\/([1-4])$/);
      if (ev) {
        const n = Number(ev[1]);
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        const push = (s, msg) => s === n && res.write(`data: ${JSON.stringify(msg)}\n\n`);
        if (ctx.screens.state.has(n)) push(n, ctx.screens.state.get(n));
        ctx.screens.on('update', push);
        req.on('close', () => ctx.screens.off('update', push));
        return;
      }
      if (req.method === 'GET') {
        const file = path === '/' ? 'index.html' : /^\/screen\/[1-4]$/.test(path) ? 'screen.html' : path.slice(1);
        if (!/^[\w.-]+$/.test(file)) return send(res, 404, { error: 'not found' });
        try {
          const data = await readFile(join(ROOT, 'web', file));
          res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
          return res.end(data);
        } catch {
          return send(res, 404, { error: 'not found' });
        }
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      const client = e.message === 'bad json' || e.message === 'too large';
      if (!client) console.error(e);
      send(res, client ? 400 : 500, { error: client ? e.message : 'server error' });
    }
  });
  return { server, ctx, provider };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, provider } = createApp();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`panel: http://${host}:${port}  screens: /screen/1..4  model: ${provider.name}`));
}
