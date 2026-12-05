// Console server: a generic relay between phone controllers and one game screen.
// - http://localhost:3000        -> console screen (open on the laptop)
// - https://<LAN-IP>:8443/phone  -> controller (open on the iPhone; HTTPS is required for motion sensors)
//
// The server knows nothing about any game. It owns player slots, relays messages
// both ways, and remembers the current controller config. See PROTOCOL.md.

const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const HTTP_PORT = Number(process.env.PORT || 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const PUBLIC = path.join(__dirname, 'public');
const GAMES_DIR = path.join(PUBLIC, 'games');
const CERT_DIR = path.join(__dirname, 'certs');
// Player seat colors, in order. public/console/ui.js has the same list (PLAYER_COLORS); seats 1-4 have a drawn character,
// seats 5-8 show their initial until theirs are drawn.
const COLORS = ['#d2453c', '#4e79a7', '#e0a532', '#4e9a6a', '#d46f97', '#2b8ec7', '#a0673f', '#5c5f6e'];
const MAX_PLAYERS = COLORS.length; // 8 phones; each game's meta.json says how many it plays with
const PLAYER_TIMEOUT_MS = 8000;
const MAX_MSG_BYTES = 16 * 1024;
// Control messages only the server may send to the screen; phones cannot spoof them.
const RESERVED = new Set(['players', 'join', 'leave', 'replaced']);

// ---------- network + certificate ----------
function lanIP() {
  const ifaces = os.networkInterfaces();
  const order = ['en0', 'en1', ...Object.keys(ifaces)];
  for (const name of order) {
    for (const a of ifaces[name] || []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return '127.0.0.1';
}

function ensureCert(ip) {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const keyPath = path.join(CERT_DIR, 'key.pem');
  const certPath = path.join(CERT_DIR, 'cert.pem');
  const ipPath = path.join(CERT_DIR, 'ip.txt');
  const sameIP = fs.existsSync(ipPath) && fs.readFileSync(ipPath, 'utf8').trim() === ip;
  if (!sameIP || !fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    console.log(`Generating self-signed certificate for ${ip} ...`);
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', keyPath, '-out', certPath, '-days', '365',
      '-subj', '/CN=pocket-console.local',
      '-addext', `subjectAltName=IP:${ip},IP:127.0.0.1,DNS:localhost`,
    ], { stdio: 'ignore' });
    fs.writeFileSync(ipPath, ip);
  }
  return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

const IP = lanIP();
const PHONE_URL = `https://${IP}:${HTTPS_PORT}/phone`;

// ---------- hub ----------
const screens = new Set();   // at most one game screen socket
const players = new Map();   // id -> { id, pid, name, color, ws, outbox, lastSeen, mode }
let config = { v: Date.now(), game: null, title: 'Console', hint: 'Waiting for a game...', inputs: [], buttons: [] };

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function toScreens(obj) {
  const s = JSON.stringify(obj);
  for (const ws of screens) if (ws.readyState === 1) ws.send(s);
}
function toPhone(id, obj) {
  const p = players.get(id);
  if (!p) return;
  if (p.ws && p.ws.readyState === 1) send(p.ws, obj);
  else { p.outbox.push(obj); if (p.outbox.length > 50) p.outbox.shift(); }
}
function publicPlayer(p) { return { id: p.id, name: p.name, color: p.color }; }

function joinPlayer(pid, name) {
  // Reconnect: same browser pid keeps its slot.
  for (const p of players.values()) {
    if (p.pid === pid) { p.lastSeen = Date.now(); if (name) p.name = String(name).slice(0, 12); return p; }
  }
  if (players.size >= MAX_PLAYERS) return null;
  const used = new Set([...players.values()].map(p => p.color));
  const color = COLORS.find(c => !used.has(c)) || COLORS[0];
  const id = crypto.randomBytes(3).toString('hex');
  const p = { id, pid, name: String(name || 'Player').slice(0, 12), color, ws: null, outbox: [], lastSeen: Date.now(), mode: 'ws' };
  players.set(id, p);
  toScreens({ t: 'join', ...publicPlayer(p) });
  console.log(`+ ${p.name} joined (${p.color})`);
  return p;
}

function leavePlayer(p) {
  if (!players.has(p.id)) return;
  players.delete(p.id);
  toScreens({ t: 'leave', id: p.id });
  console.log(`- ${p.name} left`);
}

// Phone -> screen. Everything is relayed with the sender's id stamped on;
// only 'name' is handled here. New input types need no server change.
function handlePhoneMsg(p, m) {
  p.lastSeen = Date.now();
  if (!m || typeof m.t !== 'string' || m.t.length > 32 || RESERVED.has(m.t)) return;
  if (m.t === 'name') {
    p.name = String(m.name || p.name).slice(0, 12);
    toScreens({ t: 'join', ...publicPlayer(p) });
    return;
  }
  toScreens({ ...m, id: p.id });
}

// Screen -> server.
function handleScreenMsg(m) {
  if (!m || typeof m.t !== 'string') return;
  if (m.t === 'config') {
    // Remembered, so phones that join or reconnect later get the current controller layout.
    config = { ...(m.config || {}), v: config.v + 1 };
    for (const p of players.values()) if (p.ws && p.ws.readyState === 1) send(p.ws, { t: 'config', config });
  } else if (m.t === 'toPhone') toPhone(m.id, m.msg);
  else if (m.t === 'toAllPhones') for (const id of players.keys()) toPhone(id, m.msg);
}

// Drop players that stopped talking (phone locked, tab closed, HTTP fallback went quiet).
setInterval(() => {
  const now = Date.now();
  for (const p of players.values()) {
    const wsAlive = p.ws && p.ws.readyState === 1;
    if (!wsAlive && now - p.lastSeen > PLAYER_TIMEOUT_MS) leavePlayer(p);
  }
}, 2000);

// ---------- games ----------
// A game is a folder in public/games/<id>/ with meta.json and game.js.
function listGames() {
  if (!fs.existsSync(GAMES_DIR)) return [];
  return fs.readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(GAMES_DIR, d.name, 'game.js')))
    .map(d => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(GAMES_DIR, d.name, 'meta.json'), 'utf8')); } catch {}
      return { id: d.name, name: meta.name || d.name, description: meta.description || '', players: meta.players || '1-8', order: meta.order ?? 99 };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// ---------- HTTP handling (shared by both servers) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

