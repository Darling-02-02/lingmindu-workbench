// Web shell for local cloud-web trial. Replaces Electron preload IPC with HTTP APIs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cloudRoot = path.resolve(here, '..');
const desktopShell = path.resolve(cloudRoot, '..', '我的工作台', '外壳');
const rendererDir = path.join(desktopShell, 'renderer');
const scenariosDir = path.join(desktopShell, 'scenarios');
const cloudScenariosDir = path.join(cloudRoot, 'scenarios');
const webPort = Number(process.env.WEB_PORT || 8088);
const dshPort = Number(process.env.DSH_PORT || 3093);
const dshToken = process.env.DSH_TOKEN || '';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
function json(res, obj, status = 200) { send(res, status, JSON.stringify(obj)); }
function safeJoin(root, rel) {
  const target = path.resolve(root, '.' + decodeURIComponent(rel));
  return target === root || target.startsWith(root + path.sep) ? target : null;
}

const orderFile = path.join(cloudRoot, 'data', 'scene-tab-order.json');
function readOrder() {
  try { return JSON.parse(fs.readFileSync(orderFile, 'utf8')); } catch { return []; }
}
function scenariosFrom(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json') && !f.startsWith('_')).sort()
    .map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(Boolean);
}
function readScenarios() {
  // Desktop scenarios stay read-only; cloud-web adds its own scenes on top and may override by id.
  const merged = new Map();
  for (const s of scenariosFrom(scenariosDir)) merged.set(s.id, s);
  for (const s of scenariosFrom(cloudScenariosDir)) merged.set(s.id, s);
  const list = [...merged.values()];
  const saved = readOrder();
  if (!Array.isArray(saved) || !saved.length) return list;
  const rank = (s) => { const i = saved.indexOf(s.id); return i < 0 ? 999 : i; };
  return list.sort((a, b) => rank(a) - rank(b));
}
function readScenario(id) {
  for (const dir of [cloudScenariosDir, scenariosDir]) {
    const f = safeJoin(dir, '/' + String(id || '') + '.json');
    if (f && fs.existsSync(f)) {
      try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
    }
  }
  return null;
}

const api = {
  'harness:url': () => ({ ok: true, url: dshToken ? `/dsh/?token=${encodeURIComponent(dshToken)}` : '/dsh/' }),
  'harness:ready': () => ({ ok: true, ready: !!dshToken }),
  'app:version': () => ({ ok: true, gui: 'cloud-web-trial', engine: '0.2.2-rc.1', runtime: process.version }),
  'boot:state': () => ({ ok: true, stage: 'ready', pct: 100, text: '云 Web 试跑已就绪', detail: 'isolated DSH', ts: Date.now() }),
  'boot:retry': () => ({ ok: true, ready: !!dshToken }),
  'scenarios:list': () => readScenarios(),
  'scenario:get': (id) => readScenario(id),
  'scenes:order:get': () => ({ ok: true, saved: Array.isArray(readOrder()) && readOrder().length > 0, order: readOrder() }),
  'scenes:order:set': (ids) => {
    try { fs.mkdirSync(path.dirname(orderFile), { recursive: true }); fs.writeFileSync(orderFile, JSON.stringify(ids || [], null, 2), 'utf8'); } catch {}
    return { ok: true, order: ids || [] };
  },
  'memory:sync': () => ({ ok: false, skipped: true, note: 'cloud-web trial: memory sync not wired yet' }),
  'balance:get': () => ({ ok: true, currency: 'CNY', total: 0, toppedUp: 0, granted: 0, isAvailable: true, demo: true }),
  'balance:refresh': () => ({ ok: true, currency: 'CNY', total: 0, toppedUp: 0, granted: 0, isAvailable: true, demo: true }),
  'topbar:pressure': () => ({ ok: true, rows: [], total: 0, at: Date.now() }),
  'topbar:pending': () => ({ ok: true, items: [], at: Date.now() }),
  'kun:sys:load': () => ({ ok: true, cpu: '—', mem: '—', gpu: '—' }),
  'plugins:list': () => ({ ok: true, rows: [] }),
  'models:list': () => ({ ok: true, rows: [] }),
  'skills:list': () => ({ ok: true, skills: [] }),
  'site:preview': () => ({ ok: true, url: '/scenarios/' }),
  'site:info': () => ({ ok: true, okNow: true }),
  'site:files:local': (rel) => api['oa:files:local'](rel),
  'plan:read': () => ({ ok: true, rows: [], days: [] }),
  'plan:workspaces': () => ({ ok: true, rows: [] }),
  'review:root': () => ({ ok: false, error: 'cloud-web trial' }),
  'review:files': () => ({ ok: true, rows: [] }),
  'review:read': () => ({ ok: false, error: 'cloud-web trial' }),
  'oa:status': () => ({ ok: true, connected: false }),
  'oa:logs': () => ({ ok: true, rows: [] }),
  'oa:paths': () => ({ ok: true, paths: [] }),
  'oa:urls': () => ({ ok: true, urls: [] }),
  'oa:files': () => ({ ok: false, err: 'cloud-web trial: no remote OA' }),
  'oa:files:local': (p) => {
    const root = safeJoin(cloudRoot, '/') || cloudRoot;
    const target = p ? safeJoin(root, '/' + String(p).replace(/\\/g, '/')) : root;
    if (!target || !fs.existsSync(target)) return { ok: false, rows: [] };
    try {
      const rows = fs.readdirSync(target, { withFileTypes: true }).map(e => ({ name: e.name, isDir: e.isDirectory(), size: e.isFile() ? fs.statSync(path.join(target, e.name)).size : 0 }));
      return { ok: true, base: target, rows };
    } catch { return { ok: false, rows: [] }; }
  },
};

