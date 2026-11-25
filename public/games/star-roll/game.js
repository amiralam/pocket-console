// Star Roll: tilt the phone to roll your marble, tap DASH for a burst. Grab the most stars in 45 s.
// Inputs used: tilt, buttons. Built only on the platform API; no server or controller changes.

const ROUND_SECONDS = 45;
const ACCEL = 1400, FRICTION = 2.2, DASH = 900, DASH_COOLDOWN = 1.2, BALL_R = 22, STAR_R = 16;
const rand = (a, b) => a + Math.random() * (b - a);

export default {
  config: {
    title: 'Star Roll',
    hint: 'Hold the phone flat. Tilt to roll, tap DASH for a burst of speed.',
    inputs: ['tilt'],
    buttons: [{ id: 'dash', label: 'DASH' }],
  },

  create(api) {
    const { ctx, audio } = api;
    let state = 'ready', stateT = api.now();
    const stars = [];
    api.showJoin(true);

    const ball = p => {
      if (!p.game.init) Object.assign(p.game, { init: true, x: rand(0.3, 0.7) * api.W, y: rand(0.3, 0.7) * api.H, vx: 0, vy: 0, tx: 0, ty: 0, dashT: -9, score: 0 });
      return p.game;
    };
    function spawnStar() { stars.push({ x: rand(60, api.W - 60), y: rand(110, api.H - 60), t: api.now() }); }
    function start() {
      for (const p of api.players.values()) { Object.assign(ball(p), { score: 0, vx: 0, vy: 0 }); api.score(p.id, 0); }
      stars.length = 0; for (let i = 0; i < 6; i++) spawnStar();
      state = 'play'; stateT = api.now(); api.showJoin(false);
      audio.tone(660, 0.2, 'square', 0.1);
    }

    function txt(s, x, y, size, color, align = 'center') {
      ctx.font = `800 ${size}px -apple-system, system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.fillStyle = color; ctx.fillText(s, x, y);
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
          audio.noise(0.2, 0.25, 'bandpass', 600, 2400);
        }
      },

      update(dt) {
        const t = api.now();
        if (state === 'play' && t - stateT >= ROUND_SECONDS) {
          state = 'results'; stateT = t;
          [0, 4, 7, 12].forEach((s, i) => audio.tone(392 * 2 ** (s / 12), 0.3, 'triangle', 0.18, null, i * 0.1));
        }
        for (const p of api.players.values()) {
          const b = ball(p);
          b.vx += b.tx * ACCEL * dt; b.vy += b.ty * ACCEL * dt;
          b.vx *= Math.exp(-FRICTION * dt); b.vy *= Math.exp(-FRICTION * dt);
          b.x += b.vx * dt; b.y += b.vy * dt;
          // bounce off the walls
          if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx) * 0.6; }
          if (b.x > api.W - BALL_R) { b.x = api.W - BALL_R; b.vx = -Math.abs(b.vx) * 0.6; }
          if (b.y < BALL_R) { b.y = BALL_R; b.vy = Math.abs(b.vy) * 0.6; }
          if (b.y > api.H - BALL_R) { b.y = api.H - BALL_R; b.vy = -Math.abs(b.vy) * 0.6; }
          if (state !== 'play') continue;
          for (let i = stars.length - 1; i >= 0; i--) {
            if (Math.hypot(stars[i].x - b.x, stars[i].y - b.y) < BALL_R + STAR_R) {
              stars.splice(i, 1); spawnStar();
              b.score++; api.score(p.id, b.score); api.feedback(p.id, '+1', 'good');
              audio.tone(880 + b.score * 20, 0.12, 'triangle', 0.25);
            }
          }
        }
      },

      draw(ctx, t) {
        const W = api.W, H = api.H;
        ctx.fillStyle = '#0c1a2a'; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = 'rgba(77,171,255,0.08)'; ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        for (const s of stars) {
          const pulse = 1 + 0.15 * Math.sin((t - s.t) * 6);
          txt('★', s.x, s.y, STAR_R * 2.4 * pulse, '#ffd23f');
        }
        for (const p of api.players.values()) {
          const b = ball(p);
          const dashing = t - b.dashT < 0.3;
          ctx.save();
          ctx.shadowColor = p.color; ctx.shadowBlur = dashing ? 40 : 16;
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          ctx.font = '600 14px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
          ctx.fillText(p.name, b.x, b.y - BALL_R - 12);
        }
        const list = [...api.players.values()];
        list.forEach((p, i) => txt(`${p.name}  ${ball(p).score}`, 24, 30 + i * 32, 20, p.color, 'left'));
        if (state === 'play') txt(String(Math.ceil(ROUND_SECONDS - (t - stateT))), W / 2, 40, 44, '#fff');
        else {
          const cx = W > 900 ? (W - 340) / 2 : W / 2;
          if (state === 'results') {
            const best = list.slice().sort((a, b) => ball(b).score - ball(a).score)[0];
            txt(best ? `${best.name} wins with ${ball(best).score} stars!` : 'Time!', cx, H * 0.4, 48, best ? best.color : '#fff');
          } else txt('STAR ROLL', cx, H * 0.3, 80, '#fff');
          txt('Tap DASH (or Space) to start · arrows tilt on the laptop · Esc for menu', cx, H * 0.55, 20, '#8b90c0');
        }
      },

      destroy() { api.showJoin(false); },
    };
  },
};
