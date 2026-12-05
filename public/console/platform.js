// Console platform: everything games share.
// Owns the socket, the player roster, cursor smoothing, laptop fallback input,
// audio unlock, the join panel, the main menu, the frame loop, and loading/unloading games.
// A game is public/games/<id>/game.js; see games/_template/game.js and PROTOCOL.md.
import { createAudio } from './audio.js';
import { createUI, COLORS, loadImage, avatarUrl, KEYBOARD_COLOR } from './ui.js';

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
// The console's own sounds; each falls back to the synth until its file has loaded.
const SOUND = name => `/console/sound/${name}.mp3`;
const MENU_MUSIC = SOUND('menu');
const sfx = Object.fromEntries(['tick', 'join', 'leave', 'open', 'power'].map(n => [n, audio.sound(SOUND(n))]));
const now = () => performance.now() / 1000;
const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const isLocal = id => String(id).startsWith('local');
const PREV = '◀︎', NEXT = '▶︎'; // text-style arrows; iOS would draw the bare ones as emoji
const MENU_CONFIG = {
  game: null, title: 'Main menu', hint: 'Choose a game with the arrows, then press PLAY. Or pick on the laptop.', inputs: [],
  buttons: [{ id: 'prev', label: PREV }, { id: 'play', label: 'PLAY' }, { id: 'next', label: NEXT }],
};

// The area games can draw lobby text in: the screen minus the join panel while it shows.
let joinRect = null;
function safe() {
  const right = joinRect ? Math.max(W * 0.45, joinRect.left - Math.min(64, W * 0.03) * 0.5) : W;
  return { x: 0, y: 0, w: right, h: H, cx: right / 2, cy: H / 2 };
}
const ui = createUI(ctx, { get W() { return W; }, get H() { return H; }, safe });

// ---------------- players ----------------
// Player objects are shared across games. `p.game` is a fresh {} per game for that game's own state.
const players = new Map();
function addPlayer(id, name, color) {
  let p = players.get(id);
  if (p) { p.name = name; p.color = color; renderRoster(); return p; }
  p = { id, name, color, x: 0, y: 0, tx: 0, ty: 0, seen: now(), game: {} };
  players.set(id, p);
  if (!isLocal(id)) toast(`joined`, color, name);
  sfx.join.play({ vol: 0.75 }) || (audio.tone(520, 0.1, 'sine', 0.2), audio.tone(780, 0.15, 'sine', 0.2, null, 0.08));
  renderRoster(id);
  current?.instance?.onJoin?.(p);
  return p;
}
function removePlayer(id) {
  const p = players.get(id);
  if (!p) return;
  players.delete(id);
  if (!isLocal(id)) { toast('left', p.color, p.name); sfx.leave.play({ vol: 0.5 }) || audio.tone(520, 0.12, 'sine', 0.15, 330); }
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
    if (replaced) { document.body.innerHTML = '<p style="padding:40px;font:600 24px system-ui;color:#2a2420">The console is open in another tab. Close this one.</p>'; return; }
    setTimeout(connect, 1000);
  };
}
function sendRaw(m) { if (sock && sock.readyState === 1) sock.send(JSON.stringify(m)); }
function toPhone(id, msg) { if (!isLocal(id)) sendRaw({ t: 'toPhone', id, msg }); }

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
  if (!current) { menuInput(p, m); return; }
  current.instance?.onInput?.(p, m);
}

// Phones drive the menu from the couch: ◀ / PLAY / ▶.
function menuInput(p, m) {
  if (m.t !== 'button' || !m.down || $('menu').classList.contains('hidden')) return;
  if (now() - menuAt < 1) return; // a late tap meant for the game that just ended must not launch another one
  if (m.button === 'prev' || m.button === 'next') {
    select(sel + (m.button === 'next' ? 1 : -1));
    if (gameList[sel]) api.feedback(p.id, gameList[sel].name, 'info');
  } else if (m.button === 'play' && gameList[sel]) loadGame(gameList[sel].id);
}

