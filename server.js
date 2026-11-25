// Orb Smash server.
// - http://localhost:3000        -> game screen (open on the laptop)
// - https://<LAN-IP>:8443/phone  -> controller (open on the iPhone; HTTPS is required for motion sensors)
// Both ports share one hub that relays phone input to the game screen.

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
const CERT_DIR = path.join(__dirname, 'certs');
const COLORS = ['#ff4d6d', '#4dabff', '#ffd23f', '#3ddc97'];
const MAX_PLAYERS = 4;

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
      '-subj', '/CN=orb-smash.local',
      '-addext', `subjectAltName=IP:${ip},IP:127.0.0.1,DNS:localhost`,
    ], { stdio: 'ignore' });
    fs.writeFileSync(ipPath, ip);
  }
  return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

const IP = lanIP();
const PHONE_URL = `https://${IP}:${HTTPS_PORT}/phone`;

// ---------- hub ----------
const screens = new Set();          // game screen sockets
const players = new Map();          // id -> { id, pid, name, color, ws, outbox, lastSeen, mode }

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
    if (p.pid === pid) { p.lastSeen = Date.now(); if (name) p.name = name; return p; }
  }
  if (players.size >= MAX_PLAYERS) return null;
  const used = new Set([...players.values()].map(p => p.color));
  const color = COLORS.find(c => !used.has(c)) || COLORS[0];
  const id = crypto.randomBytes(3).toString('hex');
  const p = { id, pid, name: (name || 'Player').slice(0, 12), color, ws: null, outbox: [], lastSeen: Date.now(), mode: 'ws' };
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

function handlePhoneMsg(p, m) {
  p.lastSeen = Date.now();
  switch (m.t) {
    case 'aim':
      toScreens({ t: 'aim', id: p.id, x: +m.x || 0, y: +m.y || 0 });
      break;
    case 'swing':
      toScreens({
        t: 'swing', id: p.id, power: Math.min(3, +m.power || 1),
        ...(Number.isFinite(m.ax) && Number.isFinite(m.ay) ? { ax: m.ax, ay: m.ay } : {}),
      });
      break;
    case 'recenter':
      toScreens({ t: 'recenter', id: p.id });
      break;
    case 'name':
      p.name = String(m.name || p.name).slice(0, 12);
      toScreens({ t: 'join', ...publicPlayer(p) });
      break;
  }
}

// Drop players that stopped talking (phone locked, tab closed, HTTP fallback went quiet).
setInterval(() => {
  const now = Date.now();
  for (const p of players.values()) {
    const wsAlive = p.ws && p.ws.readyState === 1;
    if (!wsAlive && now - p.lastSeen > 8000) leavePlayer(p);
  }
}, 2000);

// ---------- HTTP handling (shared by both servers) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ phoneUrl: PHONE_URL }));
  }
  if (url.pathname === '/qr.svg') {
    const svg = await QRCode.toString(PHONE_URL, { type: 'svg', margin: 1, color: { dark: '#0b0e2a', light: '#ffffff' } });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    return res.end(svg);
  }
  // HTTP fallback for phones whose secure WebSocket fails on the self-signed cert.
  if (url.pathname === '/api/input' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        const p = joinPlayer(String(data.pid || ''), data.name);
        if (!p) { res.writeHead(409); return res.end('{"error":"full"}'); }
        p.mode = 'http';
        for (const m of data.msgs || []) handlePhoneMsg(p, m);
        const out = p.outbox.splice(0);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: p.id, color: p.color, out }));
      } catch {
        res.writeHead(400); res.end('{}');
      }
    });
    return;
  }
  if (url.pathname === '/api/leave' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const { pid } = JSON.parse(body || '{}');
        for (const p of players.values()) if (p.pid === pid) leavePlayer(p);
      } catch {}
      res.writeHead(204); res.end();
    });
    return;
  }

  const routes = { '/': 'game.html', '/phone': 'phone.html' };
  const file = routes[url.pathname] || url.pathname.slice(1);
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
}

function attachWS(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('role') === 'screen') {
      // One game screen at a time: a second tab would score every swing twice.
      for (const old of screens) { send(old, { t: 'replaced' }); old.close(); }
      screens.clear();
      screens.add(ws);
      send(ws, { t: 'players', list: [...players.values()].map(publicPlayer), phoneUrl: PHONE_URL });
      ws.on('message', raw => {
        let m; try { m = JSON.parse(raw); } catch { return; }
        if (m.t === 'toPhone') toPhone(m.id, m.msg);
        else if (m.t === 'toAllPhones') for (const id of players.keys()) toPhone(id, m.msg);
      });
      ws.on('close', () => screens.delete(ws));
      return;
    }
    // phone
    const p = joinPlayer(q.get('pid') || crypto.randomUUID(), q.get('name'));
    if (!p) { send(ws, { t: 'full' }); return ws.close(); }
    p.ws = ws; p.mode = 'ws';
    send(ws, { t: 'welcome', id: p.id, color: p.color });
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
    console.log('\n  ORB SMASH is running\n');
    console.log(`  1. On this laptop open:   http://localhost:${HTTP_PORT}`);
    console.log(`  2. On your iPhone open:   ${PHONE_URL}`);
    console.log('     (or scan the QR code on the game screen; same Wi-Fi required)');
    console.log('     Safari warns about the certificate: tap "Show Details" -> "visit this website".\n');
  });
});
