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
    const { ctx, audio } = api;
    const W = () => api.W, H = () => api.H;

    const sfx = {
      hit(combo, perfect) {
        const f = 330 * Math.pow(2, Math.min(combo, 14) / 12);
        audio.tone(f, 0.25, 'triangle', 0.35); audio.tone(f * 1.5, 0.18, 'sine', 0.15, null, 0.04);
        if (perfect) audio.tone(f * 2, 0.3, 'sine', 0.12, null, 0.08);
        audio.noise(0.06, 0.4, 'highpass', 2500);
      },
      gold() { [0, 4, 7, 12].forEach((s, i) => audio.tone(660 * Math.pow(2, s / 12), 0.2, 'square', 0.08, null, i * 0.05)); },
      bomb() { audio.noise(0.6, 0.9, 'lowpass', 900, 60); audio.tone(90, 0.5, 'sawtooth', 0.25, 40); },
      whiff() { audio.noise(0.18, 0.18, 'bandpass', 2400, 500); },
      beep(hi) { audio.tone(hi ? 880 : 520, hi ? 0.4 : 0.15, 'square', 0.12); },
      end() { [0, 4, 7, 12, 16].forEach((s, i) => audio.tone(392 * Math.pow(2, s / 12), 0.35, 'triangle', 0.18, null, i * 0.11)); },
    };

    // per-player game state lives in p.game (reset by the platform for each game)
    const stats = p => {
      if (!p.game.init) Object.assign(p.game, { init: true, score: 0, combo: 0, bestCombo: 0, hits: 0, swingT: -9, swingPower: 1 });
      return p.game;
    };

    const orbs = [], particles = [], texts = [], stars = [];
    for (let i = 0; i < 220; i++) stars.push({ a: rand(0, Math.PI * 2), d: rand(0, 1), s: rand(0.2, 1) });
    let shake = 0;
    let state = 'lobby', stateT = api.now(), spawnT = 0, lastCount = -1;
    api.showJoin(true);

    const vp = () => ({ x: W() / 2, y: H() * 0.42 });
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
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), t: 0, color, size: rand(2, 6) });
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
          s.combo = 0; shake = 22; sfx.bomb();
          burst(pr.x, pr.y, '#ff4d6d', 60, 900); burst(pr.x, pr.y, '#ffb347', 40, 600);
          floatText(pr.x, pr.y - pr.r, scoring ? `${pts}` : 'BOOM', '#ff4d6d', 46);
          api.feedback(p.id, scoring ? `${pts}` : 'BOOM', 'bad'); api.score(p.id, s.score);
          continue;
        }
        s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo); s.hits++;
        const base = o.type === 'gold' ? 300 : 100;
        const pts = Math.round(base * (perfect ? 2 : 1) * (1 + Math.min(s.combo - 1, 10) * 0.1) * (power > 2 ? 1.2 : 1));
        if (scoring) s.score += pts;
        shake = Math.max(shake, perfect ? 9 : 5);
        o.type === 'gold' ? sfx.gold() : sfx.hit(s.combo, perfect);
        burst(pr.x, pr.y, p.color, perfect ? 45 : 28, perfect ? 800 : 550);
        burst(pr.x, pr.y, o.type === 'gold' ? '#ffd23f' : '#ffffff', 14, 400);
        floatText(pr.x, pr.y - pr.r - 10, perfect ? 'PERFECT' : 'GOOD', perfect ? '#ffd23f' : '#ffffff', perfect ? 40 : 30);
        if (scoring) floatText(pr.x, pr.y + pr.r + 30, `+${pts}`, p.color, 30);
        api.feedback(p.id, scoring ? `+${pts}` : (perfect ? 'PERFECT' : 'GOOD'), 'good'); api.score(p.id, s.score);
      }
      if (!hitAny) {
        if (s.combo > 2) floatText(c.x, c.y - 50, 'combo lost', '#8b90c0', 22);
        s.combo = 0; sfx.whiff();
        api.feedback(p.id, 'miss', 'info');
        if (state === 'lobby') startCountdown(); // swing at empty space starts the round
      }
    }

    // ---------- drawing ----------
    function txt(s, x, y, size, color, align = 'center', weight = 800) {
      ctx.font = `${weight} ${size}px -apple-system, system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.fillStyle = color; ctx.fillText(s, x, y);
    }
    function drawBackground(t) {
      const w = W(), h = H(), v = vp();
      const g = ctx.createRadialGradient(v.x, v.y, 0, v.x, v.y, Math.max(w, h) * 0.8);
      g.addColorStop(0, '#1c1f5c'); g.addColorStop(0.5, '#0d1036'); g.addColorStop(1, '#05061a');
      ctx.fillStyle = g; ctx.fillRect(-50, -50, w + 100, h + 100);
      const maxD = Math.hypot(w, h) * 0.6;
      ctx.fillStyle = '#cfd4ff';
      for (const s of stars) {
        const d = s.d * s.d * maxD;
        ctx.globalAlpha = clamp(s.d * 1.5, 0, 1) * s.s;
        const sz = 0.5 + s.d * 2.5 * s.s; ctx.fillRect(v.x + Math.cos(s.a) * d, v.y + Math.sin(s.a) * d, sz, sz);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(120,110,255,0.18)'; ctx.lineWidth = 1;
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
        ctx.fillStyle = `rgba(255,77,109,${0.5 + 0.5 * Math.sin(api.now() * 12)})`;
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
        if (gold) { ctx.rotate(-o.spin); ctx.fillStyle = '#fff'; ctx.font = `bold ${pr.r * 0.8}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', 0, pr.r * 0.05); }
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    function drawSwing(p, t) {
      const s = stats(p), sw = t - s.swingT;
      if (sw >= 0.22) return;
      const c = api.cursor(p), k = sw / 0.22, R = 70 + 20 * s.swingPower;
      ctx.save();
      ctx.strokeStyle = p.color; ctx.lineWidth = 10 * (1 - k); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(c.x, c.y, R, -Math.PI * 0.9 + k * 1.6, -Math.PI * 0.1 + k * 1.6); ctx.stroke();
      ctx.globalAlpha = (1 - k) * 0.25; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(c.x, c.y, R * k, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    function drawHUD(t) {
      const w = W(), h = H(), el = t - stateT;
      const list = [...api.players.values()];
      list.forEach((p, i) => {
        const x = 24, y = 28 + i * 46;
        ctx.fillStyle = 'rgba(20,24,66,0.7)'; ctx.beginPath(); ctx.roundRect(x - 8, y - 18, 240, 38, 10); ctx.fill();
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x + 10, y, 8, 0, Math.PI * 2); ctx.fill();
        txt(p.name, x + 28, y, 18, '#f3f4ff', 'left', 600);
        txt(String(stats(p).score), x + 222, y, 22, p.color, 'right', 800);
      });
      if (state === 'lobby') {
        const cx = w > 900 ? (w - 340) / 2 : w / 2;
        txt('ORB SMASH', cx, h * 0.2, Math.min(96, w * 0.08), '#ffffff', 'center', 900);
        txt('Point with your phone. Swing to smash orbs. Avoid the red spiky ones.', cx, h * 0.2 + 60, 20, '#8b90c0', 'center', 500);
        const pulse = 0.6 + 0.4 * Math.sin(t * 4);
        txt(list.length ? 'Hit the practice orbs. Swing at empty space to start!' : 'Scan the QR code with your iPhone to join', cx, h * 0.78, 26, `rgba(255,255,255,${pulse})`);
        txt('Laptop: mouse aims, click swings. Esc for menu, F for fullscreen.', cx, h * 0.78 + 36, 15, '#8b90c0', 'center', 500);
      } else if (state === 'countdown') {
        const n = 3 - Math.floor(el), k = el % 1;
        txt(n > 0 ? String(n) : 'SMASH!', w / 2, h * 0.42, (n > 0 ? 180 : 140) * (1 + (1 - k) * 0.3), n > 0 ? '#ffffff' : '#ffd23f', 'center', 900);
      } else if (state === 'play') {
        const left = Math.max(0, ROUND_SECONDS - el);
        txt(Math.ceil(left).toString(), w / 2, 50, 56, left < 10 ? '#ff4d6d' : '#ffffff', 'center', 900);
        ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(w / 2 - 150, 88, 300, 6);
        ctx.fillStyle = left < 10 ? '#ff4d6d' : '#4dabff'; ctx.fillRect(w / 2 - 150, 88, 300 * (left / ROUND_SECONDS), 6);
      } else if (state === 'results') {
        ctx.fillStyle = 'rgba(5,6,26,0.75)'; ctx.fillRect(0, 0, w, h);
        txt('RESULTS', w / 2, h * 0.18, 72, '#ffffff', 'center', 900);
        const ranked = list.slice().sort((a, b) => stats(b).score - stats(a).score);
        ranked.forEach((p, i) => {
          const s = stats(p), y = h * 0.32 + i * 78;
          ctx.globalAlpha = clamp((el - 0.3 - i * 0.25) * 3, 0, 1);
          txt(i === 0 ? '👑' : `${i + 1}.`, w / 2 - 260, y, 40, '#ffd23f');
          txt(p.name, w / 2 - 210, y, 38, p.color, 'left', 800);
          txt(`${s.score}`, w / 2 + 260, y, 44, '#ffffff', 'right', 900);
          txt(`${s.hits} hits · best combo x${s.bestCombo}`, w / 2 - 210, y + 30, 15, '#8b90c0', 'left', 500);
          ctx.globalAlpha = 1;
        });
        if (el > 2.5) txt('Swing (or Space) to play again · Esc for menu', w / 2, h * 0.88, 24, `rgba(255,255,255,${0.6 + 0.4 * Math.sin(t * 4)})`);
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
            spawnT = 1.15 - prog * 0.65;
          }
          if (el >= ROUND_SECONDS) { setState('results'); sfx.end(); }
        }
        for (const o of orbs) {
          if (o.hit) { o.z += dt * 2.2; o.x += o.hit.vx * dt; o.y += o.hit.vy * dt; o.spin += dt * 20; if (o.z > 1.4) o.dead = true; }
          else { o.z -= o.speed * dt; o.spin += dt * 2; if (o.z < -0.35) o.dead = true; }
        }
        for (let i = orbs.length - 1; i >= 0; i--) if (orbs[i].dead) orbs.splice(i, 1);
        for (const s of stars) { s.d += dt * (0.05 + s.d * 0.6) * (state === 'play' ? 1.6 : 0.6); if (s.d > 1.2) { s.d = 0.02; s.a = rand(0, Math.PI * 2); } }
        for (const q of particles) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy = q.vy * 0.94 + 300 * dt; }
        for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t > particles[i].life) particles.splice(i, 1);
        for (const x of texts) { x.t += dt; x.y -= 40 * dt; }
        for (let i = texts.length - 1; i >= 0; i--) if (texts[i].t > texts[i].life) texts.splice(i, 1);
        shake *= Math.pow(0.002, dt);
      },

      draw(ctx, t) {
        ctx.save();
        if (shake > 0.5) ctx.translate(rand(-shake, shake), rand(-shake, shake));
        drawBackground(t);
        orbs.slice().sort((a, b) => b.z - a.z).forEach(drawOrb);
        for (const q of particles) { ctx.globalAlpha = 1 - q.t / q.life; ctx.fillStyle = q.color; ctx.fillRect(q.x, q.y, q.size, q.size); }
        ctx.globalAlpha = 1;
        for (const x of texts) { ctx.globalAlpha = 1 - x.t / x.life; txt(x.text, x.x, x.y, x.size * (1 + Math.max(0, 0.15 - x.t)), x.color, 'center', 900); }
        ctx.globalAlpha = 1;
        for (const p of api.players.values()) {
          drawSwing(p, t);
          const combo = stats(p).combo;
          api.drawCursor(p, p.name + (combo > 1 ? `  x${combo}` : ''));
        }
        ctx.restore();
        drawHUD(t);
      },

      destroy() { api.showJoin(false); },
    };
  },
};