function proxy(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const rest = url.pathname.replace(/^\/dsh/, '') || '/';
  // Never re-append the token: DSH redirects token -> cookie, and re-injecting it causes a redirect loop.
  const targetUrl = new URL(rest + url.search, `http://127.0.0.1:${dshPort}`);
  const headers = { ...req.headers, host: `127.0.0.1:${dshPort}` };
  const upstream = http.request(targetUrl, { method: req.method, headers }, (up) => {
    const outHeaders = { ...up.headers };
    if (outHeaders.location && String(outHeaders.location).startsWith(`http://127.0.0.1:${dshPort}`)) {
      outHeaders.location = String(outHeaders.location).replace(`http://127.0.0.1:${dshPort}`, '/dsh');
    }
    res.writeHead(up.statusCode || 502, outHeaders);
    up.pipe(res);
  });
  upstream.on('error', (e) => { if (!res.headersSent) json(res, { ok: false, error: 'DSH unreachable: ' + e.message }, 502); else res.end(); });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  if (p === '/api/health') return json(res, { ok: true, webPort, dshPort, tokenReady: !!dshToken });
  if (p.startsWith('/api/')) {
    const name = p.slice(5).replace(/^\//, '');
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      let payload;
      try { payload = body ? JSON.parse(body) : []; } catch { payload = []; }
      let target = name, args = Array.isArray(payload) ? payload : [payload];
      if (name === 'ipc' && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        target = String(payload.name || '');
        args = Array.isArray(payload.args) ? payload.args : [];
      }
      const fn = api[target];
      if (!fn) return json(res, { ok: true, ignored: true, name: target, rows: [], items: [], list: [] });
      try { return json(res, fn(...args)); } catch (e) { return json(res, { ok: false, error: e.message }, 500); }
    });
    return;
  }
  if (p === '/app-bridge.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(here, 'app-bridge.js'), 'utf8'));
  }
  if (p.startsWith('/dsh')) return proxy(req, res);
  if (p === '/scenarios' || p.startsWith('/scenarios/')) {
    const f = safeJoin(scenariosDir, p.replace(/^\/scenarios/, ''));
    if (!f || !fs.existsSync(f)) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
  }
  const rel = p === '/' ? '/index.html' : p;
  const file = safeJoin(rendererDir, rel);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
  let data = fs.readFileSync(file);
  if (file.endsWith('.html')) {
    let html = data.toString('utf8');
    html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i,
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; style-src \'self\' \'unsafe-inline\'; script-src \'self\'; img-src \'self\' data: blob:; media-src \'self\' data: blob:; frame-src \'self\' http://127.0.0.1:* http://localhost:* https:; connect-src \'self\' ws: wss: http://127.0.0.1:* http://localhost:*;">');
    // Browser has no <webview>: the static harness element is converted before renderer.js runs.
    html = html.replace(/<webview\b/gi, '<iframe').replace(/<\/webview>/gi, '</iframe>');
    html = html.replace('</head>', '<script src="/app-bridge.js"></script></head>');
    data = Buffer.from(html, 'utf8');
  }
  send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
});

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/dsh')) { socket.destroy(); return; }
  const rest = req.url.replace(/^\/dsh/, '') || '/';
  const target = new URL(rest, `http://127.0.0.1:${dshPort}`);
  const up = http.request({ host: '127.0.0.1', port: dshPort, path: target.pathname + target.search, headers: { ...req.headers, host: `127.0.0.1:${dshPort}` } });
  up.on('upgrade', (upRes, upSocket, upHead) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(upRes.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    if (upHead.length) socket.write(upHead);
    upSocket.pipe(socket); socket.pipe(upSocket);
  });
  up.on('error', () => socket.destroy());
  up.end();
});

server.listen(webPort, '127.0.0.1', () => {
  console.log(`[cloud-web] shell ready: http://127.0.0.1:${webPort}/`);
  console.log(`[cloud-web] DSH upstream: 127.0.0.1:${dshPort} (token ${dshToken ? 'captured' : 'missing'})`);
});