function readBody(req, cb) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
  req.on('end', () => cb(body));
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/api/info') return json(res, 200, { phoneUrl: PHONE_URL });
  if (url.pathname === '/api/games') return json(res, 200, listGames());
  if (url.pathname === '/qr.svg') {
    const svg = await QRCode.toString(PHONE_URL, { type: 'svg', margin: 1, color: { dark: '#0b0e2a', light: '#ffffff' } });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    return res.end(svg);
  }
  // HTTP fallback for phones whose secure WebSocket fails on the self-signed cert.
  // The phone sends its last seen config version (cv); a newer config rides back in the reply.
  if (url.pathname === '/api/input' && req.method === 'POST') {
    return readBody(req, body => {
      try {
        const data = JSON.parse(body || '{}');
        const p = joinPlayer(String(data.pid || ''), data.name);
        if (!p) return json(res, 409, { error: 'full', max: MAX_PLAYERS });
        p.mode = 'http';
        for (const m of (data.msgs || []).slice(0, 50)) handlePhoneMsg(p, m);
        const reply = { id: p.id, color: p.color, out: p.outbox.splice(0) };
        if (data.cv !== config.v) reply.config = config;
        json(res, 200, reply);
      } catch {
        json(res, 400, {});
      }
    });
  }

  const routes = { '/': 'index.html', '/phone': 'phone.html' };
  let file;
  try { file = routes[url.pathname] || decodeURIComponent(url.pathname.slice(1)); }
  catch { res.writeHead(404); return res.end('Not found'); }
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
}

function attachWS(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG_BYTES });
  wss.on('connection', (ws, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('role') === 'screen') {
      // One game screen at a time: a second tab would handle every input twice.
      for (const old of screens) { send(old, { t: 'replaced' }); old.close(); }
      screens.clear();
      screens.add(ws);
      send(ws, { t: 'players', list: [...players.values()].map(publicPlayer), phoneUrl: PHONE_URL });
      ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch { return; } handleScreenMsg(m); });
      ws.on('close', () => screens.delete(ws));
      return;
    }
    // phone
    const p = joinPlayer(q.get('pid') || crypto.randomUUID(), q.get('name'));
    if (!p) { send(ws, { t: 'full', max: MAX_PLAYERS }); return ws.close(); }
    if (p.ws && p.ws !== ws) try { p.ws.close(); } catch {}
    p.ws = ws; p.mode = 'ws';
    send(ws, { t: 'welcome', id: p.id, color: p.color });
    send(ws, { t: 'config', config });
    for (const m of p.outbox.splice(0)) send(ws, m);
    ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch { return; } handlePhoneMsg(p, m); });
    ws.on('close', () => { if (p.ws === ws) { p.ws = null; p.lastSeen = Date.now(); } });
  });
}

const httpServer = http.createServer(handler);
const httpsServer = https.createServer(ensureCert(IP), handler);
attachWS(httpServer);
attachWS(httpsServer);

httpServer.listen(HTTP_PORT, () => {
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    console.log('\n  POCKET CONSOLE is running\n');
    console.log(`  1. On this laptop open:   http://localhost:${HTTP_PORT}`);
    console.log(`  2. On your iPhone open:   ${PHONE_URL}`);
    console.log('     (or scan the QR code on the screen; phone and laptop on the same network)');
    console.log('     Safari warns about the certificate: tap "Show Details" -> "visit this website".');
    console.log(`  Games: ${listGames().map(g => g.name).join(', ') || 'none'}\n`);
  });
});
