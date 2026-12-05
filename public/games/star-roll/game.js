// Star Roll: tilt the phone to roll your marble, tap DASH for a burst. Grab the most stars in 45 s.
// Inputs used: tilt, buttons. Built only on the platform API; no server or controller changes.

const ROUND_SECONDS = 45;
const ACCEL = 1400, FRICTION = 2.2, DASH = 900, DASH_COOLDOWN = 1.2, BALL_R = 22, STAR_R = 16;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export default {
  config: {
    title: 'Star Roll',
    hint: 'Hold the phone flat. Tilt to roll, tap DASH for a burst of speed.',
    inputs: ['tilt'],
    buttons: [{ id: 'dash', label: 'DASH' }],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    let state = 'ready', stateT = api.now();
    const stars = [], fx = [];
    api.showJoin(true);

    // Sizes grow a little on big screens so marbles stay visible from the couch.
    const S = () => clamp(ui.u * 1.25, 0.9, 1.5);
    const R = () => BALL_R * S(), SR = () => STAR_R * S();
    // The arena sits between the timer at the top and the player strip at the bottom.
    function arena() {
      const g = ui.gutter, top = g * 0.6 + clamp(api.H * 0.07, 48, 76) + g * 0.35, bottom = api.H - g * 0.6 - clamp(api.H * 0.07, 52, 76) - g * 0.35;
      return { x: g, y: top, w: api.W - g * 2, h: bottom - top };
    }

    const ball = p => {
      if (!p.game.init) Object.assign(p.game, { init: true, x: rand(0.3, 0.7) * api.W, y: rand(0.3, 0.7) * api.H, vx: 0, vy: 0, tx: 0, ty: 0, dashT: -9, score: 0, trail: [] });
      return p.game;
    };
    function spawnStar() {
      // keep stars apart so two never merge into one blob
      const a = arena(), m = 50 * S();
      let x, y;
      for (let k = 0; k < 12; k++) {
        x = rand(a.x + m, a.x + a.w - m); y = rand(a.y + m, a.y + a.h - m);
        if (stars.every(s => Math.hypot(s.x - x, s.y - y) > SR() * 6)) break;
      }
      stars.push({ x, y, t: api.now(), spin: rand(0, 6) });
    }
    function start() {
      for (const p of api.players.values()) { Object.assign(ball(p), { score: 0, vx: 0, vy: 0 }); api.score(p.id, 0); }
      stars.length = 0; for (let i = 0; i < Math.max(6, api.players.size + 2); i++) spawnStar(); // more marbles, more stars
      state = 'play'; stateT = api.now(); api.showJoin(false);
      snd.go.play({ vol: 0.55 }) || audio.tone(660, 0.2, 'square', 0.1);
    }

    // ---------- sound ----------
    // A marimba soundtrack and recorded effects, each with a synth fallback until its file loads.
    api.music('sound/music.mp3');
    const snd = { ...Object.fromEntries(['star', 'dash', 'bump', 'end'].map(n => [n, api.sound(`sound/${n}.mp3`)])), go: api.sound('/console/sound/go.mp3') };
    const panAt = x => ((x / api.W) * 2 - 1) * 0.5;
    // A marble knocking the ruler: louder the harder it hits; soft touches stay quiet.
    function bump(b, speed) {
      const t = api.now();
      if (speed < 220 || t - (b.bumpT || 0) < 0.09) return;
      b.bumpT = t;
      snd.bump.play({ vol: Math.min(0.9, speed / 900), rate: 0.92 + Math.random() * 0.16, pan: panAt(b.x) })
        || audio.noise(0.06, Math.min(0.3, speed / 2400), 'lowpass', 500);
    }

    // ---------- art ----------
    // Every image has a code-drawn fallback, so a missing file never breaks the game.
    const art = { bg: api.image('bg.webp'), star: api.image('star.webp'), marble: api.image('marble.webp'), spark: api.image('/console/sparkle.webp') };

    // ---------- drawing ----------
    function starPath(x, y, r, rot) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = rot - Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.46 : r;
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
    }
    // The desk (bg.webp) with a sheet of graph paper taped onto it: the sheet is the arena, its pencil border the wall.
    function drawArena(t) {
      const W = api.W, H = api.H, a = arena();
      if (!ui.cover(art.bg, 0, 0, W, H)) ui.paper(0, 0, W, H, { color: '#c99a62' }); // fallback: a plain wooden tone
      const r = 6 * Math.max(0.7, ui.u), lift = ui.lift * 1.6;
      ctx.save();
      ctx.fillStyle = 'rgba(42,36,32,0.28)'; ctx.beginPath(); ctx.roundRect(a.x + lift * 0.6, a.y + lift, a.w, a.h, r); ctx.fill();
      ctx.beginPath(); ctx.roundRect(a.x, a.y, a.w, a.h, r); ctx.fillStyle = COLORS.paper; ctx.fill();
      ctx.clip();
      ui.grain(a.x, a.y, a.w, a.h);
      const step = 56 * S();
      ctx.strokeStyle = 'rgba(63,127,124,0.14)'; ctx.lineWidth = 1;
      for (let x = a.x + step; x < a.x + a.w; x += step) { ctx.beginPath(); ctx.moveTo(x, a.y); ctx.lineTo(x, a.y + a.h); ctx.stroke(); }
      for (let y = a.y + step; y < a.y + a.h; y += step) { ctx.beginPath(); ctx.moveTo(a.x, y); ctx.lineTo(a.x + a.w, y); ctx.stroke(); }
      ctx.restore();
      // the wall: a pencil border drawn just inside the sheet's edge, gone over twice
      ctx.save();
      ctx.lineWidth = ui.line * 1.2; ctx.strokeStyle = COLORS.ink; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.roundRect(a.x, a.y, a.w, a.h, r); ctx.stroke();
      ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(a.x + 1.5, a.y - 1, a.w - 2, a.h + 1.5, r); ctx.stroke();
      ctx.restore();
      // tape on two corners
      const tape = (x, y, rot) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
        const tw = 120 * Math.max(0.7, ui.u), th = 34 * Math.max(0.7, ui.u);
        ctx.fillStyle = 'rgba(43,122,120,0.62)'; ctx.fillRect(-tw / 2, -th / 2, tw, th); // washi tape in the game's teal
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = -tw / 2; i < tw / 2; i += 12) ctx.fillRect(i, -th / 2, 6, th);
        ctx.restore();
      };
      tape(a.x + 30 * ui.u, a.y + 10 * ui.u, -0.7); tape(a.x + a.w - 30 * ui.u, a.y + 10 * ui.u, 0.7);
    }
    function drawStar(s, t) {
      const r = SR() * 1.35 * (1 + 0.08 * Math.sin((t - s.t) * 5)), born = ui.ease.back((t - s.t) / 0.4);
      ctx.save();
      ctx.fillStyle = 'rgba(42,36,32,0.14)'; ctx.beginPath(); ctx.ellipse(s.x + r * 0.15, s.y + r * 0.85, r * 0.8 * born, r * 0.25 * born, 0, 0, Math.PI * 2); ctx.fill();
      // a gentle wobble, not a spin, so the star's highlight stays lit from the top left
      const wob = ui.reducedMotion ? 0 : 0.18 * Math.sin((t - s.t) * 2.2 + s.spin);
      if (ui.sprite(art.star, s.x, s.y, r * 2.1 * born, { rot: wob })) {
        const tw = (t * 0.9 + s.spin) % 3; // an occasional twinkle
        if (tw < 0.5 && !ui.reducedMotion) ui.sprite(art.spark, s.x + r * 0.55, s.y - r * 0.6, r * 1.1 * Math.sin(tw / 0.5 * Math.PI), { rot: tw });
        ctx.restore(); return;
      }
      starPath(s.x, s.y, r * born, wob);
      ctx.fillStyle = COLORS.gold; ctx.fill(); ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.ink; ctx.stroke();
      ctx.restore();
    }
    function drawBall(p, t) {
      const b = ball(p), r = R(), dashing = t - b.dashT < 0.35;
      ctx.save();
      // trail: a pencil line in the player's color, heavier while dashing
      if (b.trail.length > 1) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = p.color;
        for (let i = 1; i < b.trail.length; i++) {
          const k = i / b.trail.length;
          ctx.globalAlpha = k * (dashing ? 0.7 : 0.4); ctx.lineWidth = r * (dashing ? 0.7 : 0.32) * k + 1;
          ctx.beginPath(); ctx.moveTo(b.trail[i - 1].x, b.trail[i - 1].y); ctx.lineTo(b.trail[i].x, b.trail[i].y); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      // contact shadow
      ctx.fillStyle = 'rgba(42,36,32,0.22)'; ctx.beginPath(); ctx.ellipse(b.x + r * 0.25, b.y + r * 0.8, r * 0.9, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      // marble: the drawn glass marble in this player's color, or a flat disc until it loads
      const glass = ui.tint(art.marble, p.color);
      if (glass) ui.sprite(glass, b.x, b.y, r * 2.04);
      else {
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = COLORS.ink; ctx.stroke();
        ctx.fillStyle = 'rgba(255,250,240,0.6)'; ctx.beginPath(); ctx.ellipse(b.x - r * 0.35, b.y - r * 0.4, r * 0.22, r * 0.13, -0.7, 0, Math.PI * 2); ctx.fill();
      }
      if (dashing) { ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 3; ctx.globalAlpha = 1 - (t - b.dashT) / 0.35; ctx.beginPath(); ctx.arc(b.x, b.y, r + 10 * (t - b.dashT) / 0.35 + 4, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
      // name tag
      const size = ui.type('caption'), h = size * 1.6;
      const w = ui.measure(p.name, 'caption', { tracking: 0.02 }) + size * 1.2;
      ui.panel(b.x - w / 2, b.y - r - h - 10, w, h, { r: h / 2, ring: p.color, ringW: 2.5, lift: 2.5 });
      ui.text(p.name, b.x, b.y - r - h / 2 - 9, 'caption', { tracking: 0.02, upper: false });
      // dash cooldown ring under the marble
      const cd = clamp((t - b.dashT) / DASH_COOLDOWN, 0, 1);
      if (cd < 1 && state === 'play') {
        ctx.save(); ctx.strokeStyle = 'rgba(42,36,32,0.5)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(b.x, b.y, r + 7, -Math.PI / 2, -Math.PI / 2 + cd * Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    }
    function drawFx(t) {
      for (const f of fx) {
        const k = (t - f.t) / f.life;
        ctx.save(); ctx.globalAlpha = 1 - k;
        if (f.kind === 'spark') ui.sprite(art.spark, f.x, f.y, f.r * (0.4 + ui.ease.out(k) * 0.7), { rot: k * 0.8 });
        else if (f.kind === 'ring') { ctx.strokeStyle = f.color; ctx.lineWidth = 4 * (1 - k) + 1; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + ui.ease.out(k) * 1.6), 0, Math.PI * 2); ctx.stroke(); }
        else ui.text(f.text, f.x, f.y - ui.ease.out(k) * 40, 'heading', { color: ui.deep(f.color), shadow: true });
        ctx.restore();
      }
    }

    return {
      get state() { return state; },

      onInput(p, m) {
        const b = ball(p);
        if (m.t === 'tilt') { b.tx = +m.x || 0; b.ty = +m.y || 0; }
        else if (m.t === 'button' && m.button === 'dash' && m.down) {
          if (state !== 'play') { if (state === 'ready' || api.now() - stateT > 1.5) start(); return; } // short pause on results so a late dash doesn't restart
          const t = api.now();
          if (t - b.dashT < DASH_COOLDOWN) return;
          b.dashT = t;
          const len = Math.hypot(b.vx, b.vy) || 1;
          b.vx += (b.vx / len) * DASH; b.vy += (b.vy / len) * DASH;
          snd.dash.play({ vol: 0.7, pan: panAt(b.x) }) || audio.noise(0.2, 0.25, 'bandpass', 600, 2400);
        }
      },

      update(dt) {
        const t = api.now(), a = arena(), r = R(), sr = SR();
        if (state === 'play' && t - stateT >= ROUND_SECONDS) {
          state = 'results'; stateT = t;
          snd.end.play({ vol: 0.9 }) || [0, 4, 7, 12].forEach((s, i) => audio.tone(392 * 2 ** (s / 12), 0.3, 'triangle', 0.18, null, i * 0.1));
        }
        api.musicLevel(state === 'results' && t - stateT < 6 ? 0.3 : 1); // the soundtrack steps back for the fanfare
        for (const p of api.players.values()) {
          const b = ball(p);
          b.vx += b.tx * ACCEL * dt; b.vy += b.ty * ACCEL * dt;
          b.vx *= Math.exp(-FRICTION * dt); b.vy *= Math.exp(-FRICTION * dt);
          b.x += b.vx * dt; b.y += b.vy * dt;
          // bounce off the arena walls
          if (b.x < a.x + r) { b.x = a.x + r; bump(b, -b.vx); b.vx = Math.abs(b.vx) * 0.6; }
          if (b.x > a.x + a.w - r) { b.x = a.x + a.w - r; bump(b, b.vx); b.vx = -Math.abs(b.vx) * 0.6; }
          if (b.y < a.y + r) { b.y = a.y + r; bump(b, -b.vy); b.vy = Math.abs(b.vy) * 0.6; }
          if (b.y > a.y + a.h - r) { b.y = a.y + a.h - r; bump(b, b.vy); b.vy = -Math.abs(b.vy) * 0.6; }
          b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 14) b.trail.shift();
          if (state !== 'play') continue;
          for (let i = stars.length - 1; i >= 0; i--) {
            if (Math.hypot(stars[i].x - b.x, stars[i].y - b.y) < r + sr) {
              const s = stars[i];
              stars.splice(i, 1); spawnStar();
              b.score++; api.score(p.id, b.score); api.feedback(p.id, '+1', 'good');
              fx.push({ kind: 'spark', x: s.x, y: s.y, r: sr * 6, t, life: 0.4 }, { kind: 'ring', x: s.x, y: s.y, r: sr * 2.4, color: p.color, t, life: 0.5 }, { kind: 'text', x: s.x, y: s.y - sr * 2, text: '+1', color: p.color, t, life: 0.8 });
              snd.star.play({ vol: 0.75, rate: Math.pow(2, Math.min(b.score, 24) / 48), pan: panAt(s.x) }) || audio.tone(880 + b.score * 20, 0.12, 'triangle', 0.25); // climbs gently as you collect
            }
          }
        }
        for (let i = fx.length - 1; i >= 0; i--) if (t - fx[i].t > fx[i].life) fx.splice(i, 1);
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, list = [...api.players.values()];
        drawArena(t);
        for (const s of stars) drawStar(s, t);
        for (const p of list) drawBall(p, t);
        drawFx(t);

        if (state === 'play') {
          ui.timer(ROUND_SECONDS - (t - stateT), ROUND_SECONDS, { accent: api.accent, warnAt: 10 });
          ui.playerStrip(list, { score: p => ball(p).score });
        } else if (state === 'ready') {
          // Title in the top of the arena and status above the strip, no panel: players test their tilt here,
          // so the marbles stay visible (drawn again on top of the text).
          ui.playerStrip(list, { score: p => ball(p).score, leader: false });
          const s = ui.safe, g = ui.gutter, a = arena(), n = list.filter(p => !String(p.id).startsWith('local')).length;
          const ty = a.y + g * 0.4 + ui.type('display') * 0.6;
          ui.text('Star Roll', s.cx, ty, 'display', { color: api.accent, shadow: true });
          ui.text('Hold your phone flat and tilt to roll. Grab the most stars in 45 seconds.', s.cx, ty + ui.type('display') * 0.62 + ui.type('body') * 0.6, 'body', { color: COLORS.dim, maxW: s.w - g * 2, wrap: true, shadow: true });
          const pulse = ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
          const msg = n ? 'Tilt to try it out · tap DASH on your phone to start' : 'Scan the QR code to join';
          const mw = ui.measure(msg, 'label') + ui.type('label') * 2, mh = ui.type('label') * 2.1, my = a.y + a.h - mh - g * 0.4;
          ui.panel(s.cx - mw / 2, my, mw, mh, { r: mh / 2, alpha: pulse });
          ui.text(msg, s.cx, my + mh / 2, 'label', { alpha: pulse });
          ui.hints([['Arrows', 'Tilt'], ['Space', 'Dash · Start'], ['Esc', 'Menu']], { x: s.cx, y: my - g * 0.4 - Math.max(30, Math.min(46, H * 0.045)), alpha: 0.85 });
          for (const p of list) drawBall(p, t);
        } else {
          ctx.fillStyle = COLORS.scrim; ctx.fillRect(0, 0, W, H);
          const el = t - stateT;
          ui.results(list.map(p => ({ p, score: ball(p).score, stat: `${ball(p).score} ${ball(p).score === 1 ? 'star' : 'stars'}` })), el,
            { title: 'Time!', accent: api.accent, empty: 'Nobody grabbed a star' });
          if (el > 1.5) ui.hints([['DASH', 'Play again'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 1.5) / 0.4) });
        }
      },

      destroy() { api.showJoin(false); },
    };
  },
};
