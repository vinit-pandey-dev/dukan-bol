'use strict';
// Zero-dependency HTTP server: static frontend + small JSON API. Starts with no keys, no .env.
const http = require('http');
const fs = require('fs');
const path = require('path');
const engine = require('./src/engine');
const store = require('./src/store');
const L = require('./src/lang');

const PORT = Number(process.env.PORT || 3000);
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function body(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function api(req, res, url) {
  if (url === '/api/health') return send(res, 200, { ok: true });
  if (url === '/api/config') return send(res, 200, { lang: L.code, appName: L.appName, llm: false });
  if (url === '/api/state') return send(res, 200, engine.snapshot());
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const b = await body(req);
  const sid = String(b.sessionId || 'default').slice(0, 40);
  let r;
  if (url === '/api/command') r = engine.handle(sid, b.transcript, { confidence: b.confidence, alternatives: Array.isArray(b.alternatives) ? b.alternatives.slice(0, 5).map((x) => String(x).slice(0, 300)) : null });
  else if (url === '/api/answer') r = engine.answer(sid, b.answer === 'yes' ? 'yes' : 'no');
  else if (url === '/api/choose') r = engine.choose(sid, String(b.name || ''));
  else if (url === '/api/timeout') r = engine.timeout(sid);
  else if (url === '/api/undo') r = engine.undo();
  else if (url === '/api/deliver') { engine.markDelivered(Number(b.id)); r = { status: 'answer', say: L.done }; }
  else if (url === '/api/reset') { store.reset(); r = { status: 'answer', say: L.done }; }
  else return send(res, 404, { error: 'not found' });
  return send(res, 200, { ...r, state: engine.snapshot() });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url.startsWith('/api/')) return await api(req, res, url);
    const rel = url === '/' ? '/index.html' : url;
    const file = path.normalize(path.join(PUB, rel));
    if (!file.startsWith(PUB)) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'server error' });
  }
});

if (require.main === module) {
  store.load();
  server.listen(PORT, '0.0.0.0', () => console.log(`Dukaan Bol running on http://localhost:${PORT}`));
}
module.exports = server;