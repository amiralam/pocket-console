// Tall Tales: a bluffing trivia game for 2-8 phones.
// Each round shows a strange but true fact with one word missing. Everyone types a fake answer on their
// phone, then picks the real one from the list of lies (plus a couple of house lies). Finding the truth
// scores, and so does every friend your lie fooled.
// A game: everyone first answers a question about themselves ("About you"), then fact rounds mix with one
// round about each player, built from their answer, and it ends with the Tallest Tale: two facts, one lie that
// must fit both, double points.
// Platform features used: text entry on the phone (config.entry), stacked answer buttons (config.stack),
// private per-phone cards (api.card), per-phase layouts (api.setConfig).

import { FACTS } from './facts.js';
import { ABOUT } from './about.js';
import { drawSaved, shuffle } from '../../console/deck.js';
import { MAX_LIE, PTS, clean, isTruth, buildChoices, canPick, scoreRound, fooledCount, planRounds, revealOrder } from './rules.js';

const MIN_PLAYERS = 2;
const T = { intake: 60, intro: 4, write: 50, finalWrite: 75, choose: 25, scores: 7 };
const STEP = { lie: 3.6, truth: 4.6 }; // seconds each revealed answer stays up

// Facts and questions are dealt like decks of cards, saved in localStorage, so a reload does not bring them back.
const DECKS = 'tall-tales.decks';
const nextFact = () => { const q = drawSaved(DECKS, 'facts', FACTS.map(f => f.q)); return FACTS.find(f => f.q === q); };
const nextAbout = () => { const q = drawSaved(DECKS, 'about', ABOUT.map(a => a.q)); return ABOUT.find(a => a.q === q); };

