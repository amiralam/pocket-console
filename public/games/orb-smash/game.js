// Orb Smash: point with the phone, flick to smash orbs flying toward you.
// Inputs used: pointer (aim), swing.

const ROUND_SECONDS = 60;
// Orbs fly from a vanishing point toward the player. z = 1 far away, z = 0 at the strike plane.
const HIT_MIN = -0.07, HIT_MAX = 0.22, PERFECT_MIN = 0, PERFECT_MAX = 0.11;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default {
  config: {
    title: 'Orb Smash',
    hint: 'Hold like a TV remote, screen up. Point to aim, flick your wrist to swing.',
    inputs: ['pointer', 'swing'],
    buttons: [],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    const W = () => api.W, H = () => api.H;

    // Sound: a street-band soundtrack and recorded effects. Each effect falls back to the synth
    // until its file has loaded, so the game is never silent.
    api.music('sound/music.mp3');
    const snd = Object.fromEntries(['hit', 'perfect', 'gold', 'bomb', 'whiff', 'end'].map(n => [n, api.sound(`sound/${n}.mp3`)]));
    const count = api.sound('/console/sound/count.mp3'), go = api.sound('/console/sound/go.mp3');
    const panAt = x => ((x / W()) * 2 - 1) * 0.5; // a little stereo: hits sound from where they happen
    const sfx = {
      hit(combo, perfect, x) {
        // the crack climbs about a third over a long combo, with a touch of variety so repeats don't drone
        const rate = Math.pow(2, Math.min(combo, 12) / 36) * (0.97 + Math.random() * 0.06);
        if ((perfect ? snd.perfect : snd.hit).play({ vol: perfect ? 0.85 : 0.75, rate, pan: panAt(x) })) return;
        const f = 330 * Math.pow(2, Math.min(combo, 14) / 12);
        audio.tone(f, 0.25, 'triangle', 0.35); audio.tone(f * 1.5, 0.18, 'sine', 0.15, null, 0.04);
        if (perfect) audio.tone(f * 2, 0.3, 'sine', 0.12, null, 0.08);
        audio.noise(0.06, 0.4, 'highpass', 2500);
      },
      gold(x) { snd.gold.play({ vol: 0.8, pan: panAt(x) }) || [0, 4, 7, 12].forEach((s, i) => audio.tone(660 * Math.pow(2, s / 12), 0.2, 'square', 0.08, null, i * 0.05)); },
      bomb(x) { snd.bomb.play({ vol: 0.95, pan: panAt(x) }) || (audio.noise(0.6, 0.9, 'lowpass', 900, 60), audio.tone(90, 0.5, 'sawtooth', 0.25, 40)); },
      whiff() { snd.whiff.play({ vol: 0.4, rate: 0.9 + Math.random() * 0.2 }) || audio.noise(0.18, 0.18, 'bandpass', 2400, 500); },
      beep(hi) { (hi ? go : count).play({ vol: hi ? 0.55 : 0.8 }) || audio.tone(hi ? 880 : 520, hi ? 0.4 : 0.15, 'square', 0.12); },
      end() { snd.end.play({ vol: 0.9 }) || [0, 4, 7, 12, 16].forEach((s, i) => audio.tone(392 * Math.pow(2, s / 12), 0.35, 'triangle', 0.18, null, i * 0.11)); },
    };

    // per-player game state lives in p.game (reset by the platform for each game)
    const stats = p => {
      if (!p.game.init) Object.assign(p.game, { init: true, score: 0, combo: 0, bestCombo: 0, hits: 0, swingT: -9, swingPower: 1 });
      return p.game;
    };

    const orbs = [], particles = [], texts = [];
    let shake = 0;
    let state = 'lobby', stateT = api.now(), spawnT = 0, lastCount = -1;
    api.showJoin(true);

    const vp = () => ({ x: W() / 2, y: H() * 0.42 });
    const crowd = () => 1 + Math.max(0, api.players.size - 4) * 0.12; // 1 up to 4 players, 1.6 at 9

    // ---------- art ----------
    // Every image has a code-drawn fallback, so a missing file never breaks the game.
    const art = { bg: api.image('bg.webp'), orb: api.image('orb.webp'), gold: api.image('gold.webp'), bomb: api.image('bomb.webp'), spark: api.image('/console/sparkle.webp') };
    const BG_VP = { fx: 0.5, fy: 0.49 };   // where the street's vanishing point sits in bg.webp
    // Where each ball's round body sits in its sprite, as fractions of the sprite width. The gold ball has
    // sparkle marks around it and the bomb a fuse on top, so their bodies are off-center and smaller than the sprite.
    const BODY = { orb: { cx: 0.498, cy: 0.5, r: 0.4865 }, gold: { cx: 0.482, cy: 0.532, r: 0.457 }, bomb: { cx: 0.4854, cy: 0.6221, r: 0.374 } };
    const FUSE = { x: 0.745, y: 0.075 };   // the lit tip of the bomb's fuse
    // Paints for the plain balls. They mean nothing, so they stay clear of the player colors' hues.
    // (no rose or teal: rose is seat 5, and teal sat too close to the seat colors.)
    const PAINTS = ['#e9876b', '#c7b28a', '#9b6a8f', '#7fb2d0', '#b9a7d6', '#9d92c9', '#8cc7a8'];
    const paintOf = o => PAINTS[Math.floor((o.hue - 170) / 120 * PAINTS.length) % PAINTS.length] || PAINTS[0];
    // The ball sprite: the plain ball takes its paint (multiplied into the light gouache, so its ink lines stay), made once per paint.
    function ballSprite(kind, paint) {
      if (kind !== 'orb') return ui.ready(art[kind]) ? art[kind] : null;
      return ui.tint(art.orb, paint, 'multiply');
    }
    const flashes = [];
    const R0 = () => Math.min(W(), H()) * 0.085;
    function project(o) {
      const v = vp();
      const persp = 1 / (1 + Math.max(o.z, -0.5) * 6);
      const tx = W() / 2 + o.x * W() * 0.5, ty = H() / 2 + o.y * H() * 0.5;
      return { x: v.x + (tx - v.x) * persp, y: v.y + (ty - v.y) * persp, r: R0() * persp };
    }

    function setState(s) { state = s; stateT = api.now(); api.showJoin(s === 'lobby'); }
    function startCountdown() {
      if (state === 'countdown' || state === 'play') return;
      for (const p of api.players.values()) { Object.assign(stats(p), { score: 0, combo: 0, bestCombo: 0, hits: 0 }); api.score(p.id, 0); }
      orbs.length = 0; lastCount = -1;
      setState('countdown');
    }

    function spawnOrb(practice = false) {
      const elapsed = state === 'play' ? api.now() - stateT : 0;
      let type = 'orb';
      const r = Math.random();
      if (!practice && r < 0.1) type = 'gold';
      else if (!practice && r < 0.24 && elapsed > 6) type = 'bomb';
      const speedBase = practice ? 0.32 : 0.42 + (elapsed / ROUND_SECONDS) * 0.4;
      orbs.push({
        x: rand(-0.75, 0.75), y: rand(-0.6, 0.6), z: 1.05,
        speed: speedBase * (type === 'gold' ? 1.35 : 1) * rand(0.9, 1.1),
        type, hue: rand(170, 290), spin: rand(0, 6), dead: false, hit: null,
      });
    }
    function burst(x, y, color, n, speed) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * speed;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), t: 0, color, size: rand(2.5, 7.5) });
      }
    }
    function floatText(x, y, text, color, size = 34) { texts.push({ x, y, text, color, size, t: 0, life: 1.1 }); }

    function swing(p, power = 1) {
      const s = stats(p), t = api.now();
      if (t - s.swingT < 0.25) return;
      s.swingT = t; s.swingPower = power;
      if (state === 'results') { if (t - stateT > 2.5) startCountdown(); return; }

      const c = api.cursor(p);
      const scoring = state === 'play';
      let hitAny = false;
      for (const o of orbs) {
        if (o.dead || o.hit || o.z > HIT_MAX || o.z < HIT_MIN) continue;
        const pr = project(o);
        if (Math.hypot(pr.x - c.x, pr.y - c.y) > pr.r * 1.35 + 18) continue;
        hitAny = true;
        const perfect = o.z >= PERFECT_MIN && o.z <= PERFECT_MAX;
        o.hit = { vx: (pr.x - c.x) * 0.02 + rand(-0.4, 0.4), vy: -0.5 - power * 0.3 };
        if (o.type === 'bomb') {
          const pts = -250;
          if (scoring) s.score = Math.max(0, s.score + pts);
          s.combo = 0; shake = 22; sfx.bomb(pr.x);
          burst(pr.x, pr.y, COLORS.ink, 50, 900); burst(pr.x, pr.y, COLORS.warn, 36, 650); burst(pr.x, pr.y, COLORS.paper, 20, 500);
          floatText(pr.x, pr.y - pr.r, scoring ? `${pts}` : 'BOOM', COLORS.warn, 46);
          api.feedback(p.id, scoring ? `${pts}` : 'BOOM', 'bad'); api.score(p.id, s.score);
          continue;
        }
        s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo); s.hits++;
        const base = o.type === 'gold' ? 300 : 100;
        const pts = Math.round(base * (perfect ? 2 : 1) * (1 + Math.min(s.combo - 1, 10) * 0.1) * (power > 2 ? 1.2 : 1));
        if (scoring) s.score += pts;
        shake = Math.max(shake, perfect ? 9 : 5);
        o.type === 'gold' ? sfx.gold(pr.x) : sfx.hit(s.combo, perfect, pr.x);
        flashes.push({ x: pr.x, y: pr.y, size: pr.r * (perfect ? 4.4 : 3.2), rot: rand(-0.5, 0.5), t: 0, life: perfect ? 0.42 : 0.3 });
        burst(pr.x, pr.y, p.color, perfect ? 45 : 28, perfect ? 800 : 550);
        burst(pr.x, pr.y, o.type === 'gold' ? COLORS.gold : paintOf(o), 16, 420);
        floatText(pr.x, pr.y - pr.r - 10, perfect ? 'PERFECT' : 'GOOD', perfect ? api.accent : COLORS.ink, perfect ? 42 : 30);
        if (scoring) floatText(pr.x, pr.y + pr.r + 30, `+${pts}`, ui.deep(p.color), 30);
        api.feedback(p.id, scoring ? `+${pts}` : (perfect ? 'PERFECT' : 'GOOD'), 'good'); api.score(p.id, s.score);
      }
      if (!hitAny) {
        if (s.combo > 2) floatText(c.x, c.y - 50, 'combo lost', COLORS.dim, 22);
        s.combo = 0; sfx.whiff();
        api.feedback(p.id, 'miss', 'info');
        if (state === 'lobby') startCountdown(); // swing at empty space starts the round
      }
    }

    // ---------- drawing ----------
    // Floating words and points: serif, with a paper outline so they read on the painted street.
    function txt(s, x, y, size, color) { ui.text(s, x, y, 'title', { size, color, weight: 800, shadow: true }); }
    function drawBackground(t) {
      const w = W(), h = H(), v = vp();
      // the art is anchored on the vanishing point, so balls come out of the end of the street on any screen shape
      // zoomed a little so the crop has room to slide and land the street's end on the vanishing point (cover alone can't move a 16:9 image on a 16:9 screen)
      if (ui.cover(art.bg, -50, -50, w + 100, h + 100, { ...BG_VP, tx: v.x, ty: v.y, zoom: 1.15 })) {
        ctx.fillStyle = 'rgba(239,230,211,0.12)'; ctx.fillRect(-50, -50, w + 100, h + 100); // a thin paper wash sets the street back a step
        return;
      }
      // fallback: a pencil perspective sketch on paper, its cross lines scrolling toward the player
      ui.paper(-50, -50, w + 100, h + 100);
      ctx.strokeStyle = 'rgba(42,36,32,0.16)'; ctx.lineWidth = 1.2;
      for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(v.x, v.y + 40); ctx.lineTo(w / 2 + i * w * 0.18, h); ctx.stroke(); }
      const scroll = (t * (state === 'play' ? 0.9 : 0.35)) % 1;
      for (let i = 0; i < 12; i++) {
        const persp = 1 / (1 + (1 - (i + scroll) / 12) * 6);
        const y = v.y + 40 + (h - v.y - 40) * persp;
        ctx.globalAlpha = persp; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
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
      // approach ring: shows where and when the ball arrives. Ink over a paper underline, so it reads on light and dark paint.
      if (!o.hit && o.z < 0.6 && o.z > HIT_MIN) {
        const target = project({ x: o.x, y: o.y, z: 0 });
        const inZone = o.z <= HIT_MAX, rr = target.r * (1 + Math.max(0, o.z) * 1.6);
        ctx.save();
        ctx.setLineDash(o.type === 'bomb' ? [8, 7] : []);
        ctx.beginPath(); ctx.arc(target.x, target.y, rr, 0, Math.PI * 2);
        ctx.lineWidth = (inZone ? 3.5 : 2) + 3; ctx.strokeStyle = `rgba(247,241,227,${inZone ? 0.7 : 0.35})`; ctx.stroke();
        ctx.lineWidth = inZone ? 3.5 : 2;
        ctx.strokeStyle = o.type === 'bomb' ? COLORS.warn : inZone ? COLORS.ink : 'rgba(42,36,32,0.45)'; ctx.stroke();
        ctx.restore();
      }
      const kind = o.type === 'bomb' ? 'bomb' : o.type === 'gold' ? 'gold' : 'orb', paint = paintOf(o);
      const spr = ballSprite(kind, paint), b = BODY[kind];
      // a hit ball tumbles away; a bomb rocks on its fuse; the others fly straight so their light stays top-left
      const rot = o.hit ? o.spin : kind === 'bomb' && !ui.reducedMotion ? Math.sin(o.spin * 2.2) * 0.22 : 0;
      if (spr) {
        // the body (not the whole sprite) lands on pr.r, so the hit window reads true
        const size = pr.r / b.r;
        ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(rot);
        ui.sprite(spr, (0.5 - b.cx) * size, (0.5 - b.cy) * size, size);
        if (kind === 'bomb' && !o.hit) {
          const flick = 0.75 + 0.35 * Math.abs(Math.sin(api.now() * 23 + o.spin)); // the fuse fizzes
          ui.sprite(art.spark, (FUSE.x - b.cx) * size, (FUSE.y - b.cy) * size, pr.r * 0.95 * flick, { rot: api.now() * 6 });
        }
        ctx.restore(); ctx.globalAlpha = 1;
        return;
      }
      // fallback: flat gouache balls with an ink outline
      ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(rot);
      const lw = Math.max(1.5, pr.r * 0.07);
      ctx.lineWidth = lw; ctx.strokeStyle = COLORS.ink; ctx.lineCap = 'round';
      if (kind === 'bomb') {
        ctx.beginPath(); ctx.moveTo(pr.r * 0.3, -pr.r * 0.85); ctx.quadraticCurveTo(pr.r * 0.6, -pr.r * 1.35, pr.r * 0.95, -pr.r * 1.25); ctx.stroke();
        ctx.fillStyle = COLORS.warn; ctx.beginPath(); ctx.arc(pr.r * 0.95, -pr.r * 1.25, pr.r * (0.16 + 0.06 * Math.sin(api.now() * 23)), 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = kind === 'bomb' ? '#3a3330' : kind === 'gold' ? COLORS.gold : paint;
      ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,250,240,0.55)'; ctx.beginPath(); ctx.ellipse(-pr.r * 0.38, -pr.r * 0.42, pr.r * 0.22, pr.r * 0.12, -0.7, 0, Math.PI * 2); ctx.fill();
      if (kind === 'gold') {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? pr.r * 0.24 : pr.r * 0.56; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        ctx.closePath(); ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.lineWidth = lw * 0.7; ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    function drawSwing(p, t) {
      const s = stats(p), sw = t - s.swingT;
      if (sw >= 0.22) return;
      const c = api.cursor(p), k = sw / 0.22, R = 70 + 20 * s.swingPower;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(c.x, c.y, R, -Math.PI * 0.9 + k * 1.6, -Math.PI * 0.1 + k * 1.6);
      ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 10 * (1 - k) + 4; ctx.stroke();
      ctx.strokeStyle = p.color; ctx.lineWidth = 10 * (1 - k); ctx.stroke();
      ctx.globalAlpha = (1 - k) * 0.25; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(c.x, c.y, R * k, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // Bottom strip of players. Drawn under the orbs: a bottom-row orb reaches past the screen edge, so no band is orb-free.
    function drawStrip() {
      if (state === 'results' || !api.players.size) return;
      ui.playerStrip(api.players.values(), { score: p => stats(p).score });
    }
    function drawHUD(t) {
      const w = W(), h = H(), el = t - stateT, list = [...api.players.values()];
      if (state === 'lobby') {
        // Title in the top band and status near the bottom: practice orbs arrive between 0.2H and 0.8H.
        const s = ui.safe, g = ui.gutter;
        // a compact paper banner, so the title reads on the painted street
        const tag = 'Point your phone at the screen and flick to smash. Leave the bombs alone.';
        const tSize = ui.type('display') * 0.85, bSize = ui.type('body'), pad = g * 0.5;
        const bw = Math.min(s.w - g * 2, Math.max(ui.measure('Orb Smash', 'display', { size: tSize }), ui.measure(tag, 'body')) + pad * 2.4);
        const bh = tSize + bSize * 1.5 + pad * 2, by = g * 0.6;
        ui.panel(s.cx - bw / 2, by, bw, bh, { r: 18 * Math.max(0.6, ui.u) });
        ui.text('Orb Smash', s.cx, by + pad + tSize * 0.52, 'display', { size: tSize, color: api.accent });
        ui.text(tag, s.cx, by + pad + tSize + bSize * 0.7, 'body', { color: COLORS.dim, maxW: bw - pad * 2 });
        const pulse = ui.reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(t * 4);
        const stripTop = h - g * 0.6 - Math.max(52, Math.min(76, h * 0.07));
        const msg = list.length ? 'Smash a practice orb, then swing at empty space to start' : 'Scan the QR code with your iPhone to join';
        const mw = ui.measure(msg, 'label') + ui.type('label') * 2, mh = ui.type('label') * 2.1, my = stripTop - mh - g * 0.5;
        ui.panel(s.cx - mw / 2, my, mw, mh, { r: mh / 2, alpha: pulse });
        ui.text(msg, s.cx, my + mh / 2, 'label', { alpha: pulse });
        ui.hints([['Click', 'Swing'], ['Space', 'Start'], ['Esc', 'Menu']], { x: s.cx, y: my - g * 0.45 - Math.max(30, Math.min(46, h * 0.045)), alpha: 0.85 });
      } else if (state === 'countdown') {
        const n = 3 - Math.floor(el), k = el % 1;
        const r = Math.max(90, Math.min(190, h * 0.16)), cx = w / 2, cy = h * 0.42;
        ctx.save();
        // a paper disc with an ink edge, like the timer, so the count reads on the street
        ctx.beginPath(); ctx.arc(cx, cy + ui.lift, r * 1.12, 0, Math.PI * 2); ctx.fillStyle = COLORS.shadow; ctx.fill();
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2); ctx.fillStyle = COLORS.paper; ctx.fill();
        ctx.lineWidth = ui.line; ctx.strokeStyle = COLORS.ink; ctx.stroke();
        ctx.lineWidth = r * 0.07; ctx.lineCap = 'round'; ctx.strokeStyle = COLORS.hair;
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2); ctx.stroke();
        if (n > 0) { ctx.strokeStyle = api.accent; ctx.beginPath(); ctx.arc(cx, cy, r * 0.92, -Math.PI / 2, -Math.PI / 2 + (1 - k) * Math.PI * 2); ctx.stroke(); }
        const pop = ui.reducedMotion ? 1 : 1.4 - 0.4 * ui.ease.back(k / 0.35);
        ctx.translate(cx, cy); ctx.scale(pop, pop);
        if (n > 0) ui.text(String(n), 0, r * 0.02, 'hero', { size: r * 0.95 });
        else ui.text('SMASH!', 0, 0, 'display', { size: r * 0.5, color: api.accent });
        ctx.restore();
      } else if (state === 'play') {
        ui.timer(ROUND_SECONDS - el, ROUND_SECONDS, { accent: api.accent, warnAt: 10 });
      } else if (state === 'results') {
        ctx.fillStyle = COLORS.scrim; ctx.fillRect(0, 0, w, h);
        ui.results(list.map(p => {
          const s = stats(p);
          return { p, score: s.score, stat: `${s.hits} ${s.hits === 1 ? 'hit' : 'hits'} · best combo ×${s.bestCombo}` };
        }), el, { title: 'Results', accent: api.accent, empty: 'No orbs smashed this round' });
        if (el > 2.5) ui.hints([['Swing', 'Play again'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 2.5) / 0.4) });
      }
    }

    return {
      // exposed for tests
      get state() { return state; },
      orbs,

      onInput(p, m) {
        if (m.t === 'swing') swing(p, Math.min(3, +m.power || 1));
        else if (m.t === 'button' && m.down && (state === 'lobby' || (state === 'results' && api.now() - stateT > 2))) startCountdown();
      },

      update(dt) {
        const t = api.now(), el = t - stateT;
        api.musicLevel(state === 'results' && el < 6 ? 0.3 : 1); // the band steps back for the fanfare
        if (state === 'lobby') {
          spawnT -= dt;
          if (spawnT <= 0 && api.players.size > 0 && orbs.length < 2) { spawnOrb(true); spawnT = 2.2; }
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
            // a bigger crowd shares the same street, so balls come a little faster past four players
            spawnT = (1.15 - prog * 0.65) / crowd();
          }
          if (el >= ROUND_SECONDS) { setState('results'); sfx.end(); }
        }
        for (const o of orbs) {
          if (o.hit) { o.z += dt * 2.2; o.x += o.hit.vx * dt; o.y += o.hit.vy * dt; o.spin += dt * 20; if (o.z > 1.4) o.dead = true; }
          else { o.z -= o.speed * dt; o.spin += dt * 2; if (o.z < -0.35) o.dead = true; }
        }
        for (let i = orbs.length - 1; i >= 0; i--) if (orbs[i].dead) orbs.splice(i, 1);
                for (const q of particles) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy = q.vy * 0.94 + 300 * dt; }
        for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t > particles[i].life) particles.splice(i, 1);
        for (const x of texts) { x.t += dt; x.y -= 40 * dt; }
        for (const f of flashes) f.t += dt;
        for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].t > flashes[i].life) flashes.splice(i, 1);
        for (let i = texts.length - 1; i >= 0; i--) if (texts[i].t > texts[i].life) texts.splice(i, 1);
        shake *= Math.pow(0.002, dt);
      },

      draw(ctx, t) {
        const sx = shake > 0.5 && !ui.reducedMotion ? rand(-shake, shake) : 0, sy = shake > 0.5 && !ui.reducedMotion ? rand(-shake, shake) : 0;
        ctx.save(); ctx.translate(sx, sy); drawBackground(t); ctx.restore();
        drawStrip();
        ctx.save(); ctx.translate(sx, sy);
        orbs.slice().sort((a, b) => b.z - a.z).forEach(drawOrb);
        for (const f of flashes) { const k = f.t / f.life; ui.sprite(art.spark, f.x, f.y, f.size * (0.5 + ui.ease.out(k) * 0.6), { alpha: 1 - k * k, rot: f.rot + k * 0.6 }); }
        for (const q of particles) { ctx.globalAlpha = 1 - q.t / q.life; ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (1 - 0.4 * q.t / q.life), 0, Math.PI * 2); ctx.fill(); } // paint drops
        ctx.globalAlpha = 1;
        for (const x of texts) { ctx.globalAlpha = 1 - x.t / x.life; txt(x.text, x.x, x.y, x.size * Math.max(0.8, ui.u) * 1.15 * (1 + Math.max(0, 0.15 - x.t)), x.color); }
        ctx.globalAlpha = 1;
        for (const p of api.players.values()) {
          drawSwing(p, t);
          const combo = stats(p).combo;
          api.drawCursor(p, p.name + (combo > 1 ? `  ×${combo}` : ''));
        }
        ctx.restore();
        drawHUD(t);
      },

      destroy() { api.showJoin(false); },
    };
  },
};
