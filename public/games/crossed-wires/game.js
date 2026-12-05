// Crossed Wires: a party game for 3-8 phones about one slightly different question.
// Every round each phone gets the same question, except one player's, which is a little different. Nobody is
// told who that is, not even the player with the odd question: they answer honestly like everyone else.
// The answers go up on the laptop with names, the room talks it over (without reading questions out), and
// everyone votes for whose wires look crossed, or taps IT WAS ME! if they suspect it was them. Then the laptop
// unmasks both questions. 5 rounds; the last counts double.
// The host moderates with the laptop's mouse: clicking an answer hides it (click again to bring it back). If the
// odd one's answer is hidden, the round doesn't count.
// Platform features used: private per-phone cards (api.card), text entry (config.entry), choice buttons, per-phase layouts.

import { PAIRS } from './prompts.js';
import { drawSaved, shuffle } from '../../console/deck.js';
import { mask, tidy } from '../../console/words.js';
import { MAX_ANSWER, ROUNDS, ME, PTS, pickOdd, scoreRound } from './rules.js';

const MIN_PLAYERS = 3;
const T = { intro: 4, write: 50, revealStep: 1.1, revealHold: 1.6, discuss: 60, vote: 25, stampAt: 2.4, unmask: 9, scores: 6 };
const DECKS = 'crossed-wires.decks'; // question pairs are dealt like a deck, saved in localStorage

