// Orb Smash: game screen. Runs on the laptop, receives aim + swing from phones.
(() => {
  'use strict';
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  addEventListener('resize', resize); resize();

  const ROUND_SECONDS = 60;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => performance.now() / 1000;

  // ---------------- audio ----------------
  let ac = null, master = null;
  function initAudio() {
    if (ac) return;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    } catch { ac = null; }
  }
  function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, filterType, f1, f2) {
    if (!ac) return;
    const t = ac.currentTime;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(f1, t);
    if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  const sfx = {
    hit(combo, perfect) {
      const f = 330 * Math.pow(2, Math.min(combo, 14) / 12);
      tone(f, 0.25, 'triangle', 0.35); tone(f * 1.5, 0.18, 'sine', 0.15, null, 0.04);
      if (perfect) tone(f * 2, 0.3, 'sine', 0.12, null, 0.08);
      noise(0.06, 0.4, 'highpass', 2500);
    },
    gold() { [0, 4, 7, 12].forEach((s, i) => tone(660 * Math.pow(2, s / 12), 0.2, 'square', 0.08, null, i * 0.05)); },
    bomb() { noise(0.6, 0.9, 'lowpass', 900, 60); tone(90, 0.5, 'sawtooth', 0.25, 40); },
    whiff() { noise(0.18, 0.18, 'bandpass', 2400, 500); },
    beep(hi) { tone(hi ? 880 : 520, hi ? 0.4 : 0.15, 'square', 0.12); },
    join() { tone(520, 0.1, 'sine', 0.2); tone(780, 0.15, 'sine', 0.2, null, 0.08); },
    end() { [0, 4, 7, 12, 16].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.35, 'triangle', 0.18, null, i * 0.11)); },
  };

  // ---------------- network ----------------
  let sock = null, replaced = false;
  function connect() {
    sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=screen`);
    sock.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'replaced') replaced = true; else onNet(m); };
    sock.onclose = () => {
      if (replaced) { document.body.innerHTML = '<p style="padding:40px;font-size:24px">The game is open in another tab. Close this one.</p>'; return; }
      setTimeout(connect, 1000);
    };
  }
  function toPhone(id, msg) {
    if (id === 'mouse' || !sock || sock.readyState !== 1) return;
    sock.send(JSON.stringify({ t: 'toPhone', id, msg }));
  }
  fetch('/api/info').then(r => r.json()).then(d => { document.getElementById('url').textContent = d.phoneUrl; }).catch(() => {});

  // ---------------- players ----------------
  const players = new Map();
  function addPlayer(id, name, color) {
    let p = players.get(id);
    if (p) { p.name = name; p.color = color; return p; }
    p = { id, name, color, x: 0, y: 0, tx: 0, ty: 0, score: 0, combo: 0, bestCombo: 0, hits: 0, swingT: -9, centerT: -9, seen: now() };
    players.set(id, p);
    floatText(W / 2, H * 0.2, `${name} joined!`, color, 30);
    sfx.join();
    return p;
  }
  function onNet(m) {
    if (m.t === 'players') m.list.forEach(p => addPlayer(p.id, p.name, p.color));
    else if (m.t === 'join') addPlayer(m.id, m.name, m.color);
    else if (m.t === 'leave') players.delete(m.id);
    else if (m.t === 'aim') { const p = players.get(m.id); if (p) { p.tx = m.x; p.ty = m.y; p.seen = now(); } }
    else if (m.t === 'swing') { const p = players.get(m.id); if (p) swing(p, m.power, m.ax, m.ay); }
    else if (m.t === 'recenter') { const p = players.get(m.id); if (p) { p.tx = p.ty = 0; p.centerT = now(); } }
  }

  // Laptop fallback controls: mouse aims, click swings, Space starts.
  function mousePlayer() { return players.get('mouse') || addPlayer('mouse', 'Mouse', '#c792ff'); }
  cv.addEventListener('mousemove', e => { const p = mousePlayer(); p.tx = (e.clientX / W) * 2 - 1; p.ty = (e.clientY / H) * 2 - 1; p.seen = now(); });
  cv.addEventListener('mousedown', () => swing(mousePlayer(), 1.5));
  addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); if (state === 'lobby' || (state === 'results' && now() - stateT > 2)) startCountdown(); }
    if (e.code === 'KeyF') document.documentElement.requestFullscreen?.();
  });
  document.getElementById('unlock').addEventListener('click', () => {
    initAudio();
    document.getElementById('unlock').classList.add('hidden');
    document.documentElement.requestFullscreen?.().catch?.(() => {});
  });

  // ---------------- world ----------------
  // Orbs fly from a vanishing point toward the player. z = 1 far away, z = 0 at the strike plane.
  const HIT_MIN = -0.07, HIT_MAX = 0.22, PERFECT_MIN = 0, PERFECT_MAX = 0.11;
  const orbs = [], particles = [], texts = [], stars = [];
  for (let i = 0; i < 220; i++) stars.push({ a: rand(0, Math.PI * 2), d: rand(0, 1), s: rand(0.2, 1) });
  let shake = 0;

  const vp = () => ({ x: W / 2, y: H * 0.42 });
  const R0 = () => Math.min(W, H) * 0.085;
  function project(o) {
    const v = vp();
    const persp = 1 / (1 + Math.max(o.z, -0.5) * 6);
    const tx = W / 2 + o.x * W * 0.5, ty = H / 2 + o.y * H * 0.5;
    return { x: v.x + (tx - v.x) * persp, y: v.y + (ty - v.y) * persp, r: R0() * persp, persp };
  }
  function cursorPos(p) { return { x: W / 2 + p.x * W * 0.5, y: H / 2 + p.y * H * 0.5 }; }

  function spawnOrb(opts = {}) {
    const elapsed = state === 'play' ? now() - stateT : 0;
    let type = 'orb';
    const r = Math.random();
    if (opts.practice) type = 'orb';
    else if (r < 0.1) type = 'gold';
    else if (r < 0.24 && elapsed > 6) type = 'bomb';
    const speedBase = opts.practice ? 0.32 : 0.42 + (elapsed / ROUND_SECONDS) * 0.4;
    orbs.push({
      x: rand(-0.75, 0.75), y: rand(-0.6, 0.6), z: 1.05,
      speed: speedBase * (type === 'gold' ? 1.35 : 1) * rand(0.9, 1.1),
      type, hue: rand(170, 290), spin: rand(0, 6), dead: false, hit: null,
    });
  }

  function burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * speed;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), t: 0, color, size: rand(2, 6) });
    }
  }
  function floatText(x, y, text, color, size = 34) { texts.push({ x, y, text, color, size, t: 0, life: 1.1 }); }

  // ---------------- swing ----------------
  // ax/ay: where the phone was pointing just before the flick (the flick itself drags the aim).
  function swing(p, power = 1, ax, ay) {
    const t = now();
    if (t - p.swingT < 0.25) return;
    p.swingT = t; p.swingPower = power;
    if (Number.isFinite(ax) && Number.isFinite(ay)) { p.x = p.tx = ax; p.y = p.ty = ay; }
    if (state === 'results' && t - stateT > 2.5) { startCountdown(); return; }

    const c = cursorPos(p);
    const scoring = state === 'play';
    let hitAny = false;
    for (const o of orbs) {
      if (o.dead || o.hit || o.z > HIT_MAX || o.z < HIT_MIN) continue;
      const pr = project(o);
      if (Math.hypot(pr.x - c.x, pr.y - c.y) > pr.r * 1.35 + 18) continue;
      hitAny = true;
      const perfect = o.z >= PERFECT_MIN && o.z <= PERFECT_MAX;
      o.hit = { by: p, t, vx: (pr.x - c.x) * 0.02 + rand(-0.4, 0.4), vy: -0.5 - power * 0.3 };
      if (o.type === 'bomb') {
        const pts = -250;
        if (scoring) p.score = Math.max(0, p.score + pts);
        p.combo = 0; shake = 22; sfx.bomb();
        burst(pr.x, pr.y, '#ff4d6d', 60, 900); burst(pr.x, pr.y, '#ffb347', 40, 600);
        floatText(pr.x, pr.y - pr.r, scoring ? `${pts}` : 'BOOM', '#ff4d6d', 46);
        toPhone(p.id, { t: 'hit', points: scoring ? pts : 0, score: p.score });
        continue;
      }
      p.combo++; p.bestCombo = Math.max(p.bestCombo, p.combo); p.hits++;
      const base = o.type === 'gold' ? 300 : 100;
      const pts = Math.round(base * (perfect ? 2 : 1) * (1 + Math.min(p.combo - 1, 10) * 0.1) * (power > 2 ? 1.2 : 1));
      if (scoring) p.score += pts;
      shake = Math.max(shake, perfect ? 9 : 5);
      o.type === 'gold' ? sfx.gold() : sfx.hit(p.combo, perfect);
      burst(pr.x, pr.y, p.color, perfect ? 45 : 28, perfect ? 800 : 550);
      burst(pr.x, pr.y, o.type === 'gold' ? '#ffd23f' : '#ffffff', 14, 400);
      floatText(pr.x, pr.y - pr.r - 10, perfect ? 'PERFECT' : 'GOOD', perfect ? '#ffd23f' : '#ffffff', perfect ? 40 : 30);
      if (scoring) floatText(pr.x, pr.y + pr.r + 30, `+${pts}`, p.color, 30);
      toPhone(p.id, { t: 'hit', points: scoring ? pts : 0, score: p.score });
    }
    if (!hitAny) {
      if (p.combo > 2) floatText(c.x, c.y - 50, 'combo lost', '#8b90c0', 22);
      p.combo = 0; sfx.whiff();
      toPhone(p.id, { t: 'miss' });
      if (state === 'lobby') startCountdown(); // swing at empty space starts the round
    }
  }

  // ---------------- state machine ----------------
  let state = 'lobby', stateT = now(), spawnT = 0;
  function setState(s) { state = s; stateT = now(); document.getElementById('lobby').classList.toggle('hidden', s !== 'lobby'); }
  let lastCount = -1;
  function startCountdown() {
    if (state === 'countdown' || state === 'play') return;
    for (const p of players.values()) { p.score = 0; p.combo = 0; p.bestCombo = 0; p.hits = 0; toPhone(p.id, { t: 'score', score: 0 }); }
    orbs.length = 0; lastCount = -1;
    setState('countdown');
  }

  function update(dt) {
    const t = now(), el = t - stateT;
    // smooth cursors
    const k = 1 - Math.exp(-dt * 18);
    for (const p of players.values()) { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }

    if (state === 'lobby') {
      spawnT -= dt;
      if (spawnT <= 0 && players.size > 0 && orbs.length < 2) { spawnOrb({ practice: true }); spawnT = 2.2; }
    } else if (state === 'countdown') {
      const n = 3 - Math.floor(el);
      if (n !== lastCount) { lastCount = n; sfx.beep(n <= 0); }
      if (el >= 3.6) { setState('play'); spawnT = 0.3; }
    } else if (state === 'play') {
      const prog = el / ROUND_SECONDS;
      spawnT -= dt;
      if (spawnT <= 0) {
        spawnOrb();
        if (Math.random() < 0.15 + prog * 0.35) spawnOrb();
        spawnT = 1.15 - prog * 0.65;
      }
      if (el >= ROUND_SECONDS) { setState('results'); sfx.end(); }
    }

    for (const o of orbs) {
      if (o.hit) {
        o.z += dt * 2.2; o.x += o.hit.vx * dt; o.y += o.hit.vy * dt; o.spin += dt * 20;
        if (o.z > 1.4) o.dead = true;
      } else {
        o.z -= o.speed * dt; o.spin += dt * 2;
        if (o.z < -0.35) o.dead = true;
      }
    }
    for (let i = orbs.length - 1; i >= 0; i--) if (orbs[i].dead) orbs.splice(i, 1);
    for (const s of stars) { s.d += dt * (0.05 + s.d * 0.6) * (state === 'play' ? 1.6 : 0.6); if (s.d > 1.2) { s.d = 0.02; s.a = rand(0, Math.PI * 2); } }
    for (const q of particles) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy = q.vy * 0.94 + 300 * dt; }
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t > particles[i].life) particles.splice(i, 1);
    for (const x of texts) { x.t += dt; x.y -= 40 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].t > texts[i].life) texts.splice(i, 1);
    shake *= Math.pow(0.002, dt);
  }

  // ---------------- drawing ----------------
  function drawBackground(t) {
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.8);
    g.addColorStop(0, '#1c1f5c'); g.addColorStop(0.5, '#0d1036'); g.addColorStop(1, '#05061a');
    ctx.fillStyle = g; ctx.fillRect(-50, -50, W + 100, H + 100);
    const v = vp(), maxD = Math.hypot(W, H) * 0.6;
    for (const s of stars) {
      const d = s.d * s.d * maxD, x = v.x + Math.cos(s.a) * d, y = v.y + Math.sin(s.a) * d;
      ctx.globalAlpha = clamp(s.d * 1.5, 0, 1) * s.s;
      ctx.fillStyle = '#cfd4ff';
      const sz = 0.5 + s.d * 2.5 * s.s; ctx.fillRect(x, y, sz, sz);
    }
    ctx.globalAlpha = 1;
    // perspective floor grid
    ctx.strokeStyle = 'rgba(120,110,255,0.18)'; ctx.lineWidth = 1;
    const floorY = H;
    for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(v.x, v.y + 40); ctx.lineTo(W / 2 + i * W * 0.18, floorY); ctx.stroke(); }
    const scroll = (t * (state === 'play' ? 0.9 : 0.35)) % 1;
    for (let i = 0; i < 12; i++) {
      const z = 1 - ((i + scroll) / 12);
      const persp = 1 / (1 + z * 6);
      const y = v.y + 40 + (floorY - v.y - 40) * persp;
      ctx.globalAlpha = persp; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawOrb(o) {
    const pr = project(o);
    if (pr.r < 0.5) return;
    let alpha = 1;
    if (!o.hit && o.z < HIT_MIN) alpha = clamp(1 - (HIT_MIN - o.z) / 0.25, 0, 1);
    if (o.hit) alpha = clamp(1.4 - o.z, 0, 1);
    if (o.z > 0.9 && !o.hit) alpha *= (1.05 - o.z) / 0.15;
    ctx.globalAlpha = clamp(alpha, 0, 1);

    // approach ring: shows where and when the orb arrives
    if (!o.hit && o.z < 0.6 && o.z > HIT_MIN) {
      const target = project({ x: o.x, y: o.y, z: 0 });
      const inZone = o.z <= HIT_MAX;
      ctx.strokeStyle = o.type === 'bomb' ? 'rgba(255,77,109,0.5)' : inZone ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = inZone ? 3 : 1.5;
      ctx.setLineDash(o.type === 'bomb' ? [6, 6] : []);
      ctx.beginPath(); ctx.arc(target.x, target.y, target.r * (1 + Math.max(0, o.z) * 1.6), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.save(); ctx.translate(pr.x, pr.y);
    if (o.type === 'bomb') {
      ctx.rotate(o.spin);
      ctx.fillStyle = '#ff4d6d';
      for (let i = 0; i < 8; i++) { ctx.rotate(Math.PI / 4); ctx.beginPath(); ctx.moveTo(-pr.r * 0.18, -pr.r * 0.8); ctx.lineTo(0, -pr.r * 1.25); ctx.lineTo(pr.r * 0.18, -pr.r * 0.8); ctx.fill(); }
      const g = ctx.createRadialGradient(-pr.r * 0.3, -pr.r * 0.3, pr.r * 0.1, 0, 0, pr.r);
      g.addColorStop(0, '#5a2030'); g.addColorStop(1, '#1a0610');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, pr.r * 0.85, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = Math.max(1, pr.r * 0.08); ctx.stroke();
      ctx.fillStyle = `rgba(255,77,109,${0.5 + 0.5 * Math.sin(now() * 12)})`;
      ctx.beginPath(); ctx.arc(0, 0, pr.r * 0.2, 0, Math.PI * 2); ctx.fill();
    } else {
      const gold = o.type === 'gold';
      const c1 = gold ? '#fff6c2' : `hsl(${o.hue},100%,85%)`, c2 = gold ? '#ffb800' : `hsl(${o.hue},90%,55%)`, c3 = gold ? '#7a4a00' : `hsl(${o.hue},80%,22%)`;
      ctx.shadowColor = c2; ctx.shadowBlur = pr.r * 0.8;
      const g = ctx.createRadialGradient(-pr.r * 0.35, -pr.r * 0.35, pr.r * 0.05, 0, 0, pr.r);
      g.addColorStop(0, c1); g.addColorStop(0.55, c2); g.addColorStop(1, c3);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.rotate(o.spin); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = Math.max(1, pr.r * 0.07);
      ctx.beginPath(); ctx.ellipse(0, 0, pr.r * 0.9, pr.r * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
      if (gold) { ctx.fillStyle = '#fff'; ctx.font = `bold ${pr.r * 0.8}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.rotate(-o.spin); ctx.fillText('★', 0, pr.r * 0.05); }
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }

  function drawCursor(p, t) {
    const c = cursorPos(p), sw = t - p.swingT;
    const stale = p.id !== 'mouse' && t - p.seen > 3;
    ctx.globalAlpha = stale ? 0.35 : 1;
    // swing slash
    if (sw < 0.22) {
      const k = sw / 0.22, R = 70 + 50 * (p.swingPower || 1) * 0.4;
      ctx.strokeStyle = p.color; ctx.lineWidth = 10 * (1 - k); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(c.x, c.y, R, -Math.PI * 0.9 + k * 1.6, -Math.PI * 0.1 + k * 1.6); ctx.stroke();
      ctx.globalAlpha = (1 - k) * 0.25; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(c.x, c.y, R * k, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = stale ? 0.35 : 1;
    }
    if (t - p.centerT < 0.5) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.x, c.y, 20 + (t - p.centerT) * 160, 0, Math.PI * 2); ctx.stroke(); }
    ctx.shadowColor = p.color; ctx.shadowBlur = 18;
    ctx.strokeStyle = p.color; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(c.x, c.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + t; ctx.beginPath(); ctx.moveTo(c.x + Math.cos(a) * 28, c.y + Math.sin(a) * 28); ctx.lineTo(c.x + Math.cos(a) * 36, c.y + Math.sin(a) * 36); ctx.stroke(); }
    ctx.fillStyle = p.color; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(p.name + (p.combo > 1 ? `  x${p.combo}` : ''), c.x, c.y + 40);
    ctx.globalAlpha = 1;
  }

  function txt(s, x, y, size, color, align = 'center', weight = 800) {
    ctx.font = `${weight} ${size}px -apple-system, system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }

  function drawHUD(t) {
    const el = t - stateT;
    const list = [...players.values()];
    // scoreboard
    list.forEach((p, i) => {
      const x = 24, y = 28 + i * 46;
      ctx.fillStyle = 'rgba(20,24,66,0.7)'; ctx.beginPath(); ctx.roundRect(x - 8, y - 18, 240, 38, 10); ctx.fill();
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x + 10, y, 8, 0, Math.PI * 2); ctx.fill();
      txt(p.name, x + 28, y, 18, '#f3f4ff', 'left', 600);
      txt(String(p.score), x + 222, y, 22, p.color, 'right', 800);
    });

    if (state === 'lobby') {
      const cx = W > 900 ? (W - 340) / 2 : W / 2;
      txt('ORB SMASH', cx, H * 0.2, Math.min(96, W * 0.08), '#ffffff', 'center', 900);
      txt('Point with your phone. Swing to smash orbs. Avoid the red spiky ones.', cx, H * 0.2 + 60, 20, '#8b90c0', 'center', 500);
      const real = list.filter(p => p.id !== 'mouse').length;
      const pulse = 0.6 + 0.4 * Math.sin(t * 4);
      if (real === 0) txt('Scan the QR code with your iPhone to join', cx, H * 0.78, 26, `rgba(255,255,255,${pulse})`);
      else txt('Hit the practice orbs. Swing at empty space to start!', cx, H * 0.78, 26, `rgba(255,255,255,${pulse})`);
      txt('Laptop only? Mouse aims, click swings, Space starts. F for fullscreen.', cx, H * 0.78 + 36, 15, '#8b90c0', 'center', 500);
    } else if (state === 'countdown') {
      const n = 3 - Math.floor(el);
      const k = el % 1;
      txt(n > 0 ? String(n) : 'SMASH!', W / 2, H * 0.42, (n > 0 ? 180 : 140) * (1 + (1 - k) * 0.3), n > 0 ? '#ffffff' : '#ffd23f', 'center', 900);
    } else if (state === 'play') {
      const left = Math.max(0, ROUND_SECONDS - el);
      txt(Math.ceil(left).toString(), W / 2, 50, 56, left < 10 ? '#ff4d6d' : '#ffffff', 'center', 900);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(W / 2 - 150, 88, 300, 6);
      ctx.fillStyle = left < 10 ? '#ff4d6d' : '#4dabff'; ctx.fillRect(W / 2 - 150, 88, 300 * (left / ROUND_SECONDS), 6);
    } else if (state === 'results') {
      ctx.fillStyle = 'rgba(5,6,26,0.75)'; ctx.fillRect(0, 0, W, H);
      txt('RESULTS', W / 2, H * 0.18, 72, '#ffffff', 'center', 900);
      const ranked = list.slice().sort((a, b) => b.score - a.score);
      ranked.forEach((p, i) => {
        const y = H * 0.32 + i * 78;
        const appear = clamp((el - 0.3 - i * 0.25) * 3, 0, 1);
        ctx.globalAlpha = appear;
        txt(i === 0 ? '👑' : `${i + 1}.`, W / 2 - 260, y, 40, '#ffd23f');
        txt(p.name, W / 2 - 210, y, 38, p.color, 'left', 800);
        txt(`${p.score}`, W / 2 + 260, y, 44, '#ffffff', 'right', 900);
        txt(`${p.hits} hits · best combo x${p.bestCombo}`, W / 2 - 210, y + 30, 15, '#8b90c0', 'left', 500);
        ctx.globalAlpha = 1;
      });
      if (!ranked.length) txt('No players', W / 2, H * 0.4, 30, '#8b90c0');
      if (el > 2.5) txt('Swing (or press Space) to play again', W / 2, H * 0.88, 24, `rgba(255,255,255,${0.6 + 0.4 * Math.sin(t * 4)})`);
    }
  }

  let last = now();
  function frame() {
    if (replaced) return;
    const t = now(), dt = Math.min(0.05, t - last); last = t;
    update(dt);
    ctx.save();
    if (shake > 0.5) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawBackground(t);
    orbs.slice().sort((a, b) => b.z - a.z).forEach(drawOrb);
    for (const q of particles) { ctx.globalAlpha = 1 - q.t / q.life; ctx.fillStyle = q.color; ctx.fillRect(q.x, q.y, q.size, q.size); }
    ctx.globalAlpha = 1;
    for (const x of texts) { ctx.globalAlpha = 1 - x.t / x.life; txt(x.text, x.x, x.y, x.size * (1 + Math.max(0, 0.15 - x.t)), x.color, 'center', 900); }
    ctx.globalAlpha = 1;
    for (const p of players.values()) drawCursor(p, t);
    ctx.restore();
    drawHUD(t);
    requestAnimationFrame(frame);
  }

  window.__orb = { get state() { return state; }, players, orbs }; // debug handle
  connect();
  requestAnimationFrame(frame);
})();