// ---------------- laptop fallback: mouse + keyboard act as one more player ----------------
function localPlayer() { return players.get('local') || addPlayer('local', 'Keyboard', KEYBOARD_COLOR); }
const keyTilt = { x: 0, y: 0 };
cv.addEventListener('mousemove', e => { if (current) input(localPlayer(), { t: 'aim', x: (e.clientX / W) * 2 - 1, y: (e.clientY / H) * 2 - 1 }); });
cv.addEventListener('mousedown', () => { if (current) input(localPlayer(), { t: 'swing', power: 1.5 }); });
const BUTTON_KEYS = { Space: 0, KeyZ: 0, KeyX: 1, KeyC: 2 };
const ARROWS = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] };
function key(e, down) {
  if (down && e.isTrusted && !$('unlock').classList.contains('hidden')) { powerOn(); return; } // any real key turns the console on, and only that
  if (down && e.code === 'Escape') { showMenu(); return; }
  if (down && e.code === 'KeyF') { document.documentElement.requestFullscreen?.().catch(() => {}); return; }
  if (down && e.code === 'KeyM' && !e.repeat) { toast(audio.toggleMusic() ? 'Music on' : 'Music off'); return; }
  if (!current) {
    if (!down) return;
    if (/^Digit[1-9]$/.test(e.code)) { const g = gameList[+e.code.slice(5) - 1]; if (g) loadGame(g.id); }
    else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') { e.preventDefault(); select(sel + 1); }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') { e.preventDefault(); select(sel - 1); }
    else if ((e.code === 'Enter' || e.code === 'Space') && gameList[sel]) { e.preventDefault(); loadGame(gameList[sel].id); }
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

function powerOn() {
  const u = $('unlock');
  if (u.classList.contains('out')) return;
  audio.unlock();
  sfx.power.play({ vol: 0.7 }) || (audio.tone(392, 0.18, 'triangle', 0.16), audio.tone(587, 0.3, 'triangle', 0.16, null, 0.1));
  u.classList.add('out');
  setTimeout(() => u.classList.add('hidden'), 450);
  document.documentElement.requestFullscreen?.().catch(() => {});
}
$('unlock').addEventListener('click', powerOn);

// ---------------- UI: toast, join panel, roster, menu ----------------
// toast(text, color) for messages; toast(text, color, name) shows "<avatar> <name> text" for a player.
function toast(text, color = COLORS.fg, name = null) {
  const t = $('toast');
  t.innerHTML = name
    ? `${avatarHTML(color, name)}<span><b>${esc(name)}</b> ${esc(text)}</span>`
    : `<span class="av" style="--pc:${esc(color)}">!</span><span>${esc(text)}</span>`;
  t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}

// The player's drawn character over their initial; the initial shows if the image is missing.
function avatarHTML(color, name, tag = 'span') {
  const url = avatarUrl(color);
  return `<${tag} class="av" style="--pc:${esc(color)}">${esc(ui.initial(name))}${url ? `<img src="${url}" alt="" onerror="this.remove()">` : ''}</${tag}>`;
}

function showJoin(on) {
  const j = $('join');
  j.classList.toggle('hidden', !on);
  j.classList.toggle('compact', !!current);
  document.body.classList.toggle('join-open', on);
  joinRect = on ? j.getBoundingClientRect() : null;
}
addEventListener('resize', () => { if (!$('join').classList.contains('hidden')) joinRect = $('join').getBoundingClientRect(); });

const SEATS = 8; // phones the server seats (MAX_PLAYERS in server.js)
function renderRoster(fresh) {
  const list = [...players.values()].filter(p => !isLocal(p.id));
  const slots = [];
  // one row of four, and a second row once the first is full, so a small group isn't faced with eight empty seats
  const shown = Math.min(SEATS, Math.max(4, Math.ceil((list.length + 1) / 4) * 4));
  for (let i = 0; i < shown; i++) {
    const p = list[i];
    slots.push(p
      ? `<div class="slot${p.id === fresh ? ' in' : ''}" style="--pc:${esc(p.color)}">${avatarHTML(p.color, p.name, 'div')}<div class="nm">${esc(p.name)}</div></div>`
      : `<div class="slot open"><div class="av">+</div><div class="nm">Open</div></div>`);
  }
  $('roster').innerHTML = slots.join('');
  $('count').textContent = list.length ? `${list.length} of ${SEATS} joined` : `Up to ${SEATS} phones`;
  if (!$('join').classList.contains('hidden')) joinRect = $('join').getBoundingClientRect();
}

let gameList = [], sel = 0;
const metaCache = new Map();
async function gameMeta(id) {
  // meta.json is a static file, so the menu reads card fields (accent, tagline, controls) that /api/games leaves out.
  if (!metaCache.has(id)) metaCache.set(id, fetch(`/games/${encodeURIComponent(id)}/meta.json`).then(r => r.json()).catch(() => ({})));
  return metaCache.get(id);
}
async function refreshGames() {
  try { gameList = (await (await fetch('/api/games')).json()).filter(g => !g.id.startsWith('_')); } catch { gameList = []; }
  await Promise.all(gameList.map(async g => Object.assign(g, await gameMeta(g.id))));
  sel = Math.min(sel, Math.max(0, gameList.length - 1));
  $('games').innerHTML = gameList.map((g, i) => `
    <div class="card" role="option" tabindex="-1" data-id="${esc(g.id)}" style="--i:${i};--accent:${esc(g.accent || COLORS.ink)}">
      <div class="art"><img class="cover" src="/games/${encodeURIComponent(g.id)}/cover.webp" alt="" onerror="this.remove()">${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}<img class="icon" src="/games/${encodeURIComponent(g.id)}/icon.svg" alt="" onerror="this.remove()"></div>
      <div class="body">
        <h2>${esc(g.name)}</h2>
        <p>${esc(g.tagline || g.description)}</p>
        <div class="meta"><span class="tag players">${esc(String(g.players).replace('-', '–'))} players</span>${g.controls?.length ? `<span class="tag">${esc(g.controls.join(' · '))}</span>` : ''}</div>
      </div>
    </div>`).join('');
  $('lastKey').textContent = Math.min(9, gameList.length) || 1;
  for (const el of $('games').querySelectorAll('.card')) {
    el.addEventListener('click', () => loadGame(el.dataset.id));
    el.addEventListener('mouseenter', () => select(gameList.findIndex(g => g.id === el.dataset.id), true));
  }
  select(sel, true);
}
function select(i, quiet = false) {
  if (!gameList.length) return;
  sel = (i + gameList.length) % gameList.length;
  $('games').querySelectorAll('.card').forEach((el, k) => { el.classList.toggle('selected', k === sel); el.setAttribute('aria-selected', k === sel); });
  document.documentElement.style.setProperty('--accent', gameList[sel].accent || COLORS.ink);
  if (!quiet) sfx.tick.play({ vol: 0.6, rate: 0.96 + Math.random() * 0.08 }) || audio.tone(660, 0.05, 'sine', 0.12);
}
fetch('/api/info').then(r => r.json()).then(d => { $('url').textContent = d.phoneUrl; }).catch(() => {});

// ---------------- game lifecycle ----------------
let current = null; // { id, config, instance, meta }
let loading = 0;
let wipe = null;    // card-to-game transition, drawn over the first frames of a game

function unloadGame() {
  if (!current) return;
  try { current.instance?.destroy?.(); } catch (err) { console.error(err); }
  current = null;
  audio.stopEffects(); audio.musicLevel(1, 0.3); // a game's sounds and music settings never leak into the menu
  for (const p of players.values()) { p.game = {}; toPhone(p.id, { t: 'score', score: '' }); toPhone(p.id, { t: 'card' }); }
}

let menuAt = -9;
function showMenu() {
  unloadGame();
  menuAt = now();
  wipe = null;
  if (location.hash) history.replaceState(null, '', location.pathname);
  sendRaw({ t: 'config', config: MENU_CONFIG });
  audio.music(MENU_MUSIC, { vol: 0.85 });
  $('menu').classList.remove('hidden');
  showJoin(true);
  refreshGames(); renderRoster();
}

async function loadGame(id) {
  const token = ++loading;
  const card = $('menu').classList.contains('hidden') ? null : $('games').querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  const from = card?.getBoundingClientRect();
  let mod, meta;
  try { [mod, meta] = await Promise.all([import(`/games/${encodeURIComponent(id)}/game.js`), gameMeta(id)]); }
  catch (err) { console.error(err); toast(`Could not load ${id}`, COLORS.warn); return showMenu(); }
  if (token !== loading) return;
  unloadGame();
  const def = mod.default;
  const config = { ...(def.config || {}), game: id };
  current = { id, config, instance: null, meta };
  $('menu').classList.add('hidden');
  showJoin(false);
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  sendRaw({ t: 'config', config });
  if (from && !ui.reducedMotion) wipe = { t0: now(), from, accent: meta.accent || COLORS.ink, name: meta.name || id };
  sfx.open.play({ vol: 0.7 }) || (audio.tone(523, 0.12, 'triangle', 0.14), audio.tone(784, 0.2, 'triangle', 0.14, null, 0.07));
  audio.music(null, { fade: 0.6 }); // the game starts its own soundtrack, or plays in silence
  try {
    current.instance = def.create(api);
    for (const p of players.values()) current.instance.onJoin?.(p);
  } catch (err) {
    console.error(err); toast(`${id} failed to start: ${err.message}`, COLORS.warn); showMenu();
  }
}

// ---------------- the API every game receives ----------------
const assetUrl = file => (file.startsWith('/') ? file : `/games/${encodeURIComponent(current?.id ?? '')}/${file}`);
const api = {
  ctx,
  get W() { return W; },
  get H() { return H; },
  now,
  audio,                                   // the synth: audio.tone(...), audio.noise(...)
  // A sound file from the game's folder ('sound/hit.mp3') or the site root ('/console/sound/go.mp3').
  // snd.play({ vol, rate, pan, delay }) returns false until it has loaded, so keep a synth fallback:
  // `snd.play() || audio.tone(...)`.
  sound(file) { return audio.sound(assetUrl(file)); },
  // The game's looping soundtrack (made to loop seamlessly; see PROTOCOL.md). music(null) stops it.
  // The platform fades it out when the game unloads.
  music(file, opts) { audio.music(file ? assetUrl(file) : null, opts); },
  musicLevel(level, secs) { audio.musicLevel(level, secs); }, // 1 = normal; e.g. 0.4 while people talk or a jingle plays
  ui,                                      // shared HUD kit: see console/ui.js
  get accent() { return current?.meta?.accent || COLORS.ink; }, // this game's accent color from meta.json
  // An image from the game's folder ('bg.webp') or the site root ('/console/sparkle.webp'). Draw it with
  // ui.cover / ui.sprite; they skip it until it has loaded, so keep a drawn fallback.
  image(file) { return loadImage(assetUrl(file)); },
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
  // The aim cursor: a ring in the player's color with an ink outline, and their name on a paper tag.
  drawCursor(p, label = p.name) {
    const c = api.cursor(p), t = now(), u = Math.max(0.8, ui.u);
    const stale = !isLocal(p.id) && t - p.seen > 3;
    ctx.save();
    ctx.globalAlpha = stale ? 0.35 : 1;
    const R = 22 * u;
    ctx.lineWidth = 9 * u; ctx.strokeStyle = COLORS.ink; ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 5 * u; ctx.strokeStyle = p.color; ctx.stroke();
    ctx.fillStyle = COLORS.ink; ctx.beginPath(); ctx.arc(c.x, c.y, 4 * u, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 3 * u; ctx.lineCap = 'round'; ctx.strokeStyle = COLORS.ink;
    const spin = ui.reducedMotion ? 0 : t;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + spin; ctx.beginPath(); ctx.moveTo(c.x + Math.cos(a) * (R + 7 * u), c.y + Math.sin(a) * (R + 7 * u)); ctx.lineTo(c.x + Math.cos(a) * (R + 15 * u), c.y + Math.sin(a) * (R + 15 * u)); ctx.stroke(); }
    // name tag: readable on any background
    const size = ui.type('caption'), padX = size * 0.6, h = size * 1.75, dot = size * 0.32;
    ui.font('caption', { tracking: 0.02 });
    const w = ctx.measureText(label).width + padX * 2 + dot * 2.6, y = c.y + R + 20 * u;
    ctx.restore();
    ctx.save(); ctx.globalAlpha = stale ? 0.35 : 1;
    ui.panel(c.x - w / 2, y, w, h, { r: h / 2, lift: 3 });
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(c.x - w / 2 + padX + dot, y + h / 2, dot, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = COLORS.ink; ctx.stroke();
    ui.text(label, c.x + dot * 1.3, y + h / 2 + 1, 'caption', { tracking: 0.02, upper: false });
    ctx.restore();
  },
};

// ---------------- frame loop ----------------
// The menu background: a sketchbook page. The brand drawing sits faintly under the cards and drifts very slowly.
const brandArt = loadImage('/console/brand.webp');
function drawMenuBackground(t) {
  ui.paper(0, 0, W, H);
  const drift = ui.reducedMotion ? 0 : t;
  ui.cover(brandArt, 0, 0, W, H, { fy: 0.62, zoom: 1.03 + 0.015 * Math.sin(drift * 0.05), alpha: 0.5 });
  ctx.fillStyle = 'rgba(239,230,211,0.35)'; ctx.fillRect(0, 0, W, H); // keeps the cards and the join card the strongest things
  // a warm edge, like the page curling away from the light
  const v = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.45, Math.max(W, H) * 0.8);
  v.addColorStop(0, 'rgba(120,90,50,0)'); v.addColorStop(1, 'rgba(120,90,50,0.16)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// Card-to-game transition: a sheet of paper grows out of the card to fill the screen, then fades to reveal the game.
function drawWipe(t) {
  if (!wipe) return;
  const el = t - wipe.t0, GROW = 0.38, FADE = 0.32;
  if (el > GROW + FADE) { wipe = null; return; }
  const k = ui.ease.out(el / GROW), f = wipe.from;
  const x = f.left * (1 - k), y = f.top * (1 - k), w = f.width + (W - f.width) * k, h = f.height + (H - f.height) * k;
  ctx.save();
  ctx.globalAlpha = el < GROW ? 1 : 1 - ui.ease.out((el - GROW) / FADE);
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 18 * (1 - k)); ctx.fillStyle = COLORS.bg; ctx.fill();
  ctx.save(); ctx.clip(); ui.grain(x, y, w, h); ctx.restore();
  ctx.lineWidth = 3 * (1 - k) + 0.01; ctx.strokeStyle = COLORS.ink; ctx.stroke();
  ui.text(wipe.name || '', x + w / 2, y + h / 2, 'display', { color: wipe.accent, alpha: Math.min(1, el / 0.2) * (1 - k * 0.2) });
  ctx.restore();
}

let last = now();
function frame() {
  if (replaced) return;
  const t = now(), dt = Math.min(0.05, t - last); last = t;
  const k = 1 - Math.exp(-dt * 18);
  for (const p of players.values()) { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }
  if (current?.instance) {
    try { current.instance.update?.(dt, t); current.instance.draw?.(ctx, t); drawWipe(t); }
    catch (err) { console.error(err); toast(`${current.id} crashed: ${err.message}`, COLORS.warn); showMenu(); }
  } else drawMenuBackground(t);
  requestAnimationFrame(frame);
}

window.__console = { audio, get game() { return current?.id ?? null; }, get instance() { return current?.instance ?? null; }, players, load: loadGame, menu: showMenu };

connect();
await refreshGames();
const start = location.hash.slice(1);
if (start && gameList.some(g => g.id === start)) loadGame(start); else showMenu();
requestAnimationFrame(frame);