export default {
  config: {
    title: 'Crossed Wires',
    hint: 'Same question for everyone. Almost. 3-8 phones.',
    inputs: [],
    buttons: [{ id: 'start', label: 'START' }],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    let phase = 'lobby', phaseT = api.now(), phaseLen = 0;
    // seats: everyone who started this game, so a phone the server dropped can come back. stats: per player id,
    // so a returning phone (a new player object) keeps its score. turns: odd turns per id. played: every round.
    let roster = [], seats = new Set(), stats = new Map(), turns = new Map(), round = 0, played = [];
    // the round: {pair, odd, ids, names, answers: Map id -> text as typed (tidied), hidden: Set, order, shown,
    // votes: Map id -> accused id | ME, ready: Set, res, scored: ids paid at the stamp, paid: Map, mult, stamped, gone}
    let cur = null, revealAt = 0;
    let lastSync = 0, lastTick = 0;
    let pointer = null, hits = []; // the host's mouse, and the answer cards drawn this frame that a click can hide

    const isPhone = p => p && !String(p.id).startsWith('local');
    const inGame = () => roster.map(id => api.players.get(id)).filter(Boolean);
    const statsOf = id => { if (!stats.has(id)) stats.set(id, { score: 0 }); return stats.get(id); };
    const addScore = (id, n) => { if (!n) return; statsOf(id).score += n; if (api.players.has(id)) api.score(id, statsOf(id).score); };
    const nameOf = id => api.players.get(id)?.name ?? cur?.names.get(id) ?? '?';
    const isFinal = () => round >= ROUNDS;
    const roundLabel = () => isFinal() ? 'Final round · double points' : `Round ${round} of ${ROUNDS}`;
    const question = id => (id === cur.odd ? cur.pair.odd : cur.pair.q);
    const answerOf = id => (cur.hidden.has(id) ? '' : cur.answers.get(id) || '');
    const oddAnswered = () => !!answerOf(cur.odd);
    const idle = () => phase === 'lobby' || phase === 'final';
    // the players dealt into this round who are in the room. Someone who comes back mid-round but was not
    // dealt in (they left before it started) sits it out: no question, no answer, no vote, and nobody waits for them.
    const inRound = () => roster.filter(id => cur.ids.includes(id));
    const dealtIn = id => !!cur && cur.ids.includes(id);
    // the answer cards: everyone dealt in who is still here, plus anyone who answered and then dropped out
    const answerIds = () => cur.ids.filter(id => roster.includes(id) || cur.answers.has(id));
    api.showJoin(true);

    // ---------- sound ----------
    // The console's shared paper-and-pencil foley plus the game's own telephone bell, receiver clunk, cord boing
    // and fanfare, each with a synth fallback. The soundtrack steps right back while the room argues.
    api.music('sound/music.mp3');
    const MUSIC_LEVEL = { intro: 0.7, write: 0.45, reveal: 0.55, discuss: 0.3, vote: 0.4, unmask: 0.6, scores: 0.7 }; // final: ducked in update()
    const snd = {
      deal: api.sound('/console/sound/deal.mp3'),
      pencil: api.sound('/console/sound/check.mp3'),
      tick: api.sound('/console/sound/clock.mp3'),
      stamp: api.sound('/console/sound/stamp.mp3'),
      go: api.sound('/console/sound/go.mp3'),
      unmask: api.sound('sound/unmask.mp3'),
      caught: api.sound('sound/caught.mp3'),
      escaped: api.sound('sound/escaped.mp3'),
      final: api.sound('sound/final.mp3'),
    };
    const play = {
      deal: () => snd.deal.play({ vol: 0.8 }) || (audio.tone(440, 0.15, 'triangle', 0.2), audio.tone(660, 0.2, 'triangle', 0.2, null, 0.12)),
      go: () => snd.go.play({ vol: 0.6 }) || audio.tone(880, 0.25, 'square', 0.12),
      pencil: (k = 0) => snd.pencil.play({ vol: 0.5, rate: 1 + k * 0.06 }) || audio.tone(600 + k * 60, 0.06, 'sine', 0.12),
      tick: () => snd.tick.play({ vol: 0.7 }) || audio.tone(1000, 0.06, 'square', 0.1),
      stamp: () => snd.stamp.play({ vol: 0.9 }) || audio.noise(0.12, 0.5, 'lowpass', 400),
      unmask: () => snd.unmask.play({ vol: 0.55 }) || (audio.tone(1250, 0.5, 'square', 0.06), audio.tone(1320, 0.5, 'square', 0.06)),
      caught: () => snd.caught.play({ vol: 0.9 }) || audio.chord(523, [0, 4, 7], 0.08, 0.14, 0.1),
      escaped: () => snd.escaped.play({ vol: 0.8 }) || audio.tone(300, 0.5, 'triangle', 0.16, 600),
      void: () => audio.tone(420, 0.4, 'triangle', 0.15, 200, 0.1),
      final: () => snd.final.play({ vol: 0.9 }) || audio.chord(392, [0, 4, 7, 12], 0.1, 0.18),
    };

    // ---------- phones ----------
    function cardFor(p) {
      const me = p.id;
      if (cur && !dealtIn(me) && !idle() && phase !== 'scores') return { title: 'Welcome back', text: 'You\'re in from the next round.', sub: 'Watch the laptop.', wait: true };
      if (phase === 'intro') return { title: roundLabel(), text: 'Your question is on its way.', sub: 'Answer it honestly. One of you has a slightly different one.', wait: true };
      if (phase === 'write') {
        const a = cur.answers.get(me);
        return { title: 'Your question', text: question(me), sub: a ? `Sent: "${mask(a)}". Send again to change it.` : 'Answer honestly. Short is fine.' };
      }
      if (phase === 'reveal') return { title: 'Look at the laptop', text: question(me), sub: 'The answers are going up.', wait: true };
      if (phase === 'discuss') {
        if (cur.ready.has(me)) return { title: 'Ready', text: question(me), sub: 'Waiting for the others. Keep talking!', wait: true };
        return { title: 'Your question', text: question(me), sub: 'Don\'t read it out. Explain your answer and quiz the others.' };
      }
      if (phase === 'vote') {
        const v = cur.votes.get(me);
        return { title: 'Whose question was different?', text: question(me), sub: v ? `You picked ${v === ME ? 'yourself' : nameOf(v)}. Tap again to change.` : 'Think it was you? Tap IT WAS ME!' };
      }
      if (phase === 'unmask') {
        if (!cur.stamped) return { title: 'The unmask', text: 'Look at the laptop.', wait: true };
        const pts = cur.paid.get(me) || 0;
        const text = me === cur.odd ? `Everyone else: ${cur.pair.q}\nYou: ${cur.pair.odd}` : `You: ${cur.pair.q}\n${nameOf(cur.odd)}: ${cur.pair.odd}`;
        return { title: me === cur.odd ? 'Your wires were crossed!' : 'You had the main question', text, sub: pts ? `+${pts} this round` : 'No points this round', wait: true };
      }
      if (phase === 'scores') return { title: 'Scores', text: `Your score: ${statsOf(me).score}`, wait: true };
      return null;
    }
    // Cards are re-sent every 1.5 s so a phone that reconnects (or just got a new layout) gets its card back.
    function syncCards() { lastSync = api.now(); for (const p of inGame()) api.card(p.id, cardFor(p)); }
    function layout(patch) { api.setConfig({ buttons: [], inputs: [], choice: false, stack: false, entry: null, ...patch }); syncCards(); }

    // ---------- flow ----------
    function go(next, len = 0) { phase = next; phaseT = api.now(); phaseLen = len; api.musicLevel(MUSIC_LEVEL[next] ?? 1); }

    function startGame() {
      roster = [...api.players.values()].filter(isPhone).map(p => p.id);
      if (roster.length < MIN_PLAYERS) { api.toast(`Crossed Wires needs at least ${MIN_PLAYERS} phones`, COLORS.warn); return; }
      seats = new Set(roster); stats = new Map(); turns = new Map(); played = []; round = 0;
      for (const id of roster) api.score(id, 0);
      api.showJoin(false);
      startRound();
    }

    function dealPair() {
      const used = new Set(played.map(r => r.pair.id));
      let id = drawSaved(DECKS, 'pairs', PAIRS.map(p => p.id));
      // the deck can reshuffle mid-game: draw on until a pair this game hasn't used turns up
      for (let k = 0; k < PAIRS.length && used.has(id); k++) id = drawSaved(DECKS, 'pairs', PAIRS.map(p => p.id));
      return PAIRS.find(p => p.id === id);
    }

    function startRound() {
      round++;
      const odd = pickOdd(roster, turns);
      turns.set(odd, (turns.get(odd) || 0) + 1);
      cur = { pair: dealPair(), odd, ids: [...roster], names: new Map(inGame().map(p => [p.id, p.name])), answers: new Map(), hidden: new Set(),
        order: [], shown: 0, votes: new Map(), ready: new Set(), res: null, scored: [], paid: new Map(), mult: isFinal() ? 2 : 1, stamped: false, gone: false };
      played.push(cur);
      go('intro', T.intro);
      layout({ title: 'Crossed Wires', hint: 'Get ready.' });
      play.deal();
    }

    function startWrite() {
      go('write', T.write);
      layout({ title: 'Answer', hint: 'Answer the question on your card.', entry: { placeholder: 'Your answer', max: MAX_ANSWER, label: 'Send' } });
      play.go();
    }

    // The answers go up one at a time, in a shuffled order. If the odd one sent nothing there is nothing to
    // find, so the round goes straight to the unmask.
    function startReveal() {
      if (!oddAnswered()) return startUnmask();
      cur.order = shuffle(answerIds());
      cur.shown = 0; revealAt = api.now();
      go('reveal');
      layout({ title: 'The answers', hint: 'Watch the laptop.' });
    }

    function startDiscuss() {
      cur.shown = cur.order.length;
      // a bigger room needs longer to argue: 10 s more per player over four (READY TO VOTE still ends it early)
      go('discuss', T.discuss + 10 * Math.max(0, cur.ids.length - 4));
      layout({ title: 'Talk it over', hint: 'Don\'t read your question out. Tap READY to vote early.', buttons: [{ id: 'ready', label: 'READY TO VOTE' }] });
      play.go();
    }

    function startVote() {
      go('vote', T.vote);
      layout({
        // one name per row for a small group; past four, two columns so the list fits on the phone without scrolling
        title: 'Vote', hint: '', choice: true, stack: cur.ids.length <= 4,
        // everyone dealt in, even a phone that just dropped: it may be back by the unmask
        buttons: [...cur.ids.map(id => ({ id: 'v:' + id, label: nameOf(id) })), { id: 'claim', label: 'IT WAS ME!' }],
      });
      play.deal();
    }

    function startUnmask() {
      if (!cur.order.length) cur.order = answerIds();
      go('unmask', T.unmask);
      layout({ title: 'The unmask', hint: 'Watch the laptop.' });
      play.unmask();
    }

    // Scores the round, or re-scores it after the host hides or shows an answer: only the difference is paid.
    // Who scores is fixed when the stamp lands, so a re-score also reaches a player who has left since.
    function settle() {
      cur.res = scoreRound({ ids: cur.scored, odd: cur.odd, answered: oddAnswered(), votes: cur.votes, mult: cur.mult });
      for (const [id, n] of cur.res.pts) { addScore(id, n - (cur.paid.get(id) || 0)); cur.paid.set(id, n); }
    }

    // The moment the stamp lands on the odd one: points are paid and the phones learn the truth.
    function stampNow() {
      cur.stamped = true;
      // the odd one is gone: the round doesn't count, and neither does their turn
      cur.gone = !roster.includes(cur.odd);
      if (cur.gone) turns.set(cur.odd, Math.max(0, (turns.get(cur.odd) || 1) - 1));
      cur.scored = inRound();
      settle();
      for (const p of inGame()) {
        const n = cur.paid.get(p.id) || 0;
        api.feedback(p.id, n ? `+${n}` : cur.res.kind === 'void' ? 'Round void' : 'No points', n ? 'good' : 'info');
      }
      syncCards();
      play.stamp();
      if (cur.res.kind === 'caught') play.caught(); else if (cur.res.kind === 'escaped') play.escaped(); else play.void();
    }

    function startScores() {
      if (isFinal()) return finish();
      go('scores', T.scores);
      layout({ title: 'Scores', hint: 'Look at the laptop.' });
    }

    function finish() {
      go('final');
      layout({ title: 'Game over', hint: 'Scores are on the laptop.', buttons: [{ id: 'start', label: 'PLAY AGAIN' }] });
      for (const p of inGame()) api.card(p.id, { title: 'Game over', text: `Your score: ${statsOf(p.id).score}` });
      play.final();
    }

    function toLobby(why) {
      if (why) api.toast(why, COLORS.warn);
      for (const id of roster) api.card(id, null); // the question cards are secret: clear them
      roster = []; cur = null; go('lobby');
      layout({ title: 'Crossed Wires', hint: `Need at least ${MIN_PLAYERS} players. Press START when ready.`, buttons: [{ id: 'start', label: 'START' }] });
      api.showJoin(true);
    }

    // Moves the game on when a timed phase ends, or when the host presses Space on the laptop.
    function advance() {
      if (phase === 'intro') startWrite();
      else if (phase === 'write') startReveal();
      else if (phase === 'reveal') startDiscuss();
      else if (phase === 'discuss') startVote();
      else if (phase === 'vote') startUnmask();
      else if (phase === 'unmask') { if (!cur.stamped) stampNow(); else startScores(); }
      else if (phase === 'scores') startRound();
    }

    const allWritten = () => inRound().every(id => cur.answers.has(id));
    const allReady = () => inRound().every(id => cur.ready.has(id));
    const allVoted = () => inRound().every(id => cur.votes.has(id));

    // The host clicked an answer card: hide it, or bring it back. Hiding the odd one's answer voids the round,
    // but the round still plays out to the unmask: ending it there and then would tell the room whose answer
    // was the odd one, and carrying on after any other hide would tell them whose wasn't.
    function toggleHide(hit) {
      if (!['reveal', 'discuss', 'vote', 'unmask'].includes(phase) || !cur.answers.get(hit.id)) return;
      const on = !cur.hidden.has(hit.id);
      if (on) cur.hidden.add(hit.id); else cur.hidden.delete(hit.id);
      api.toast(on ? 'Answer hidden' : 'Answer shown');
      play.stamp();
      if (phase === 'unmask' && cur.stamped) { settle(); syncCards(); }
    }

    // ---------- input ----------
    function onInput(p, m) {
      const press = m.t === 'button' && m.down;
      if (!isPhone(p)) { // laptop = host
        if (m.t === 'aim') pointer = { x: (m.x + 1) / 2 * api.W, y: (m.y + 1) / 2 * api.H };
        else if (m.t === 'swing') { const hit = ui.hit(hits, pointer); if (hit) toggleHide(hit); }
        else if (press && idle()) startGame(); else if (press) advance();
        return;
      }
      if (press && m.button === 'start' && idle()) return startGame();
      if (!roster.includes(p.id) || !dealtIn(p.id)) return; // joined mid-game, or back mid-round: plays from the next one

      if (phase === 'write' && m.t === 'text') {
        const text = tidy(m.text, MAX_ANSWER);
        if (!text) return api.feedback(p.id, 'Type an answer first', 'bad');
        const again = cur.answers.has(p.id);
        cur.answers.set(p.id, text);
        api.feedback(p.id, again ? 'Changed' : 'Sent', 'info'); api.card(p.id, cardFor(p));
        play.pencil(cur.answers.size);
        if (allWritten()) startReveal();
      } else if (phase === 'discuss' && press && m.button === 'ready') {
        cur.ready.add(p.id); api.card(p.id, cardFor(p));
        play.pencil(cur.ready.size);
        if (allReady()) startVote();
      } else if (phase === 'vote' && press && (m.button === 'claim' || m.button?.startsWith('v:'))) {
        let target = m.button === 'claim' ? ME : m.button.slice(2);
        if (target === p.id) target = ME; // tapping your own name is the same as IT WAS ME!
        if (target !== ME && !cur.ids.includes(target)) return; // anyone dealt into the round, even if their phone just dropped
        cur.votes.set(p.id, target);
        api.feedback(p.id, target === ME ? 'It was you?' : `You picked ${nameOf(target)}`, 'good'); api.card(p.id, cardFor(p));
        play.pencil(cur.votes.size);
        if (allVoted()) startUnmask();
      }
    }

    // ---------- drawing ----------
    // A telephone exchange in pencil: answer cards on a plain page in the game's accent. Player colors only ever
    // mean "this player"; the odd one is shown with an ink ring, a stamp and their question in the accent.
    const accent = () => api.accent;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const art = { bg: api.image('bg.webp') };
    const CAST = (ui.DRAWN_COLORS || ui.PLAYER_COLORS.slice(0, 4)).map(c => ui.castImage(c, 'bust')); // seats with a drawn character

    function page() {
      const W = api.W, H = api.H;
      ui.paper(0, 0, W, H);
      if (ui.cover(art.bg, 0, 0, W, H, { alpha: 0.55 })) return;
      // no background yet: two crossed wires on the paper
      ctx.save(); ctx.globalAlpha = 0.16; ctx.strokeStyle = accent(); ctx.lineWidth = 4;
      for (const s of [1, -1]) { ctx.beginPath(); ctx.moveTo(W / 2 - s * W * 0.5, H * 0.1); ctx.bezierCurveTo(W * 0.4, H * 0.9, W * 0.6, H * 0.1, W / 2 + s * W * 0.5, H * 0.9); ctx.stroke(); }
      ctx.restore();
    }

    function header() {
      const label = roundLabel(), g = ui.gutter, bar = clamp(api.H * 0.07, 48, 76), h = clamp(api.H * 0.055, 40, 60), w = ui.measure(label.toUpperCase(), 'caption') + h;
      ui.panel(g, g * 0.6 + (bar - h) / 2, w, h, { r: h / 2 });
      ui.text(label, g + w / 2, g * 0.6 + bar / 2, 'caption', { color: isFinal() ? accent() : COLORS.dim });
    }

    function strip(o = {}) { ui.playerStrip(inGame(), { score: p => statsOf(p.id).score, ...o }); }

    // The answer cards, each with its author. In the unmask the voters' avatars drop onto the card they accused,
    // the odd one's card gets a ring, a stamp and their question, and everyone's points show underneath.
    function drawAnswers(el, top) {
      const W = api.W, H = api.H, ids = cur.order, n = ids.length;
      if (!n) return;
      // at most two rows: 3 in a row, 4 as 2+2, 5-6 as 3+3, 7-8 as 4+4
      const cols = n <= 3 ? n : n === 4 ? 2 : Math.ceil(n / 2), rows = Math.ceil(n / cols), narrow = n > 4, unmask = phase === 'unmask', sinceStamp = el - T.stampAt;
      // in the unmask the rows sit further apart: points go under each card, voters' avatars drop onto the next
      const gap = clamp(W * 0.025, 18, 40), rowGap = unmask && rows > 1 ? clamp(H * 0.09, 56, 96) : gap, bottom = H - clamp(H * 0.17, 100, 160);
      const w = Math.min((W * 0.88 - gap * (cols - 1)) / cols, cols === 2 ? 640 : 520), last = n - (rows - 1) * cols;
      const h = Math.min((bottom - top - rowGap * (rows - 1)) / rows, 250), ar = clamp(h * 0.13, 16, 30);
      const x0 = W / 2 - (cols * w + (cols - 1) * gap) / 2;
      ids.forEach((id, i) => {
        // a short last row (5 or 7 answers) sits centred under the full one
        const row = Math.floor(i / cols), shift = row === rows - 1 ? (cols - last) * (w + gap) / 2 : 0;
        const x = x0 + shift + (i % cols) * (w + gap), y = top + Math.floor(i / cols) * (h + rowGap), cx = x + w / 2;
        const up = phase !== 'reveal' || i < cur.shown, k = phase === 'reveal' ? ui.ease.back((api.now() - revealAt + (i < cur.shown - 1 ? 9 : 0)) / 0.4) : 1;
        if (!up) { ctx.save(); ctx.globalAlpha = 0.35; ui.panel(x, y, w, h, { r: h * 0.12 }); ctx.restore(); return; }
        const odd = unmask && id === cur.odd && sinceStamp > 0, a = answerOf(id);
        if (cur.answers.get(id)) hits.push({ id, x, y, w, h });
        ctx.save(); ctx.translate(cx, y + h / 2); ctx.scale(0.85 + 0.15 * clamp(k, 0, 1), 0.85 + 0.15 * clamp(k, 0, 1)); ctx.globalAlpha = clamp(k, 0, 1);
        ui.panel(-w / 2, -h / 2, w, h, { r: h * 0.12, ring: odd ? COLORS.ink : null, ringW: 5 });
        const who = api.players.get(id);
        if (who) ui.avatar(who, -w / 2 + ar * 1.4, -h / 2 + ar * 1.4, ar);
        ui.text(nameOf(id), -w / 2 + ar * 2.8, -h / 2 + ar * 1.4, 'heading', { align: 'left', size: Math.min(ui.type('heading'), ar * 1.1), color: who ? ui.deep(who.color) : COLORS.dim, maxW: w - ar * 4 });
        const text = a || (cur.hidden.has(id) ? 'Hidden by the host' : 'No answer'), big = Math.min(ui.type('title'), h * 0.2);
        const ty = odd ? -h * 0.02 : h * 0.08, fit = ui.lines(mask(text), 'title', w - 50, { size: big }) > 2 ? big * 0.75 : big;
        ui.text(a ? mask(a) : text, 0, ty, 'title', { size: fit, wrap: true, maxW: w - 50, lh: 1.1, color: a ? COLORS.fg : COLORS.dim });
        if (odd) {
          // a narrow card (5+ answers) wraps their question onto two lines at the bottom
          const q = `Their question: ${cur.pair.odd}`, two = narrow && ui.lines(q, 'caption', w - 30, { upper: false }) > 1, cs = ui.type('caption');
          ui.text(q, 0, h / 2 - ar * 1.1 - (two ? cs * 0.6 : 0), 'caption', { upper: false, color: accent(), maxW: w - 30, wrap: two, lh: 1.15, alpha: clamp(sinceStamp / 0.4, 0, 1) });
        }
        ctx.restore();
        if (!unmask) return;
        // the voters' avatars drop in on top of the card they accused; a self-claim shows under the claimer's card
        const vs = [...cur.votes].filter(([v, t]) => t === id && v !== id).map(([v]) => api.players.get(v)).filter(Boolean);
        const step = Math.min(ar * 2.3, (w - ar * 2) / Math.max(1, vs.length - 1)); // a crowd of accusers overlaps to stay on the card
        vs.forEach((v, j) => {
          const t = el - 0.6 - j * 0.2; if (t <= 0) return;
          ui.avatar(v, cx + (j - (vs.length - 1) / 2) * step, y - ar * 0.3 - (1 - ui.ease.back(t / 0.35)) * 14, ar * 0.8);
        });
        const claimed = cur.votes.get(id) === ME;
        const below = y + h + clamp(H * 0.022, 12, 22);
        if (sinceStamp > 0.6) {
          const pts = cur.paid.get(id) || 0;
          ui.text(`${claimed ? '"It was me!"  ' : ''}${pts ? `+${pts}` : ''}`, cx, below, 'hand', { size: ui.type('heading'), color: pts ? COLORS.fg : COLORS.dim, alpha: clamp((sinceStamp - 0.6) / 0.3, 0, 1) });
        } else if (claimed && el > 0.8) ui.text('"It was me!"', cx, below, 'hand', { size: ui.type('heading'), color: COLORS.dim });
        // on a wide card the stamp sits top right; on a narrow one that is where the accusers' avatars are, so it lands across the answer
        if (odd && cur.res) ui.stamp(cur.res.kind === 'void' ? 'VOID' : cur.res.kind === 'caught' ? 'CAUGHT' : 'GOT AWAY', narrow ? cx : cx + w * 0.3, narrow ? y + h * 0.5 : y + h * 0.08, sinceStamp / 0.3,
          { solid: cur.res.kind === 'caught', accent: accent(), h: narrow ? Math.min(clamp(H * 0.065, 42, 74), h * 0.34) : clamp(H * 0.065, 42, 74) });
      });
    }

    function drawUnmaskNote(el) {
      const W = api.W, H = api.H, sinceStamp = el - T.stampAt;
      if (sinceStamp <= 0 || !cur.res) return;
      const note = cur.gone ? `${nameOf(cur.odd)} had the odd question and left. This round doesn't count.`
        : cur.res.kind === 'void' ? `${nameOf(cur.odd)} had the odd question: "${cur.pair.odd}". With no answer to go on, nobody scores.`
        : null;
      if (note) ui.text(note, W / 2, H - clamp(H * 0.2, 110, 180), 'heading', { color: COLORS.dim, wrap: true, maxW: W * 0.8, alpha: clamp(sinceStamp / 0.4, 0, 1) });
    }

    function drawScores(el) {
      const W = api.W, H = api.H, cx = W / 2, t0 = ui.ease.out(el / 0.5);
      ui.text(`After round ${round}`, cx, H * 0.15, 'display', { color: accent(), alpha: t0 });
      const tease = round + 1 >= ROUNDS ? 'Next: the final round. Double points!' : `Next: round ${round + 1} of ${ROUNDS}`;
      ui.text(tease, cx, H * 0.15 + ui.type('display') * 0.8, 'hand', { color: COLORS.dim, alpha: t0 });
      const rows = inGame().sort((a, b) => statsOf(b.id).score - statsOf(a.id).score);
      // rows shrink so a full room (8) fits between the title and the bottom hint
      const fit = (H * 0.6) / (rows.length + 0.25 * Math.max(0, rows.length - 1));
      const rw = clamp(W * 0.46, 520, 900), rh = Math.min(clamp(H * 0.09, 60, 100), Math.max(36, fit)), gap = rh * 0.25;
      rows.forEach((p, i) => {
        const appear = el - 0.3 - i * 0.12, a = ui.ease.out(appear / 0.4);
        if (appear <= 0) return;
        const x = cx - rw / 2, y = H * 0.3 + i * (rh + gap) + (1 - a) * 20, ar = rh * 0.34, pad = rh * 0.25;
        ctx.save(); ctx.globalAlpha *= a;
        ui.panel(x, y, rw, rh, { r: rh * 0.3 });
        ui.avatar(p, x + pad + ar, y + rh / 2, ar);
        ui.text(p.name, x + pad * 2 + ar * 2, y + rh / 2, 'heading', { align: 'left', size: rh * 0.36, maxW: rw * 0.45 });
        const d = cur.paid.get(p.id) || 0;
        if (d) ui.text(`+${d}`, x + rw * 0.68, y + rh / 2, 'hand', { size: rh * 0.5, color: COLORS.dim });
        ui.text(String(statsOf(p.id).score), x + rw - pad, y + rh / 2, 'title', { align: 'right', size: rh * 0.5, weight: 800, color: ui.deep(p.color) });
        ctx.restore();
      });
    }

    // Per player, over the whole game: how often they spotted the odd one, and how their own odd turns went.
    function statLine(id) {
      const done = played.filter(r => r.res && r.res.kind !== 'void');
      const caught = done.filter(r => r.res.catchers.includes(id)).length, mine = done.filter(r => r.odd === id);
      const away = mine.filter(r => r.res.kind === 'escaped').length;
      return `spotted it ${caught}× · ${mine.length ? `got away ${away} of ${mine.length}` : 'never the odd one'}`;
    }

    return {
      get phase() { return phase; },
      get round() { return round; },
      get cur() { return cur; },
      get hits() { return hits; },
      get turns() { return turns; },
      scoreOf: id => stats.get(id)?.score ?? 0,
      advance,
      onInput,

      // A phone the server dropped comes back into its seat with its score; a new phone waits for the next game.
      onJoin(p) {
        if (!idle() && seats.has(p.id) && !roster.includes(p.id)) roster.push(p.id);
        if (roster.includes(p.id)) { api.score(p.id, statsOf(p.id).score); api.card(p.id, cardFor(p)); }
      },
      onLeave(p) {
        if (!roster.includes(p.id)) return;
        roster = roster.filter(id => id !== p.id);
        if (idle()) return;
        if (inGame().length < MIN_PLAYERS) return toLobby(`${p.name} left. Not enough players.`);
        // a vote still being cast is only for the people in the room. If the odd one is still gone when the
        // stamp lands, the round doesn't count (see stampNow); a phone that drops for a moment comes back in time.
        cur.votes.delete(p.id); cur.ready.delete(p.id);
        if (phase === 'write' && allWritten()) startReveal();
        else if (phase === 'discuss' && allReady()) startVote();
        else if (phase === 'vote' && allVoted()) startUnmask();
      },

      update(dt, t) {
        if (phaseLen && t - phaseT >= phaseLen) advance();
        if (['write', 'discuss', 'vote'].includes(phase) && phaseLen - (t - phaseT) < 5.2 && Math.floor(t) !== lastTick) { lastTick = Math.floor(t); play.tick(); }
        if (phase === 'reveal') {
          if (cur.shown < cur.order.length && t - revealAt >= (cur.shown ? T.revealStep : 0.6)) { cur.shown++; revealAt = t; play.pencil(cur.shown); }
          else if (cur.shown >= cur.order.length && t - revealAt >= T.revealHold) startDiscuss();
        }
        if (phase === 'unmask' && !cur.stamped && t - phaseT >= T.stampAt) stampNow();
        if (!idle() && t - lastSync > 1.5) syncCards();
        if (phase === 'final') api.musicLevel(t - phaseT < 6 ? 0.3 : 1); // the soundtrack steps back for the fanfare
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, cx = W / 2, el = t - phaseT;
        hits = [];
        page();

        if (phase === 'lobby') {
          const n = [...api.players.values()].filter(isPhone).length;
          const pulse = ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
          // the cast in a row, as if waiting on the line
          const mh = clamp(H * 0.21, 120, 250), top = Math.max(ui.gutter * 0.6, H * 0.04);
          if (CAST.every(ui.ready)) {
            const ws = CAST.map(img => mh * img.naturalWidth / img.naturalHeight), overlap = mh * 0.06;
            let x = ui.safe.cx - (ws.reduce((a, b) => a + b, 0) - overlap * (ws.length - 1)) / 2;
            CAST.forEach((img, i) => {
              const k = ui.ease.out((el - i * 0.1) / 0.6), bob = ui.reducedMotion ? 0 : Math.sin(t * 2 + i * 1.3) * mh * 0.02;
              ui.sprite(img, x + ws[i] / 2, top + mh / 2 + bob + (1 - k) * 30, ws[i], { alpha: k, rot: (i - 1.5) * 0.03 });
              x += ws[i] - overlap;
            });
          }
          const box = ui.lobby({
            y: top + mh + ui.gutter * 0.6, title: 'Crossed Wires', accent: accent(),
            tagline: 'Everyone gets the same question, except one player who gets a slightly different one. Nobody knows who, not even them. Compare answers and find the crossed wire.',
            status: n >= MIN_PLAYERS ? `${n} players ready · press START on a phone` : `${n} of ${MIN_PLAYERS} phones joined · scan the QR code`,
            statusColor: n >= MIN_PLAYERS ? COLORS.fg : COLORS.dim, statusAlpha: n >= MIN_PLAYERS ? pulse : 1,
          });
          ui.hints([['Space', 'Start · skip a timer'], ['Click', 'Hide an answer'], ['Esc', 'Menu']], { x: ui.safe.cx, y: box.y + box.h + ui.gutter * 0.5 });
          ui.playerStrip([...api.players.values()].filter(isPhone), { leader: false });
          return;
        }
        if (phase === 'final') {
          const rows = inGame().map(p => ({ p, score: statsOf(p.id).score, stat: statLine(p.id) }));
          ui.results(rows, el, { title: 'Final scores', accent: accent(), empty: 'Nobody scored. Rematch?' });
          if (el > 2) ui.hints([['PLAY AGAIN', 'on a phone'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 2) / 0.4) });
          return;
        }

        header();
        if (phase === 'intro') {
          const k = ui.ease.out(el / 0.5);
          ui.text(isFinal() ? 'Final round' : `Round ${round}`, cx, H * 0.36, 'display', { color: accent(), alpha: k, size: ui.type('display') * 1.3 });
          const sub = isFinal() ? 'Double points. Trust nobody, not even yourself.' : 'Same question for everyone. Almost.';
          ui.text(sub, cx, H * 0.36 + ui.type('display') * 1.1, 'hand', { color: COLORS.dim, alpha: k, size: ui.type('heading') * 1.2 });
          strip();
        } else if (phase === 'write') {
          ui.timer(phaseLen - el, phaseLen, { accent: accent(), warnAt: 10 });
          const k = ui.ease.out(el / 0.5);
          ui.text('Answer on your phone', cx, H * 0.34, 'display', { color: accent(), alpha: k });
          ui.text('One of you got a slightly different question. Nobody knows who, not even them.', cx, H * 0.34 + ui.type('display') * 1.1, 'hand', { color: COLORS.dim, alpha: k, size: ui.type('heading') * 1.2, wrap: true, maxW: W * 0.75 });
          strip({ badge: p => cur.answers.has(p.id), dim: p => !cur.answers.has(p.id) });
        } else if (phase === 'reveal' || phase === 'discuss' || phase === 'vote') {
          if (phase !== 'reveal') ui.timer(phaseLen - el, phaseLen, { accent: accent(), warnAt: 8 });
          const ty = clamp(H * 0.15, 80, 150);
          ui.text(phase === 'vote' ? 'Vote: whose question was different?' : 'Whose wires are crossed?', cx, ty, 'title', { color: accent() });
          ui.text(phase === 'discuss' ? 'Don\'t read your question out. Explain your answer, and quiz the others.' : phase === 'vote' ? 'Think it was you? Tap IT WAS ME!' : 'Here come the answers…',
            cx, ty + ui.type('title') * 0.95, 'hand', { color: COLORS.dim, size: ui.type('heading') });
          drawAnswers(el, ty + ui.type('title') * 2.1);
          ui.text('Click an answer to hide it', cx, H - clamp(H * 0.15, 90, 140), 'caption', { color: COLORS.dim });
          strip(phase === 'discuss' ? { badge: p => cur.ready.has(p.id) } : phase === 'vote' ? { badge: p => cur.votes.has(p.id), dim: p => !cur.votes.has(p.id) } : {});
        } else if (phase === 'unmask') {
          const f = ui.promptCard(cur.pair.q, clamp(H * 0.15, 84, 150), { role: 'heading', label: 'MOST OF YOU GOT' });
          drawAnswers(el, f.y + f.h + clamp(H * 0.06, 34, 64));
          drawUnmaskNote(el);
          strip();
        } else if (phase === 'scores') {
          drawScores(el);
          ui.hints([['Space', round + 1 >= ROUNDS ? 'Final round' : 'Next round']], { alpha: ui.ease.out((el - 1) / 0.4) });
        }
      },

      destroy() { api.showJoin(false); for (const id of roster) api.card(id, null); },
    };
  },
};
