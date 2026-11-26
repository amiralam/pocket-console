// Console platform: everything games share.
// Owns the socket, the player roster, cursor smoothing, laptop fallback input,
// audio unlock, the join panel, the main menu, the frame loop, and loading/unloading games.
// A game is public/games/<id>/game.js; see games/_template/game.js and PROTOCOL.md.
import { createAudio } from './audio.js';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);
let W = 0, H = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); resize();

const audio = createAudio();
const now = () => performance.now() / 1000;
const MENU_CONFIG = { game: null, title: 'Main menu', hint: 'Pick a game on the laptop screen.', inputs: [], buttons: [] };

// ---------------- players ----------------
// Player objects are shared across games. `p.game` is a fresh {} per game for that game's own state.
const players = new Map();
function addPlayer(id, name, color) {
  let p = players.get(id);
  if (p) { p.name = name; p.color = color; renderRoster(); return p; }
  p = { id, name, color, x: 0, y: 0, tx: 0, ty: 0, seen: now(), game: {} };
  players.set(id, p);
  toast(`${name} joined`, color);
  audio.tone(520, 0.1, 'sine', 0.2); audio.tone(780, 0.15, 'sine', 0.2, null, 0.08);
  renderRoster();
  current?.instance?.onJoin?.(p);
  return p;
}
function removePlayer(id) {
  const p = players.get(id);
  if (!p) return;
  players.delete(id);
  renderRoster();
  current?.instance?.onLeave?.(p);
}