export default {
  config: {
    title: 'Tall Tales',
    hint: 'Bluffing trivia for 2-8 phones. Write a fake answer, then spot the real one.',
    inputs: [],
    buttons: [{ id: 'start', label: 'START' }],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    let phase = 'lobby', phaseT = api.now(), phaseLen = 0;
    let roster = [], plan = [], round = 0, cur = null, fact = null, finalFacts = [], part = 0;
    let choices = [], order = [], step = 0, stepT = 0, stepDone = false;
    const lies = new Map(), picks = new Map(), roundPts = new Map(), refused = new Map();
    const asked = new Map(), answers = new Map(); // "About you": the question each player got, and their true answer
    let lastSync = 0, lastTick = 0;

    const isPhone = p => p && !String(p.id).startsWith('local');
    const inGame = () => roster.map(id => api.players.get(id)).filter(Boolean);
    const P = p => { if (!p.game.init) Object.assign(p.game, { init: true, score: 0, truths: 0, fooled: 0 }); return p.game; };
    const nameOf = id => api.players.get(id)?.name ?? '?';
    const names = ids => { const n = ids.map(nameOf); return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`; };
    const upper = s => String(s).toUpperCase();
    const kind = () => cur?.kind;
    const mult = () => (kind() === 'final' ? 2 : 1);
    const subject = () => (kind() === 'about' ? cur.who : null); // the player a round is about: they sit it out
    const players = () => inGame().filter(p => p.id !== subject()); // who writes and picks this round
    const pickersOf = i => [...picks].filter(([, k]) => k === i).map(([id]) => id);
    const blanks = () => (kind() === 'final' ? finalFacts : [fact]); // the facts a lie is written for
    const isLast = () => round >= plan.length;
    const roundLabel = () => kind() === 'final' ? 'The Tallest Tale · double points'
      : `Round ${round} of ${plan.length - 1}${kind() === 'about' ? ` · about ${nameOf(cur.who)}` : ''}`;
    api.showJoin(true);

    // ---------- sound ----------
    // Tall Tales has its own loop and reveal sounds; the paper-and-pencil foley is the console's shared set.
    // Every one has a synth fallback.
    api.music('sound/music.mp3');
    const MUSIC_LEVEL = { intake: 0.45, write: 0.45, choose: 0.45, reveal: 0.35, scores: 0.7 }; // final: ducked in update()
    const snd = {
      deal: api.sound('/console/sound/deal.mp3'),
      pencil: api.sound('/console/sound/check.mp3'),
      tick: api.sound('/console/sound/clock.mp3'),
      stamp: api.sound('/console/sound/stamp.mp3'),
      go: api.sound('/console/sound/go.mp3'),
      truth: api.sound('sound/truth.mp3'),
      fooled: api.sound('sound/fooled.mp3'),
      final: api.sound('sound/final.mp3'),
    };
    const play = {
      deal: () => snd.deal.play({ vol: 0.8 }) || (audio.tone(440, 0.15, 'triangle', 0.2), audio.tone(660, 0.2, 'triangle', 0.2, null, 0.12)),
      go: () => snd.go.play({ vol: 0.6 }) || audio.tone(880, 0.25, 'square', 0.12),
      pencil: (k = 0) => snd.pencil.play({ vol: 0.5, rate: 1 + k * 0.06 }) || audio.tone(600 + k * 60, 0.06, 'sine', 0.12),
      tick: () => snd.tick.play({ vol: 0.7 }) || audio.tone(1000, 0.06, 'square', 0.1),
      stamp: () => snd.stamp.play({ vol: 0.9 }) || audio.noise(0.12, 0.5, 'lowpass', 400),
      truth: () => snd.truth.play({ vol: 0.85, delay: 0.05 }) || [0, 4, 7, 12].forEach((s, i) => audio.tone(523 * 2 ** (s / 12), 0.28, 'triangle', 0.16, null, 0.05 + i * 0.08)),
      fooled: () => snd.fooled.play({ vol: 0.85, delay: 0.05 }) || audio.tone(500, 0.45, 'triangle', 0.16, 180, 0.05),
      final: () => snd.final.play({ vol: 0.9 }) || [0, 4, 7, 12].forEach((s, i) => audio.tone(392 * 2 ** (s / 12), 0.3, 'triangle', 0.18, null, i * 0.1)),
    };

    // ---------- phones ----------
    function cardFor(p) {
      const me = p.id;
      if (phase === 'intake') {
        const sub = answers.has(me) ? `Your answer: ${upper(answers.get(me))}. Send again to change it.` : 'Tell the truth: later the others will try to fake your answer.';
        return { title: 'About you', text: asked.get(me)?.you ?? '', sub };
      }
      if (me === subject() && ['intro', 'write', 'choose'].includes(phase)) {
        return { title: 'This round is about you', text: fact.q, sub: phase === 'choose' ? `Your answer: ${upper(fact.a)}. Watch them guess.` : 'Sit back while the others make up lies about you.', wait: true };
      }
      const text = phase === 'intro' || phase === 'write' ? (kind() === 'final' ? finalFacts.map((f, i) => `${i + 1}. ${f.q}`).join('\n') : fact.q) : fact.q;
      if (phase === 'intro') return { title: roundLabel(), text, sub: kind() === 'final' ? 'Think of ONE lie that fits both blanks.' : 'Think of a fake answer that sounds true.' };
      if (phase === 'write') {
        const sub = refused.get(me) || (lies.has(me) ? `Your lie: ${upper(lies.get(me))}. Send again to change it.` : 'Fool the others. Never write the real answer!');
        return { title: kind() === 'final' ? 'One lie for both blanks' : 'Fill in the blank', text, sub };
      }
      if (phase === 'choose') {
        // with a big group the answer list needs the whole phone, so the reminder card stays away
        const mine = choices.length <= 6 && choices.find(c => c.authors.includes(me));
        return mine ? { title: 'Your lie', text: upper(mine.text), sub: 'You cannot pick your own lie.' } : null;
      }
      return null;
    }
    // Cards are re-sent every 1.5 s so a phone that reconnects (or just got a new layout) gets its card back.
    function syncCards() { lastSync = api.now(); for (const p of inGame()) api.card(p.id, cardFor(p)); }
    function layout(patch) { api.setConfig({ buttons: [], inputs: [], choice: false, stack: false, entry: null, ...patch }); syncCards(); }

    // ---------- flow ----------
    function go(next, len = 0) { phase = next; phaseT = api.now(); phaseLen = len; api.musicLevel(MUSIC_LEVEL[next] ?? 1); }

    function startGame() {
      roster = [...api.players.values()].filter(isPhone).map(p => p.id);
      if (roster.length < MIN_PLAYERS) { api.toast(`Tall Tales needs at least ${MIN_PLAYERS} phones`, COLORS.warn); return; }
      for (const p of inGame()) { Object.assign(P(p), { score: 0, truths: 0, fooled: 0 }); api.score(p.id, 0); }
      plan = []; round = 0; cur = null;
      api.showJoin(false);
      startIntake();
    }

    // Everyone gets a different question about themselves and types the true answer.
    function startIntake() {
      asked.clear(); answers.clear(); refused.clear();
      for (const p of inGame()) {
        let a = nextAbout();
        for (let k = 0; k < 5 && [...asked.values()].includes(a); k++) a = nextAbout(); // the deck can reshuffle mid-deal
        asked.set(p.id, a);
      }
      go('intake', T.intake);
      layout({ title: 'About you', hint: 'Answer the question on your card. Truthfully!', entry: { placeholder: 'The true answer', max: MAX_LIE, label: 'Send' } });
      play.go();
    }

    function startRounds() {
      plan = planRounds(shuffle(inGame().filter(p => answers.has(p.id)).map(p => p.id)));
      round = 0;
      startRound();
    }

    function startRound() {
      round++;
      cur = plan[round - 1];
      if (kind() === 'about' && !inGame().some(p => p.id === cur.who)) return startRound(); // they left; the final is always last
      lies.clear(); picks.clear(); roundPts.clear(); refused.clear(); choices = []; order = []; part = 0;
      if (kind() === 'final') { finalFacts = [nextFact(), nextFact()]; fact = finalFacts[0]; }
      else if (kind() === 'about') {
        const a = asked.get(cur.who);
        fact = { q: a.q.replace('{name}', nameOf(cur.who)), a: answers.get(cur.who), decoys: a.decoys };
      } else fact = nextFact();
      go('intro', T.intro);
      layout({ title: 'Tall Tales', hint: 'Read the fact on your card.' });
      play.deal();
    }

    function startWrite() {
      go('write', kind() === 'final' ? T.finalWrite : T.write);
      layout({ title: 'Write a lie', hint: kind() === 'final' ? 'One lie that fits both blanks.' : 'Make up an answer that sounds true.', entry: { placeholder: 'Your fake answer', max: MAX_LIE, label: 'Send' } });
      play.go();
    }

    function startChoose() {
      choices = buildChoices(fact, lies);
      go('choose', T.choose);
      layout({
        title: kind() === 'final' ? `Spot the truth · fact ${part + 1} of 2` : 'Spot the truth', hint: 'Tap the answer you think is real.', choice: true, stack: true,
        buttons: choices.map((c, i) => ({ id: 'c:' + i, label: upper(c.text) })),
      });
      play.deal();
    }

    function startReveal() {
      order = revealOrder(choices, picks);
      step = 0; stepT = api.now(); stepDone = false;
      go('reveal');
      layout({ title: 'The reveal', hint: 'Watch the laptop.' });
    }

    // Points for the answer on screen land with its stamp, so the strip counts up in step with the reveal.
    function scoreStep(i) {
      const c = choices[i], ids = pickersOf(i);
      for (const [id, n] of scoreRound(choices, ids.map(id => [id, i]), mult())) {
        const p = api.players.get(id);
        if (!p) continue;
        P(p).score += n; roundPts.set(id, (roundPts.get(id) || 0) + n); api.score(id, P(p).score);
        if (c.kind === 'truth') { P(p).truths++; api.feedback(id, `Truth! +${n}`, 'good'); }
        else { P(p).fooled += fooledCount(c, ids); api.feedback(id, `Fooled! +${n}`, 'good'); }
      }
      if (c.kind !== 'truth') for (const id of ids) api.feedback(id, c.kind === 'house' ? 'House lie' : 'Fooled you', 'bad');
      else if (!ids.length) for (const p of players()) api.feedback(p.id, 'Nobody found it', 'info');
    }

    function nextStep() {
      if (step + 1 < order.length) { step++; stepT = api.now(); stepDone = false; return; }
      if (kind() === 'final' && part === 0) { part = 1; fact = finalFacts[1]; picks.clear(); return startChoose(); } // same lies, second fact
      go('scores', T.scores);
      layout({ title: isLast() ? 'Last round done' : 'Scores', hint: 'Look at the laptop.' });
    }

    function afterScores() { if (isLast()) finish(); else startRound(); }

    function finish() {
      go('final');
      layout({ title: 'Game over', hint: 'Scores are on the laptop.', buttons: [{ id: 'start', label: 'PLAY AGAIN' }] });
      for (const p of inGame()) api.card(p.id, { title: 'Game over', text: `Your score: ${P(p).score}` });
      play.final();
    }

    function toLobby(why) {
      if (why) api.toast(why, COLORS.warn);
      roster = []; go('lobby');
      layout({ title: 'Tall Tales', hint: `Need at least ${MIN_PLAYERS} players. Press START when ready.`, buttons: [{ id: 'start', label: 'START' }] });
      api.showJoin(true);
    }

    // Moves the game on when a timed phase ends, or when the host presses Space on the laptop.
    function advance() {
      if (phase === 'intake') startRounds();
      else if (phase === 'intro') startWrite();
      else if (phase === 'write') startChoose();
      else if (phase === 'choose') startReveal();
      else if (phase === 'reveal') { if (!stepDone) { stepDone = true; scoreStep(order[step]); } nextStep(); }
      else if (phase === 'scores') afterScores();
    }

    // ---------- input ----------
    function onInput(p, m) {
      const press = m.t === 'button' && m.down;
      if (!isPhone(p)) { if (press && (phase === 'lobby' || phase === 'final')) startGame(); else if (press) advance(); return; } // laptop = host
      if (press && m.button === 'start' && (phase === 'lobby' || phase === 'final')) return startGame();
      if (!roster.includes(p.id)) return; // joined mid-game: plays from the next game

      if (phase === 'intake' && m.t === 'text') {
        const text = clean(m.text);
        if (!text) return api.feedback(p.id, 'Type your answer first', 'bad');
        const first = !answers.has(p.id);
        answers.set(p.id, text);
        api.feedback(p.id, first ? 'Answer sent' : 'Answer changed', 'info'); api.card(p.id, cardFor(p));
        play.pencil(answers.size);
        if (inGame().every(q => answers.has(q.id))) startRounds();
      } else if (phase === 'write' && m.t === 'text') {
        if (p.id === subject()) return api.feedback(p.id, 'This one is about you', 'info');
        const text = clean(m.text);
        if (!text) return api.feedback(p.id, 'Type a lie first', 'bad');
        if (blanks().some(f => isTruth(f, text))) {
          refused.set(p.id, 'That is the real answer! Write a lie instead.');
          api.feedback(p.id, 'That is true!', 'bad'); api.card(p.id, cardFor(p));
          return;
        }
        refused.delete(p.id);
        const first = !lies.has(p.id);
        lies.set(p.id, text);
        api.feedback(p.id, first ? 'Lie sent' : 'Lie changed', 'info'); api.card(p.id, cardFor(p));
        play.pencil(lies.size);
        if (players().every(q => lies.has(q.id))) startChoose();
      } else if (phase === 'choose' && press && m.button?.startsWith('c:')) {
        if (p.id === subject()) return api.feedback(p.id, 'You know this one!', 'info');
        const i = +m.button.slice(2);
        if (!canPick(choices, i, p.id)) return api.feedback(p.id, choices[i] ? 'That is your lie' : 'Try again', 'bad');
        picks.set(p.id, i);
        play.pencil(picks.size);
        if (players().every(q => picks.has(q.id))) startReveal();
      }
    }

    // ---------- drawing ----------
    // A page from a ruled notebook: pencil lines and a margin in the game's accent. Player colors only ever mean
    // "this player"; truth and lie are told apart by shape (a solid stamp vs an outlined one) and the accent.
    const A = () => api.accent;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const art = { bg: api.image('bg.webp') };
    const CAST = ui.DRAWN_COLORS.map(c => ui.castImage(c, 'bust')); // only the first seats have a drawn bust

    function page() {
      const W = api.W, H = api.H;
      ui.paper(0, 0, W, H);
      if (ui.cover(art.bg, 0, 0, W, H, { alpha: 0.55 })) return;
      ctx.save();
      ctx.strokeStyle = COLORS.hair; ctx.lineWidth = 1.5;
      const gap = clamp(H * 0.06, 40, 70);
      for (let y = gap * 1.6; y < H; y += gap) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      ctx.globalAlpha = 0.35; ctx.strokeStyle = A(); ctx.lineWidth = 2;
      const mx = clamp(W * 0.06, 50, 120);
      ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, H); ctx.stroke();
      ctx.restore();
    }

    function header(label = roundLabel()) {
      const g = ui.gutter, bar = clamp(api.H * 0.07, 48, 76), h = clamp(api.H * 0.055, 40, 60), w = ui.measure(label.toUpperCase(), 'caption') + h;
      ui.panel(g, g * 0.6 + (bar - h) / 2, w, h, { r: h / 2 });
      ui.text(label, g + w / 2, g * 0.6 + bar / 2, 'caption', { color: mult() > 1 ? A() : COLORS.dim });
    }

    // A fact on a paper card. The blank is a drawn line, or the truth once it is revealed. o: {fact, role, fill}
    function factCard(y, o = {}) {
      const W = api.W, w = Math.min(W * 0.8, 1400), pad = ui.gutter * 0.8, role = o.role || 'title';
      const text = (o.fact || fact).q.replace('___', o.fill ? upper(o.fill) : '________');
      const lines = ui.lines(text, role, w - pad * 2), size = ui.type(role), h = lines * size * 1.2 + pad * 1.6;
      ui.panel(W / 2 - w / 2, y, w, h, { r: 22 * Math.max(0.6, ui.u) });
      ui.text(text, W / 2, y + h / 2, role, { wrap: true, maxW: w - pad * 2, lh: 1.2 });
      return { y, h };
    }

    function strip(o = {}) { return ui.playerStrip(inGame(), { score: p => P(p).score, ...o }); }

    // The answers as paper tiles: one column for a few, two per row, three per row for a big group.
    // Tiles shrink to end above `bottom`. o(i) can return {dim, picked: [players]}.
    function answerGrid(top, bottom, o = () => ({})) {
      const W = api.W, n = choices.length, cols = n > 6 ? 3 : n > 3 ? 2 : 1, rows = Math.ceil(n / cols);
      const gap = clamp(W * 0.015, 12, 28), w = Math.min(W * [0.5, 0.36, 0.28][cols - 1], [720, 720, 560][cols - 1]);
      const h = Math.max(44, Math.min(clamp(api.H * 0.085, 56, 96), (bottom - top) / rows - gap * 0.9));
      choices.forEach((c, i) => {
        const col = i % cols, row = Math.floor(i / cols), y = top + row * (h + gap * 0.9);
        const inRow = row === rows - 1 ? n - row * cols : cols; // a short last row sits centered
        const x = W / 2 - (inRow * w + (inRow - 1) * gap) / 2 + col * (w + gap);
        const s = o(i) || {};
        ui.panel(x, y, w, h, { r: h * 0.3, alpha: s.dim ? 0.45 : 1 });
        // a long lie shrinks a little, then takes two lines, rather than lose its end
        const text = upper(c.text), maxW = w - h * 0.6, big = Math.min(ui.type('heading'), h * 0.4);
        const fit = Math.max(big * 0.75, Math.min(big, big * maxW / ui.measure(text, 'heading', { size: big })));
        const two = ui.measure(text, 'heading', { size: fit }) > maxW, size = two ? Math.min(fit, h * 0.32) : fit;
        ui.text(text, x + w / 2, y + h / 2, 'heading', { size, maxW, wrap: two, lh: 1.05, alpha: s.dim ? 0.5 : 1 });
      });
      return { bottom: top + rows * (h + gap * 0.9) };
    }

    // One revealed answer: a big card, the players who picked it, then a stamp and who wrote it.
    function drawStep(t) {
      const W = api.W, H = api.H, cx = W / 2, el = t - stepT, i = order[step], c = choices[i];
      const pickers = pickersOf(i).map(id => api.players.get(id)).filter(Boolean);
      const truth = c.kind === 'truth';
      const f = factCard(clamp(H * 0.13, 70, 150), { role: 'heading', fill: truth && el > stampAt(pickers.length) ? c.text : null });

      // the answer card
      const k = ui.ease.back(el / 0.45), w = Math.min(W * 0.56, 1000), h = clamp(H * 0.2, 120, 220), y = f.y + f.h + clamp(H * 0.06, 30, 70);
      ctx.save(); ctx.translate(cx, y + h / 2); ctx.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k); ctx.globalAlpha = clamp(el / 0.25, 0, 1);
      ui.panel(-w / 2, -h / 2, w, h, { r: 26 * Math.max(0.7, ui.u), ring: el > stampAt(pickers.length) && truth ? COLORS.ink : null, ringW: 4 });
      // shrink a long answer to fit on one line rather than cut it off
      const big = Math.min(ui.type('display'), h * 0.38), fit = big * Math.min(1, (w - 60) / ui.measure(upper(c.text), 'display', { size: big }));
      ui.text(upper(c.text), 0, 0, 'display', { size: Math.max(fit, big * 0.45), maxW: w - 40 });
      ctx.restore();

      // who picked it: their avatars drop in one by one
      const ar = clamp(H * 0.035, 20, 36), py = y + h + ar + clamp(H * 0.035, 18, 40);
      const shown = pickers.filter((p, n) => el > 0.6 + n * 0.18);
      if (pickers.length) ui.text(truth ? 'Picked by' : 'Fell for it', cx, py - ar - ui.type('caption') * 0.9, 'caption', { color: COLORS.dim, alpha: clamp((el - 0.5) / 0.3, 0, 1) });
      shown.forEach((p, n) => {
        const x = cx + (n - (pickers.length - 1) / 2) * ar * 3.2, a = ui.ease.back((el - 0.6 - n * 0.18) / 0.35);
        ui.avatar(p, x, py - (1 - a) * 16, ar);
        ui.text(p.name, x, py + ar + ui.type('caption') * 0.8, 'caption', { upper: false, color: ui.deep(p.color), maxW: ar * 3 });
      });

      // the stamp: solid ink for the truth, an outline in the accent for a lie
      const s = clamp((el - stampAt(pickers.length)) / 0.3, 0, 1);
      if (s > 0) {
        const label = truth ? 'THE TRUTH' : c.kind === 'house' ? 'HOUSE LIE' : 'A LIE', sh = clamp(h * 0.36, 46, 80), sw = ui.measure(label, 'title', { size: sh * 0.52, weight: 900, tracking: 0.12 }) + sh * 1.1;
        ctx.save();
        ctx.translate(cx + w * 0.3, y + 4); ctx.rotate(truth ? -0.05 : 0.06);
        const z = 1.6 - 0.6 * ui.ease.back(s); ctx.scale(z, z); ctx.globalAlpha = clamp(s * 3, 0, 1);
        ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 8);
        if (truth) { ctx.fillStyle = COLORS.ink; ctx.fill(); }
        else { ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = A(); ctx.stroke(); ctx.beginPath(); ctx.roundRect(-sw / 2 + 7, -sh / 2 + 7, sw - 14, sh - 14, 4); ctx.lineWidth = 1.5; ctx.stroke(); }
        ui.text(label, 0, 2, 'title', { size: sh * 0.52, weight: 900, tracking: 0.12, color: truth ? COLORS.paper : A() });
        ctx.restore();
      }

      // the verdict line
      const vy = py + ar + clamp(H * 0.09, 50, 100), a = clamp((el - stampAt(pickers.length) - 0.35) / 0.4, 0, 1);
      if (a > 0) {
        let line;
        const m = mult();
        if (truth) line = pickers.length ? `${names(pickers.map(p => p.id))} found the truth  +${PTS.truth * m}` : 'Nobody found the truth!';
        else if (c.kind === 'house') line = 'A house lie. Nobody scores.';
        else line = `Written by ${names(c.authors)}  +${PTS.fooled * m * fooledCount(c, pickers.map(p => p.id))}`;
        ui.text(line, cx, vy, 'heading', { alpha: a, wrap: true, maxW: W * 0.8 });
        if (!truth && c.kind === 'lie') {
          const authors = c.authors.map(id => api.players.get(id)).filter(Boolean);
          const ly = vy + ui.type('heading') * (0.6 * (ui.lines(line, 'heading', W * 0.8) - 1) + 1.4); // below a wrapped line too
          authors.forEach((p, n) => ui.avatar(p, cx + (n - (authors.length - 1) / 2) * ar * 2.6, ly, ar * 0.8, { alpha: a }));
        }
      }
    }
    const stampAt = n => 0.9 + n * 0.18;

    function drawScores(el) {
      const W = api.W, H = api.H, cx = W / 2;
      const t0 = ui.ease.out(el / 0.5);
      ui.text(isLast() ? 'After the Tallest Tale…' : `After round ${round}`, cx, H * 0.15, 'display', { color: A(), alpha: t0 });
      const next = plan[round];
      const tease = next?.kind === 'final' ? 'Next: the Tallest Tale. Double points!' : next?.kind === 'about' ? `Next round is all about ${nameOf(next.who)}` : '';
      if (tease) ui.text(tease, cx, H * 0.15 + ui.type('display') * 0.8, 'hand', { color: COLORS.dim, alpha: t0 });
      const rows = inGame().sort((a, b) => P(b).score - P(a).score);
      // rows shrink so a big group still ends above the hints
      const rw = clamp(W * 0.46, 520, 900), rh = Math.min(clamp(H * 0.09, 60, 100), Math.max(36, H * 0.6 / (rows.length + 0.25 * (rows.length - 1)))), gap = rh * 0.25;
      rows.forEach((p, i) => {
        const appear = el - 0.3 - i * 0.12, a = ui.ease.out(appear / 0.4);
        if (appear <= 0) return;
        const x = cx - rw / 2, y = H * 0.3 + i * (rh + gap) + (1 - a) * 20, ar = rh * 0.34, pad = rh * 0.25;
        ctx.save(); ctx.globalAlpha *= a;
        ui.panel(x, y, rw, rh, { r: rh * 0.3 });
        ui.avatar(p, x + pad + ar, y + rh / 2, ar);
        ui.text(p.name, x + pad * 2 + ar * 2, y + rh / 2, 'heading', { align: 'left', size: rh * 0.36, maxW: rw * 0.45 });
        const d = roundPts.get(p.id) || 0;
        if (d) ui.text(`+${d}`, x + rw * 0.68, y + rh / 2, 'hand', { size: rh * 0.5, color: COLORS.dim });
        ui.text(String(P(p).score), x + rw - pad, y + rh / 2, 'title', { align: 'right', size: rh * 0.5, weight: 800, color: ui.deep(p.color) });
        ctx.restore();
      });
    }

    return {
      get phase() { return phase; },
      get fact() { return fact; },
      get choices() { return choices; },
      get round() { return round; },
      get plan() { return plan; },
      asked, answers, lies, picks,
      advance,
      onInput,

      onJoin(p) { if (roster.includes(p.id)) api.card(p.id, cardFor(p)); },
      onLeave(p) {
        if (!roster.includes(p.id)) return;
        roster = roster.filter(id => id !== p.id);
        lies.delete(p.id); picks.delete(p.id); refused.delete(p.id);
        if (phase === 'lobby' || phase === 'final') return;
        if (inGame().length < MIN_PLAYERS) return toLobby(`${p.name} left. Not enough players.`);
        if (phase === 'intake' && inGame().every(q => answers.has(q.id))) startRounds();
        else if (phase === 'write' && players().every(q => lies.has(q.id))) startChoose();
        else if (phase === 'choose' && players().every(q => picks.has(q.id))) startReveal();
      },

      update(dt, t) {
        if (phaseLen && t - phaseT >= phaseLen) advance();
        if ((phase === 'intake' || phase === 'write' || phase === 'choose') && phaseLen - (t - phaseT) < 5.2 && Math.floor(t) !== lastTick) { lastTick = Math.floor(t); play.tick(); }
        if (phase === 'final') api.musicLevel(t - phaseT < 6 ? 0.3 : 1); // the soundtrack steps back for the fanfare
        if (phase === 'reveal') {
          const i = order[step], n = pickersOf(i).length, el = t - stepT;
          if (!stepDone && el >= stampAt(n)) {
            stepDone = true; scoreStep(i); play.stamp();
            if (choices[i].kind === 'truth') play.truth(); else if (n) play.fooled();
          }
          if (el >= (choices[i].kind === 'truth' ? STEP.truth : STEP.lie) + n * 0.18) nextStep();
        }
        if (phase !== 'lobby' && phase !== 'final' && t - lastSync > 1.5) syncCards();
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, cx = W / 2, el = t - phaseT;
        page();

        if (phase === 'lobby') {
          const n = [...api.players.values()].filter(isPhone).length;
          const pulse = ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
          // the cast, gathered round as if someone just started a story
          const mh = clamp(H * 0.21, 120, 250), top = Math.max(ui.gutter * 0.6, H * 0.04);
          if (CAST.every(ui.ready)) {
            const ws = CAST.map(img => mh * img.naturalWidth / img.naturalHeight), overlap = mh * 0.06;
            let x = ui.safe.cx - (ws.reduce((a, b) => a + b, 0) - overlap * (ws.length - 1)) / 2;
            CAST.forEach((img, i) => {
              const k = ui.ease.out((el - i * 0.1) / 0.6), bob = ui.reducedMotion ? 0 : Math.sin(t * 1.5 + i * 1.7) * mh * 0.015;
              ui.sprite(img, x + ws[i] / 2, top + mh / 2 + bob + (1 - k) * 30, ws[i], { alpha: k, rot: (i - (CAST.length - 1) / 2) * 0.03 });
              x += ws[i] - overlap;
            });
          }
          const box = ui.lobby({
            y: top + mh + ui.gutter * 0.6, title: 'Tall Tales', accent: A(),
            tagline: 'Every fact is true, but one word is missing, and some facts are about you. Write a fake answer that fools your friends, then spot the real one.',
            status: n >= MIN_PLAYERS ? `${n} players ready · press START on a phone` : `${n} of ${MIN_PLAYERS} phones joined · scan the QR code`,
            statusColor: n >= MIN_PLAYERS ? COLORS.fg : COLORS.dim, statusAlpha: n >= MIN_PLAYERS ? pulse : 1,
          });
          ui.hints([['Space', 'Start · skip a timer'], ['Esc', 'Menu']], { x: ui.safe.cx, y: box.y + box.h + ui.gutter * 0.5 });
          ui.playerStrip([...api.players.values()].filter(isPhone), { leader: false });
          return;
        }
        if (phase === 'final') {
          const rows = inGame().map(p => ({ p, score: P(p).score, stat: `found the truth ${P(p).truths}× · fooled ${P(p).fooled} ${P(p).fooled === 1 ? 'friend' : 'friends'}` }));
          ui.results(rows, el, { title: 'Final scores', accent: A(), empty: 'Nobody scored. Rematch?' });
          if (el > 2) ui.hints([['PLAY AGAIN', 'on a phone'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 2) / 0.4) });
          return;
        }

        if (phase === 'intake') {
          ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 10 });
          const k = ui.ease.out(el / 0.5);
          ui.text('About you', cx, H * 0.26, 'display', { color: A(), alpha: k, size: ui.type('display') * 1.2 });
          ui.text('Everyone has a question about themselves on their phone.', cx, H * 0.26 + ui.type('display') * 1.1, 'heading', { alpha: k, shadow: true, wrap: true, maxW: W * 0.8 });
          ui.text('Answer truthfully. Later, the others will try to fake your answer.', cx, H * 0.26 + ui.type('display') * 1.1 + ui.type('heading') * 1.4, 'body', { color: COLORS.dim, alpha: k, shadow: true });
          strip({ badge: p => answers.has(p.id), dim: p => !answers.has(p.id) });
          return;
        }

        header();
        const who = subject() && api.players.get(subject());
        if (phase === 'intro') {
          const k = ui.ease.out(el / 0.5), title = kind() === 'final' ? 'The Tallest Tale' : `Round ${round}`;
          ui.text(title, cx, H * 0.2, 'display', { color: A(), alpha: k, size: ui.type('display') * 1.2 });
          const sub = kind() === 'final' ? 'Two facts, one lie that fits both. Double points!' : who ? `This one is all about ${who.name}` : '';
          if (sub) ui.text(sub, cx, H * 0.2 + ui.type('display') * 0.85, 'hand', { color: COLORS.dim, alpha: k });
          ctx.save(); ctx.globalAlpha = k;
          let y = H * 0.34 + (1 - k) * 20;
          for (const f of blanks()) y += factCard(y, { fact: f, role: blanks().length > 1 ? 'heading' : 'title' }).h + ui.gutter * 0.5;
          ctx.restore();
          strip();
        } else if (phase === 'write') {
          ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 10 });
          let y = clamp(H * 0.16, 90, 170);
          for (const f of blanks()) y += factCard(y, { fact: f, role: blanks().length > 1 ? 'heading' : 'title' }).h + ui.gutter * 0.4;
          const line = kind() === 'final' ? 'Write ONE fake answer that fits both blanks' : who ? `Write a fake answer about ${who.name}` : 'Write a fake answer on your phone';
          ui.text(line, cx, y + clamp(H * 0.06, 30, 70), 'heading', { color: A(), shadow: true });
          ui.text(who ? `${who.name} sits this one out.` : 'One that sounds true enough to fool everyone else.', cx, y + clamp(H * 0.06, 30, 70) + ui.type('heading') * 1.2, 'body', { color: COLORS.dim, shadow: true });
          strip({ badge: p => lies.has(p.id), dim: p => p.id !== subject() && !lies.has(p.id) });
        } else if (phase === 'choose') {
          ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 8 });
          const f = factCard(clamp(H * 0.13, 70, 150), { role: 'heading' });
          ui.text('Which one is true? Pick it on your phone.', cx, f.y + f.h + clamp(H * 0.05, 28, 56), 'label', { color: A(), shadow: true });
          const s = strip({ badge: p => picks.has(p.id), dim: p => p.id !== subject() && !picks.has(p.id) });
          answerGrid(f.y + f.h + clamp(H * 0.09, 52, 100), (s?.y ?? H) - ui.gutter * 0.5);
        } else if (phase === 'reveal') {
          drawStep(t);
          strip();
        } else if (phase === 'scores') {
          drawScores(el);
          ui.hints([['Space', isLast() ? 'Final scores' : 'Next round']], { alpha: ui.ease.out((el - 1) / 0.4) });
        }
      },

      destroy() { api.showJoin(false); for (const id of roster) api.card(id, null); },
    };
  },
};