// ---------------- network ----------------
let sock = null, replaced = false;
function connect() {
  sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=screen`);
  sock.onopen = () => sendRaw({ t: 'config', config: current ? current.config : MENU_CONFIG });
  sock.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onNet(m); };
  sock.onclose = () => {
    if (replaced) { document.body.innerHTML = '<p style="padding:40px;font-size:24px">The console is open in another tab. Close this one.</p>'; return; }
    setTimeout(connect, 1000);
  };
}
function sendRaw(m) { if (sock && sock.readyState === 1) sock.send(JSON.stringify(m)); }
function toPhone(id, msg) { if (!String(id).startsWith('local')) sendRaw({ t: 'toPhone', id, msg }); }

function onNet(m) {
  if (m.t === 'replaced') { replaced = true; return; }
  if (m.t === 'players') { m.list.forEach(p => addPlayer(p.id, p.name, p.color)); return; }
  if (m.t === 'join') { addPlayer(m.id, m.name, m.color); return; }
  if (m.t === 'leave') { removePlayer(m.id); return; }
  const p = players.get(m.id);
  if (p) input(p, m);
}

// Every input, from a phone or the laptop fallback, goes through here.
function input(p, m) {
  p.seen = now();
  if (m.t === 'aim') { p.tx = +m.x || 0; p.ty = +m.y || 0; }
  else if (m.t === 'recenter') { p.tx = p.ty = 0; }
  else if (m.t === 'swing' && Number.isFinite(m.ax) && Number.isFinite(m.ay)) {
    // Aim from just before the flick; the flick itself drags the live aim off target.
    p.x = p.tx = m.ax; p.y = p.ty = m.ay;
  }
  current?.instance?.onInput?.(p, m);
}

// ---------------- laptop fallback: mouse + keyboard act as one more player ----------------
function localPlayer() { return players.get('local') || addPlayer('local', 'Keyboard', '#c792ff'); }
const keyTilt = { x: 0, y: 0 };
cv.addEventListener('mousemove', e => { if (current) input(localPlayer(), { t: 'aim', x: (e.clientX / W) * 2 - 1, y: (e.clientY / H) * 2 - 1 }); });
cv.addEventListener('mousedown', () => { if (current) input(localPlayer(), { t: 'swing', power: 1.5 }); });
const BUTTON_KEYS = { Space: 0, KeyZ: 0, KeyX: 1, KeyC: 2 };
const ARROWS = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] };
function key(e, down) {
  if (down && e.code === 'Escape') { showMenu(); return; }
  if (down && e.code === 'KeyF') { document.documentElement.requestFullscreen?.().catch(() => {}); return; }
  if (!current) {
    if (down && /^Digit[1-9]$/.test(e.code)) { const g = gameList[+e.code.slice(5) - 1]; if (g) loadGame(g.id); }
    return;
  }
  if (e.code in BUTTON_KEYS) {
    e.preventDefault();
    if (e.repeat) return;
    const b = (current.config.buttons || [])[BUTTON_KEYS[e.code]];
    input(localPlayer(), { t: 'button', button: b ? b.id : 'a', down });
  } else if (e.code in ARROWS) {
    e.preventDefault();
    const [axis, dir] = ARROWS[e.code];
    keyTilt[axis] = down ? dir : (keyTilt[axis] === dir ? 0 : keyTilt[axis]);
    input(localPlayer(), { t: 'tilt', x: keyTilt.x, y: keyTilt.y });
  }
}
addEventListener('keydown', e => key(e, true));
addEventListener('keyup', e => key(e, false));

$('unlock').addEventListener('click', () => {
  audio.unlock();
  $('unlock').classList.add('hidden');
  document.documentElement.requestFullscreen?.().catch(() => {});
});

// ---------------- UI: toast, join panel, menu ----------------
function toast(text, color = '#fff') {
  const t = $('toast'); t.textContent = text; t.style.color = color; t.style.opacity = 1;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.opacity = 0; }, 1800);
}
function showJoin(on) { $('join').classList.toggle('hidden', !on); }
function renderRoster() {
  $('roster').innerHTML = [...players.values()].filter(p => p.id !== 'local')
    .map(p => `<span class="chip" style="border-color:${p.color};color:${p.color}">${p.name.replace(/[<&]/g, '')}</span>`).join('')
    || '<span style="color:#8b90c0">No phones connected yet. Scan the QR code to join.</span>';
}

let gameList = [];
async function refreshGames() {
  try { gameList = (await (await fetch('/api/games')).json()).filter(g => !g.id.startsWith('_')); } catch { gameList = []; }
  $('games').innerHTML = gameList.map((g, i) =>
    `<div class="card" data-id="${g.id}"><div class="k">${i + 1} · ${g.players} players</div><h2>${g.name}</h2><p>${g.description}</p></div>`).join('');
  for (const el of $('games').querySelectorAll('.card')) el.addEventListener('click', () => loadGame(el.dataset.id));
}
fetch('/api/info').then(r => r.json()).then(d => { $('url').textContent = d.phoneUrl; }).catch(() => {});

// ---------------- game lifecycle ----------------
let current = null; // { id, config, instance }
let loading = 0;

function unloadGame() {
  if (!current) return;
  try { current.instance?.destroy?.(); } catch (err) { console.error(err); }
  current = null;
  for (const p of players.values()) { p.game = {}; toPhone(p.id, { t: 'score', score: '' }); toPhone(p.id, { t: 'card' }); }
}

function showMenu() {
  unloadGame();
  if (location.hash) history.replaceState(null, '', location.pathname);
  sendRaw({ t: 'config', config: MENU_CONFIG });
  $('menu').classList.remove('hidden');
  showJoin(true);
  refreshGames(); renderRoster();
}

async function loadGame(id) {
  const token = ++loading;
  let mod;
  try { mod = await import(`/games/${encodeURIComponent(id)}/game.js`); }
  catch (err) { console.error(err); toast(`Could not load ${id}`, '#ff4d6d'); return showMenu(); }
  if (token !== loading) return;
  unloadGame();
  const def = mod.default;
  const config = { ...(def.config || {}), game: id };
  current = { id, config, instance: null };
  $('menu').classList.add('hidden');
  showJoin(false);
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  sendRaw({ t: 'config', config });
  try {
    current.instance = def.create(api);
    for (const p of players.values()) current.instance.onJoin?.(p);
  } catch (err) {
    console.error(err); toast(`${id} failed to start: ${err.message}`, '#ff4d6d'); showMenu();
  }
}

// ---------------- the API every game receives ----------------
const api = {
  ctx,
  get W() { return W; },
  get H() { return H; },
  now,
  audio,                                   // audio.tone(...), audio.noise(...)
  players,                                 // Map of id -> player; p.x/p.y is the smoothed cursor (-1..1)
  cursor(p) { return { x: W / 2 + p.x * W * 0.5, y: H / 2 + p.y * H * 0.5 }; },
  toPhone,                                 // raw message to one phone
  feedback(id, text, tone = 'good') { toPhone(id, { t: 'feedback', text, tone }); }, // tone: good | bad | info
  score(id, score) { toPhone(id, { t: 'score', score }); },
  card(id, c) { toPhone(id, { t: 'card', ...(c || {}) }); }, // private, persistent text on one phone: {title, text, sub}; null clears
  setConfig(patch) {                       // change the controller layout mid-game
    if (!current) return;
    current.config = { ...current.config, ...patch, game: current.id };
    sendRaw({ t: 'config', config: current.config });
  },
  showJoin,                                // show/hide the QR join panel
  toast,
  exit: showMenu,
  drawCursor(p, label = p.name) {
    const c = api.cursor(p), t = now();
    const stale = !String(p.id).startsWith('local') && t - p.seen > 3;
    ctx.save();
    ctx.globalAlpha = stale ? 0.35 : 1;
    ctx.shadowColor = p.color; ctx.shadowBlur = 18;
    ctx.strokeStyle = p.color; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(c.x, c.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + t; ctx.beginPath(); ctx.moveTo(c.x + Math.cos(a) * 28, c.y + Math.sin(a) * 28); ctx.lineTo(c.x + Math.cos(a) * 36, c.y + Math.sin(a) * 36); ctx.stroke(); }
    ctx.fillStyle = p.color; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(label, c.x, c.y + 40);
    ctx.restore();
  },
};

// ---------------- frame loop ----------------
let last = now();
function frame() {
  if (replaced) return;
  const t = now(), dt = Math.min(0.05, t - last); last = t;
  const k = 1 - Math.exp(-dt * 18);
  for (const p of players.values()) { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }
  if (current?.instance) {
    try { current.instance.update?.(dt, t); current.instance.draw?.(ctx, t); }
    catch (err) { console.error(err); toast(`${current.id} crashed: ${err.message}`, '#ff4d6d'); showMenu(); }
  } else {
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.8);
    g.addColorStop(0, '#1c1f5c'); g.addColorStop(1, '#05061a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  requestAnimationFrame(frame);
}

window.__console = { get game() { return current?.id ?? null; }, get instance() { return current?.instance ?? null; }, players, load: loadGame, menu: showMenu };

connect();
await refreshGames();
const start = location.hash.slice(1);
if (start && gameList.some(g => g.id === start)) loadGame(start); else showMenu();
requestAnimationFrame(frame);
