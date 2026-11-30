// Wisecracks: a comedy writing game for 3-4 phones. There are no right answers.
// Each round every player gets two prompts on their phone and types the funniest answer they can. Every prompt
// went to two players, so the answers meet head to head on the laptop, unsigned, and everyone else votes for
// the one they like best. Votes score, the winner gets a bonus, and taking every vote is a clean sweep.
// Round 2 counts double. The game ends with the Hat Trick: one prompt for everyone, three answers each, and
// every player hands out three votes.
// The host moderates with the laptop's mouse: clicking an answer hides it (click again to bring it back). A hidden
// answer counts as no answer, so it scores nothing. Space, Z and X can't do this: in a vote they press the vote buttons.
// Platform features used: text entry on the phone (config.entry), stacked vote buttons (config.stack),
// private per-phone cards (api.card, with wait: true for the players sitting a vote out), per-phase layouts.

import { PROMPTS, TRICKS } from './prompts.js';
import { drawSaved, shuffle } from '../../console/deck.js';
import { MAX_ANSWER, MAX_TRICK, TRICK, PTS, tidy, mask, pairUp, scoreMatch, needsVote, tallyTrick, canTrickVote } from './rules.js';

const MIN_PLAYERS = 3;
const ROUNDS = 2; // head-to-head rounds before the Hat Trick
const T = { intro: 4, write: 90, vote: 20, result: 6.5, scores: 7, trickWrite: 80, trickVote: 40, trickStep: 3.8 };
const LETTERS = 'ABCD';

// Prompts are dealt like decks of cards, saved in localStorage, so a reload does not bring them back.
const DECKS = 'wisecracks.decks';

export default {
  config: {
    title: 'Wisecracks',
    hint: 'Comedy writing for 3-4 phones. Write the funniest answer, then vote.',
    inputs: [],
    buttons: [{ id: 'start', label: 'START' }],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    let phase = 'lobby', phaseT = api.now(), phaseLen = 0;
    // seats: everyone who started this game, so a phone the server dropped can come back. stats: per player id,
    // so a returning phone (a new player object) keeps its score. played: every matchup this game, for the stats.
    let roster = [], seats = new Set(), stats = new Map(), round = 0, matches = [], played = [], mi = 0, used = new Set();
    // the Hat Trick: {prompt, answers: Map id -> [text], votes: Map id -> [authorId], entries: [id], got, order, shown, hidden: Set, paid: Map}
    let trick = null, revealAt = 0;
    let lastSync = 0, lastTick = 0;
    let pointer = null, hits = []; // the host's mouse, and the answer cards drawn this frame that a click can hide

    const isPhone = p => p && !String(p.id).startsWith('local');
    const inGame = () => roster.map(id => api.players.get(id)).filter(Boolean);
    const P = p => { if (!stats.has(p.id)) stats.set(p.id, { score: 0 }); return stats.get(p.id); };
    const addScore = (id, n) => { const p = api.players.get(id); if (!n || !p) return; P(p).score += n; api.score(id, P(p).score); };
    const wins = id => played.filter(m => m.res && m.res.win >= 0 && m.ids[m.res.win] === id);
    const nameOf = id => api.players.get(id)?.name ?? '?';
    const isTrick = () => round > ROUNDS;
    const mult = () => (isTrick() ? 1 : round);
    const match = () => matches[mi];
    const voters = () => inGame().filter(p => !match()?.ids.includes(p.id));
    const slotsOf = id => matches.filter(m => m.ids.includes(id));
    const nextSlot = id => slotsOf(id).find(m => m.answers[m.ids.indexOf(id)] == null);
    const roundLabel = () => isTrick() ? 'The Hat Trick' : `Round ${round} of ${ROUNDS}${round > 1 ? ' · double points' : ''}`;
    const trickVotesLeft = id => TRICK - (trick?.votes.get(id)?.length || 0);
    const letterOf = id => LETTERS[trick?.entries.indexOf(id)] ?? '';
    // A matchup's answers as scored: the unmasked text, or '' when missing or hidden by the host.
    const scored = m => m.raw.map((r, side) => (m.hidden[side] ? '' : r || ''));
    const shown = (m, side) => (m.hidden[side] ? '' : m.answers[side] || '');
    api.showJoin(true);

    function dealPrompt(name, list) {
      let p = drawSaved(DECKS, name, list);
      for (let k = 0; k < 5 && used.has(p); k++) p = drawSaved(DECKS, name, list); // the deck can reshuffle mid-game
      used.add(p);
      return p;
    }

    // ---------- sound ----------
    // The console's shared paper-and-pencil foley plus the game's own rimshot, applause and fanfare, each with a synth
    // fallback. The soundtrack steps back while people read and vote, and comes up for the results.
    api.music('sound/music.mp3');
    const MUSIC_LEVEL = { intro: 0.7, write: 0.45, vote: 0.4, result: 0.6, scores: 0.7, trickWrite: 0.45, trickVote: 0.4, trickReveal: 0.5 }; // final: ducked in update()
    const snd = {
      deal: api.sound('/console/sound/deal.mp3'),
      pencil: api.sound('/console/sound/check.mp3'),
      tick: api.sound('/console/sound/clock.mp3'),
      stamp: api.sound('/console/sound/stamp.mp3'),
      go: api.sound('/console/sound/go.mp3'),
      win: api.sound('sound/win.mp3'),
      sweep: api.sound('sound/sweep.mp3'),
      final: api.sound('sound/final.mp3'),
    };
    const chord = (root, steps, gap, vol = 0.16, delay = 0) => steps.forEach((s, i) => audio.tone(root * 2 ** (s / 12), 0.3, 'triangle', vol, null, delay + i * gap));
    const play = {
      deal: () => snd.deal.play({ vol: 0.8 }) || (audio.tone(440, 0.15, 'triangle', 0.2), audio.tone(660, 0.2, 'triangle', 0.2, null, 0.12)),
      go: () => snd.go.play({ vol: 0.6 }) || audio.tone(880, 0.25, 'square', 0.12),
      pencil: (k = 0) => snd.pencil.play({ vol: 0.5, rate: 1 + k * 0.06 }) || audio.tone(600 + k * 60, 0.06, 'sine', 0.12),
      tick: () => snd.tick.play({ vol: 0.7 }) || audio.tone(1000, 0.06, 'square', 0.1),
      stamp: () => snd.stamp.play({ vol: 0.9 }) || audio.noise(0.12, 0.5, 'lowpass', 400),
      win: () => snd.win.play({ vol: 0.7 }) || chord(523, [0, 4, 7], 0.08, 0.14, 0.1),
      sweep: () => snd.sweep.play({ vol: 0.8 }) || chord(523, [0, 4, 7, 12, 16], 0.07, 0.16, 0.1),
      jinx: () => audio.tone(420, 0.4, 'triangle', 0.15, 200, 0.1),
      final: () => snd.final.play({ vol: 0.9 }) || chord(392, [0, 4, 7, 12], 0.1, 0.18),
    };

    // ---------- phones ----------
    function cardFor(p) {
      const me = p.id;
      if (phase === 'intro') return { title: roundLabel(), text: isTrick() ? 'One prompt for everyone. Write three answers.' : 'You will get two prompts. Make the room laugh.' };
      if (phase === 'write') {
        const m = nextSlot(me), mine = slotsOf(me);
        if (!m) return { title: 'All done', text: 'Your answers are in.', sub: 'Watch the laptop while the others finish.', wait: true };
        return { title: `Prompt ${mine.indexOf(m) + 1} of ${mine.length}`, text: m.prompt, sub: 'There are no wrong answers. Only unfunny ones.' };
      }
      if (phase === 'vote') {
        if (match().ids.includes(me)) return { title: 'You are up!', text: match().prompt, sub: 'Your answer is on the laptop. The others are voting.', wait: true };
        return { title: 'Vote for the funniest', text: match().prompt };
      }
      if (phase === 'trickWrite') {
        const mine = trick.answers.get(me) || [];
        if (mine.length >= TRICK) return { title: 'All done', text: trick.prompt, sub: mine.map(mask).join(' · '), wait: true };
        return { title: `Answer ${mine.length + 1} of ${TRICK}`, text: trick.prompt, sub: mine.length ? `So far: ${mine.map(mask).join(' · ')}` : 'Three short answers. Send them one at a time.' };
      }
      if (phase === 'trickVote') {
        const left = trickVotesLeft(me), mine = letterOf(me);
        if (!left) return { title: 'Votes in', text: trick.prompt, sub: 'Watch the laptop.', wait: true };
        return { title: `Hand out ${left} more ${left === 1 ? 'vote' : 'votes'}`, text: trick.prompt, sub: `Tap an entry once per vote.${mine ? ` Yours is ${mine}.` : ''}` };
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
      if (roster.length < MIN_PLAYERS) { api.toast(`Wisecracks needs at least ${MIN_PLAYERS} phones`, COLORS.warn); return; }
      seats = new Set(roster); stats = new Map();
      for (const p of inGame()) api.score(p.id, P(p).score);
      round = 0; used = new Set(); trick = null; played = [];
      api.showJoin(false);
      startRound();
    }

    function startRound() {
      round++;
      if (isTrick()) {
        trick = { prompt: dealPrompt('tricks', TRICKS), answers: new Map(), votes: new Map(), entries: [], got: new Map(), order: [], shown: 0, hidden: new Set(), paid: new Map() };
        matches = [];
      } else {
        // answers: masked, for show; raw: as typed (tidied), for scoring and spotting a jinx; paid: points handed out so far
        matches = pairUp(roster).map(ids => ({ ids, prompt: dealPrompt('prompts', PROMPTS), answers: [null, null], raw: [null, null],
          hidden: [false, false], votes: new Map(), res: null, mult: round, paid: [0, 0] }));
        played.push(...matches);
      }
      mi = 0;
      go('intro', T.intro);
      layout({ title: 'Wisecracks', hint: 'Get ready to write.' });
      play.deal();
    }

    function startWrite() {
      if (isTrick()) {
        go('trickWrite', T.trickWrite);
        layout({ title: 'The Hat Trick', hint: 'Three answers, one at a time.', entry: { placeholder: 'A funny answer', max: MAX_TRICK, label: 'Send' } });
      } else {
        go('write', T.write);
        layout({ title: 'Write', hint: 'Answer the prompt on your card.', entry: { placeholder: 'Your funniest answer', max: MAX_ANSWER, label: 'Send' } });
      }
      play.go();
    }

    // Each matchup in turn: a vote when both answered differently, straight to the result otherwise.
    function startMatch() {
      const m = match();
      if (!m) return startScores();
      m.answers = m.answers.map(a => a || ''); m.raw = m.raw.map(a => a || '');
      if (!needsVote(scored(m)) || !voters().length) return startResult();
      go('vote', T.vote);
      layout({ title: 'Vote', hint: 'Tap the answer you like best.', choice: true, stack: true, buttons: m.answers.map((a, i) => ({ id: 'v:' + i, label: a })) });
      play.deal();
    }

    // Scores a matchup, or re-scores it after the host hides or shows an answer: only the difference is paid.
    function settle(m) {
      m.res = scoreMatch(scored(m), m.votes, m.mult);
      m.ids.forEach((id, side) => { addScore(id, m.res.pts[side] - m.paid[side]); m.paid[side] = m.res.pts[side]; });
    }

    function startResult() {
      const m = match();
      settle(m);
      m.ids.forEach((id, side) => {
        const n = m.res.pts[side], won = m.res.win === side;
        api.feedback(id, m.res.kind === 'jinx' ? 'Jinx!' : m.hidden[side] ? 'Hidden by the host' : won ? `${m.res.sweep ? 'Clean sweep' : 'You won'} +${n}` : n ? `+${n}` : 'No votes', won ? 'good' : 'info');
      });
      go('result', T.result);
      layout({ title: 'The votes', hint: 'Watch the laptop.' });
      play.stamp();
      if (m.res.kind === 'jinx' || m.res.kind === 'empty') play.jinx(); else if (m.res.sweep) play.sweep(); else if (m.res.win >= 0) play.win();
    }

    function startScores() {
      go('scores', T.scores);
      layout({ title: 'Scores', hint: 'Look at the laptop.' });
    }

    function startTrickVote() {
      trick.entries = shuffle(inGame().filter(p => trick.answers.get(p.id)?.length).map(p => p.id));
      if (trick.entries.length < 2) return startTrickReveal();
      go('trickVote', T.trickVote);
      trickVoteLayout();
      play.deal();
    }
    function trickVoteLayout() {
      layout({
        title: 'Vote', hint: `Hand out ${TRICK} votes. More than one to the same entry is fine.`, stack: true,
        buttons: trick.entries.map((id, i) => ({ id: 't:' + i, label: `${LETTERS[i]} · ${trick.hidden.has(id) ? 'hidden by the host' : trick.answers.get(id).map(mask).join(' / ')}` })),
      });
    }
    const trickAuthors = () => trick.entries.filter(id => !trick.hidden.has(id));

    // Entries are unmasked from the fewest votes to the most, each scoring as it shows.
    function startTrickReveal() {
      trick.got = tallyTrick(new Map([...trick.votes].map(([v, list]) => [v, list.filter(id => !trick.hidden.has(id))])));
      trick.order = [...trick.entries].sort((a, b) => (trick.got.get(a) || 0) - (trick.got.get(b) || 0));
      trick.shown = 0; revealAt = api.now();
      go('trickReveal');
      layout({ title: 'The votes', hint: 'Watch the laptop.' });
    }

    // What a Hat Trick entry has earned so far: nothing until it is unmasked, or while it is hidden.
    function settleTrick(id) {
      const open = trick.order.indexOf(id) < trick.shown && trick.order.includes(id);
      const n = open && !trick.hidden.has(id) ? (trick.got.get(id) || 0) * PTS.trick : 0;
      addScore(id, n - (trick.paid.get(id) || 0)); trick.paid.set(id, n);
      return n;
    }

    function revealNext() {
      const id = trick.order[trick.shown];
      trick.shown++; revealAt = api.now();
      const n = settleTrick(id);
      if (n) api.feedback(id, `+${n}`, 'good');
      play.stamp();
      if (n) play.win();
    }

    // The host clicked an answer card: hide it, or bring it back. A hidden matchup answer counts as no answer
    // (the vote ends there); a hidden Hat Trick entry loses its votes, which go back to the voters.
    function toggleHide(hit) {
      if (hit.side != null) {
        if (phase !== 'vote' && phase !== 'result') return;
        const m = match();
        if (!m || !m.raw[hit.side]) return;
        m.hidden[hit.side] = !m.hidden[hit.side];
        api.toast(m.hidden[hit.side] ? 'Answer hidden' : 'Answer shown');
        if (phase === 'vote') return startResult();
        settle(m);
      } else {
        if (phase !== 'trickVote' && phase !== 'trickReveal') return;
        const on = !trick.hidden.has(hit.id);
        if (on) trick.hidden.add(hit.id); else trick.hidden.delete(hit.id);
        api.toast(on ? 'Entry hidden' : 'Entry shown');
        if (phase === 'trickVote') {
          if (on) for (const [v, list] of trick.votes) trick.votes.set(v, list.filter(id => id !== hit.id));
          trickVoteLayout();
          if (allTrickVoted()) startTrickReveal();
        } else settleTrick(hit.id);
      }
      play.stamp();
    }

    function finish() {
      go('final');
      layout({ title: 'Game over', hint: 'Scores are on the laptop.', buttons: [{ id: 'start', label: 'PLAY AGAIN' }] });
      for (const p of inGame()) api.card(p.id, { title: 'Game over', text: `Your score: ${P(p).score}` });
      play.final();
    }

    function toLobby(why) {
      if (why) api.toast(why, COLORS.warn);
      roster = []; go('lobby');
      layout({ title: 'Wisecracks', hint: `Need at least ${MIN_PLAYERS} players. Press START when ready.`, buttons: [{ id: 'start', label: 'START' }] });
      api.showJoin(true);
    }

    // Moves the game on when a timed phase ends, or when the host presses Space on the laptop.
    function advance() {
      if (phase === 'intro') startWrite();
      else if (phase === 'write') { mi = 0; startMatch(); }
      else if (phase === 'vote') startResult();
      else if (phase === 'result') { mi++; startMatch(); }
      else if (phase === 'scores') startRound();
      else if (phase === 'trickWrite') startTrickVote();
      else if (phase === 'trickVote') startTrickReveal();
      else if (phase === 'trickReveal') { if (trick.shown < trick.order.length) revealNext(); else finish(); }
    }

    const allWritten = () => inGame().every(p => !nextSlot(p.id));
    const allTricked = () => inGame().every(p => (trick.answers.get(p.id)?.length || 0) >= TRICK);
    const allVoted = () => voters().every(p => match().votes.has(p.id));
    const allTrickVoted = () => inGame().every(p => !trickVotesLeft(p.id) || !trickAuthors().some(id => id !== p.id));

    // ---------- input ----------
    function onInput(p, m) {
      const press = m.t === 'button' && m.down;
      if (!isPhone(p)) { // laptop = host
        if (m.t === 'aim') pointer = { x: (m.x + 1) / 2 * api.W, y: (m.y + 1) / 2 * api.H };
        else if (m.t === 'swing' && pointer) { const hit = hits.find(h => pointer.x >= h.x && pointer.x <= h.x + h.w && pointer.y >= h.y && pointer.y <= h.y + h.h); if (hit) toggleHide(hit); }
        else if (press && (phase === 'lobby' || phase === 'final')) startGame(); else if (press) advance();
        return;
      }
      if (press && m.button === 'start' && (phase === 'lobby' || phase === 'final')) return startGame();
      if (!roster.includes(p.id)) return; // joined mid-game: plays from the next game

      if (phase === 'write' && m.t === 'text') {
        const slot = nextSlot(p.id), text = tidy(m.text, MAX_ANSWER);
        if (!slot) return api.feedback(p.id, 'All done!', 'info');
        if (!text) return api.feedback(p.id, 'Type an answer first', 'bad');
        const side = slot.ids.indexOf(p.id);
        slot.raw[side] = text; slot.answers[side] = mask(text);
        api.feedback(p.id, 'Sent', 'info'); api.card(p.id, cardFor(p));
        play.pencil(matches.filter(x => x.answers.every(a => a != null)).length);
        if (allWritten()) { mi = 0; startMatch(); }
      } else if (phase === 'vote' && press && m.button?.startsWith('v:')) {
        if (match().ids.includes(p.id)) return api.feedback(p.id, 'You cannot vote on your own matchup', 'info');
        const side = +m.button.slice(2);
        if (side !== 0 && side !== 1) return;
        match().votes.set(p.id, side);
        play.pencil(match().votes.size);
        if (allVoted()) startResult();
      } else if (phase === 'trickWrite' && m.t === 'text') {
        const mine = trick.answers.get(p.id) || [], text = tidy(m.text, MAX_TRICK); // masked wherever it is shown
        if (mine.length >= TRICK) return api.feedback(p.id, 'All done!', 'info');
        if (!text) return api.feedback(p.id, 'Type an answer first', 'bad');
        trick.answers.set(p.id, [...mine, text]);
        api.feedback(p.id, `${mine.length + 1} of ${TRICK}`, 'info'); api.card(p.id, cardFor(p));
        play.pencil(mine.length);
        if (allTricked()) startTrickVote();
      } else if (phase === 'trickVote' && press && m.button?.startsWith('t:')) {
        const author = trick.entries[+m.button.slice(2)];
        if (author == null) return;
        if (author === p.id) return api.feedback(p.id, 'That one is yours', 'bad');
        if (trick.hidden.has(author)) return api.feedback(p.id, 'The host hid that one', 'bad');
        if (!canTrickVote(trick.votes, p.id, author, trickAuthors())) return api.feedback(p.id, 'No votes left', 'info');
        trick.votes.set(p.id, [...(trick.votes.get(p.id) || []), author]);
        api.feedback(p.id, `Vote for ${LETTERS[trick.entries.indexOf(author)]}`, 'good'); api.card(p.id, cardFor(p));
        play.pencil(trickVotesLeft(p.id));
        if (allTrickVoted()) startTrickReveal();
      }
    }

    // ---------- drawing ----------
    // A comedy club in pencil: paper cards on a plain page in the game's accent. Answers stay unsigned until the
    // votes are in. Player colors only ever mean "this player"; winning is shown with an ink ring and a stamp.
    const A = () => api.accent;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const art = { bg: api.image('bg.webp') };
    const CAST = ui.PLAYER_COLORS.map(c => ui.castImage(c, 'bust'));

    function page() {
      const W = api.W, H = api.H;
      ui.paper(0, 0, W, H);
      if (ui.cover(art.bg, 0, 0, W, H, { alpha: 0.55 })) return;
      // no background yet: a spotlight on the paper
      ctx.save();
      const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.6);
      g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 0.18; ctx.strokeStyle = A(); ctx.lineWidth = 2;
      for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * W * 0.04, 0); ctx.lineTo(W / 2 + i * W * 0.16, H); ctx.stroke(); }
      ctx.restore();
    }

    function header() {
      const label = roundLabel(), g = ui.gutter, bar = clamp(api.H * 0.07, 48, 76), h = clamp(api.H * 0.055, 40, 60), w = ui.measure(label.toUpperCase(), 'caption') + h;
      ui.panel(g, g * 0.6 + (bar - h) / 2, w, h, { r: h / 2 });
      ui.text(label, g + w / 2, g * 0.6 + bar / 2, 'caption', { color: mult() > 1 ? A() : COLORS.dim });
    }

    // The prompt on a paper card.
    function promptCard(text, y, role = 'title') {
      const W = api.W, w = Math.min(W * 0.8, 1400), pad = ui.gutter * 0.8;
      const lines = ui.lines(text, role, w - pad * 2), size = ui.type(role), h = lines * size * 1.2 + pad * 1.6;
      ui.panel(W / 2 - w / 2, y, w, h, { r: 22 * Math.max(0.6, ui.u) });
      ui.text(text, W / 2, y + h / 2, role, { wrap: true, maxW: w - pad * 2, lh: 1.2 });
      return { y, h };
    }

    // A rubber stamp: solid ink, or an outline in the accent.
    function stamp(label, x, y, s, o = {}) {
      if (s <= 0) return;
      const sh = o.h || clamp(api.H * 0.07, 46, 80), font = { size: sh * 0.52, weight: 900, tracking: 0.12 }, sw = ui.measure(label, 'title', font) + sh * 1.1;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(o.rot ?? -0.06);
      const z = 1.6 - 0.6 * ui.ease.back(s); ctx.scale(z, z); ctx.globalAlpha = clamp(s * 3, 0, 1);
      ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 8);
      if (o.solid) { ctx.fillStyle = COLORS.ink; ctx.fill(); }
      else { ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = A(); ctx.stroke(); ctx.beginPath(); ctx.roundRect(-sw / 2 + 7, -sh / 2 + 7, sw - 14, sh - 14, 4); ctx.lineWidth = 1.5; ctx.stroke(); }
      ui.text(label, 0, 2, 'title', { ...font, color: o.solid ? COLORS.paper : A() });
      ctx.restore();
    }

    function strip(o = {}) { ui.playerStrip(inGame(), { score: p => P(p).score, ...o }); }

    // The two answers side by side. In the result, each shows its author, its voters and its points.
    function drawMatch(el, result) {
      const W = api.W, H = api.H, m = match(), res = m.res, kind = res?.kind;
      const f = promptCard(m.prompt, clamp(H * 0.13, 70, 150), 'heading');
      const gap = clamp(W * 0.05, 40, 110), w = Math.min((W * 0.86 - gap) / 2, 760), h = clamp(H * 0.26, 150, 280);
      const y = f.y + f.h + clamp(H * 0.09, 50, 100), ar = clamp(H * 0.035, 20, 36);
      ui.text('VS', W / 2, y + h / 2, 'title', { color: A(), weight: 900 });
      m.answers.forEach((a, side) => {
        const x = W / 2 + (side ? gap / 2 : -gap / 2 - w), cx = x + w / 2, k = ui.ease.back((el - side * 0.15) / 0.45);
        const won = result && res.win === side, lost = result && res.win === 1 - side;
        if (a) hits.push({ side, x: cx - w / 2, y, w, h });
        ctx.save(); ctx.translate(cx, y + h / 2); ctx.scale(0.8 + 0.2 * k, 0.8 + 0.2 * k); ctx.globalAlpha = clamp(k, 0, 1) * (lost ? 0.6 : 1);
        ui.panel(-w / 2, -h / 2, w, h, { r: 26 * Math.max(0.7, ui.u), ring: won ? COLORS.ink : null, ringW: 5 });
        a = shown(m, side);
        const text = a || (m.hidden[side] ? 'Hidden by the host' : 'No answer');
        const big = Math.min(ui.type('title'), h * 0.24), fit = ui.lines(text, 'title', w - 60, { size: big }) > 3 ? big * 0.75 : big;
        ui.text(text, 0, 0, 'title', { size: fit, wrap: true, maxW: w - 60, lh: 1.15, color: a ? COLORS.fg : COLORS.dim });
        ctx.restore();
        if (!result) return;
        // the author, under the card, after a beat
        const who = api.players.get(m.ids[side]), ka = clamp((el - 0.6) / 0.35, 0, 1), ay = y + h + ar + clamp(H * 0.03, 14, 30);
        if (who && ka > 0) {
          ui.avatar(who, cx - ui.measure(who.name, 'heading') / 2 - ar * 0.8, ay, ar, { alpha: ka });
          ui.text(who.name, cx + ar * 0.4, ay, 'heading', { color: ui.deep(who.color), alpha: ka });
        }
        // the voters' avatars drop in on top of the card
        const vs = [...m.votes].filter(([, s]) => s === side).map(([id]) => api.players.get(id)).filter(Boolean);
        vs.forEach((v, n) => {
          const t = el - 0.2 - n * 0.15; if (t <= 0) return;
          ui.avatar(v, cx + (n - (vs.length - 1) / 2) * ar * 2.4, y - ar * 0.4 - (1 - ui.ease.back(t / 0.35)) * 14, ar * 0.85);
        });
        const pts = res.pts[side], kp = clamp((el - 1) / 0.35, 0, 1);
        if (kp > 0) ui.text(pts ? `+${pts}` : kind === 'vote' ? 'no votes' : '', cx, ay + ar + ui.type('heading') * 0.9, 'hand', { size: ui.type('heading') * 1.1, color: pts ? COLORS.fg : COLORS.dim, alpha: kp });
        if (won) stamp(kind === 'forfeit' ? 'BY FORFEIT' : res.sweep ? 'CLEAN SWEEP' : 'WINNER', cx + w * 0.22, y + h * 0.02, (el - 1.3) / 0.3, { solid: res.sweep });
      });
      if (kind === 'jinx') {
        stamp('JINX', W / 2, y + h / 2, (el - 0.8) / 0.3, { h: clamp(H * 0.1, 60, 110), rot: -0.08 });
        ui.text('Same answer twice. Nobody scores.', W / 2, y + h + clamp(H * 0.16, 80, 160), 'heading', { color: COLORS.dim, alpha: clamp((el - 1.2) / 0.4, 0, 1) });
      }
      if (kind === 'empty') ui.text(m.answers.some(Boolean) ? 'Both answers hidden. Nobody scores.' : 'Nobody answered this one.', W / 2, y + h + clamp(H * 0.16, 80, 160), 'heading', { color: COLORS.dim });
    }

    // The Hat Trick entries: a grid of cards, each with its letter and three answers. After the vote they unmask.
    function drawEntries(el, reveal) {
      const W = api.W, H = api.H, n = trick.entries.length;
      if (!n) return promptCard(trick.prompt, clamp(H * 0.3, 160, 300));
      const cols = n > 2 ? 2 : n, rows = Math.ceil(n / cols);
      const f = promptCard(trick.prompt, clamp(H * 0.12, 64, 140), 'heading');
      const gap = clamp(W * 0.02, 16, 34), top = f.y + f.h + gap * 1.6, bottom = H - clamp(H * 0.16, 90, 150);
      const w = Math.min((W * 0.86 - gap * (cols - 1)) / cols, 820), h = Math.min((bottom - top - gap * (rows - 1)) / rows, 300);
      const x0 = W / 2 - (cols * w + (cols - 1) * gap) / 2, ar = clamp(h * 0.16, 18, 34);
      trick.entries.forEach((id, i) => {
        const col = i % cols, row = Math.floor(i / cols), x = x0 + col * (w + gap), y = top + row * (h + gap);
        const shownAt = reveal ? trick.order.indexOf(id) : -1, open = reveal && shownAt < trick.shown, now = open && shownAt === trick.shown - 1;
        const best = reveal && trick.shown === trick.order.length && shownAt === trick.order.length - 1 && (trick.got.get(id) || 0) > 0 && !trick.hidden.has(id);
        const k = ui.ease.out((el - i * 0.1) / 0.4);
        ctx.save(); ctx.globalAlpha = clamp(k, 0, 1) * (reveal && !open ? 0.55 : 1);
        ui.panel(x, y, w, h, { r: h * 0.12, ring: best ? COLORS.ink : null, ringW: 5 });
        hits.push({ id, x, y, w, h });
        ui.text(LETTERS[i], x + ar * 1.3, y + ar * 1.3, 'title', { color: A(), weight: 900, size: ar * 1.4 });
        // up to three lines, centred between the letter row and the name line at the bottom
        const lines = trick.hidden.has(id) ? ['Hidden by the host'] : (trick.answers.get(id) || []).map(mask), lh = Math.min(ui.type('heading') * 1.3, (h - ar * 2.2) / TRICK), y0 = y + h / 2 - ar * 0.15 - lh * (lines.length - 1) / 2;
        lines.forEach((a, j) => ui.text(a, x + w / 2, y0 + lh * j, 'heading', { size: Math.min(ui.type('heading'), lh * 0.72), maxW: w - ar * 5, color: trick.hidden.has(id) ? COLORS.dim : COLORS.fg }));
        ctx.restore();
        if (open) {
          const p = api.players.get(id), got = trick.hidden.has(id) ? 0 : trick.got.get(id) || 0, t = now ? (api.now() - revealAt) : 9;
          if (p) ui.avatar(p, x + w - ar * 1.3, y + ar * 1.3, ar, { alpha: clamp(t / 0.3, 0, 1) });
          const label = `${p?.name ?? '?'} · ${got} ${got === 1 ? 'vote' : 'votes'}${got ? `  +${got * PTS.trick}` : ''}`;
          ui.text(label, x + w / 2, y + h - ar * 0.7, 'caption', { upper: false, color: p ? ui.deep(p.color) : COLORS.dim, alpha: clamp(t / 0.3, 0, 1) });
        }
      });
    }

    function drawScores(el) {
      const W = api.W, H = api.H, cx = W / 2, t0 = ui.ease.out(el / 0.5);
      ui.text(`After round ${round}`, cx, H * 0.15, 'display', { color: A(), alpha: t0 });
      const tease = round + 1 > ROUNDS ? 'Next: the Hat Trick. Three answers each!' : `Next: round ${round + 1}. Double points!`;
      ui.text(tease, cx, H * 0.15 + ui.type('display') * 0.8, 'hand', { color: COLORS.dim, alpha: t0 });
      const rows = inGame().sort((a, b) => P(b).score - P(a).score);
      const rw = clamp(W * 0.46, 520, 900), rh = clamp(H * 0.09, 60, 100), gap = rh * 0.25;
      rows.forEach((p, i) => {
        const appear = el - 0.3 - i * 0.12, a = ui.ease.out(appear / 0.4);
        if (appear <= 0) return;
        const x = cx - rw / 2, y = H * 0.3 + i * (rh + gap) + (1 - a) * 20, ar = rh * 0.34, pad = rh * 0.25;
        ctx.save(); ctx.globalAlpha *= a;
        ui.panel(x, y, rw, rh, { r: rh * 0.3 });
        ui.avatar(p, x + pad + ar, y + rh / 2, ar);
        ui.text(p.name, x + pad * 2 + ar * 2, y + rh / 2, 'heading', { align: 'left', size: rh * 0.36, maxW: rw * 0.45 });
        const d = matches.reduce((s, m) => s + (m.ids.includes(p.id) ? m.paid[m.ids.indexOf(p.id)] : 0), 0);
        if (d) ui.text(`+${d}`, x + rw * 0.68, y + rh / 2, 'hand', { size: rh * 0.5, color: COLORS.dim });
        ui.text(String(P(p).score), x + rw - pad, y + rh / 2, 'title', { align: 'right', size: rh * 0.5, weight: 800, color: ui.deep(p.color) });
        ctx.restore();
      });
    }

    return {
      get phase() { return phase; },
      get round() { return round; },
      get matches() { return matches; },
      get mi() { return mi; },
      get trick() { return trick; },
      get hits() { return hits; },
      scoreOf: id => stats.get(id)?.score ?? 0,
      advance,
      onInput,

      // A phone the server dropped comes back into its seat with its score; a new phone waits for the next game.
      onJoin(p) {
        if (phase !== 'lobby' && phase !== 'final' && seats.has(p.id) && !roster.includes(p.id)) roster.push(p.id);
        if (roster.includes(p.id)) { api.score(p.id, P(p).score); api.card(p.id, cardFor(p)); }
      },
      onLeave(p) {
        if (!roster.includes(p.id)) return;
        roster = roster.filter(id => id !== p.id);
        if (phase === 'lobby' || phase === 'final') return;
        // votes still being cast are only for the people in the room
        if (phase === 'vote') match().votes.delete(p.id);
        if (phase === 'trickVote') trick.votes.delete(p.id);
        if (inGame().length < MIN_PLAYERS) return toLobby(`${p.name} left. Not enough players.`);
        if (phase === 'write' && allWritten()) { mi = 0; startMatch(); }
        else if (phase === 'vote' && allVoted()) startResult();
        else if (phase === 'trickWrite' && allTricked()) startTrickVote();
        else if (phase === 'trickVote' && allTrickVoted()) startTrickReveal();
      },

      update(dt, t) {
        if (phaseLen && t - phaseT >= phaseLen) advance();
        if (['write', 'vote', 'trickWrite', 'trickVote'].includes(phase) && phaseLen - (t - phaseT) < 5.2 && Math.floor(t) !== lastTick) { lastTick = Math.floor(t); play.tick(); }
        if (phase === 'trickReveal' && t - revealAt >= (trick.shown ? T.trickStep : 1.2)) advance();
        if (phase !== 'lobby' && phase !== 'final' && t - lastSync > 1.5) syncCards();
        if (phase === 'final') api.musicLevel(t - phaseT < 6 ? 0.3 : 1); // the soundtrack steps back for the fanfare
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, cx = W / 2, el = t - phaseT;
        hits = [];
        page();

        if (phase === 'lobby') {
          const n = [...api.players.values()].filter(isPhone).length;
          const pulse = ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
          // the cast in a row, as if waiting for their turn at the microphone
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
            y: top + mh + ui.gutter * 0.6, title: 'Wisecracks', accent: A(),
            tagline: 'Write the funniest answer to a prompt. Two answers go head to head, unsigned, and everyone else votes for the one they like best.',
            status: n >= MIN_PLAYERS ? `${n} players ready · press START on a phone` : `${n} of ${MIN_PLAYERS} phones joined · scan the QR code`,
            statusColor: n >= MIN_PLAYERS ? COLORS.fg : COLORS.dim, statusAlpha: n >= MIN_PLAYERS ? pulse : 1,
          });
          ui.hints([['Space', 'Start · skip a timer'], ['Click', 'Hide an answer'], ['Esc', 'Menu']], { x: ui.safe.cx, y: box.y + box.h + ui.gutter * 0.5 });
          ui.playerStrip([...api.players.values()].filter(isPhone), { leader: false });
          return;
        }
        if (phase === 'final') {
          const rows = inGame().map(p => {
            const w = wins(p.id), sw = w.filter(m => m.res.sweep).length;
            return { p, score: P(p).score, stat: `won ${w.length} ${w.length === 1 ? 'matchup' : 'matchups'}${sw ? ` · ${sw} clean ${sw === 1 ? 'sweep' : 'sweeps'}` : ''}` };
          });
          ui.results(rows, el, { title: 'Final scores', accent: A(), empty: 'Nobody scored. Rematch?' });
          if (el > 2) ui.hints([['PLAY AGAIN', 'on a phone'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 2) / 0.4) });
          return;
        }

        header();
        if (phase === 'intro') {
          const k = ui.ease.out(el / 0.5);
          ui.text(isTrick() ? 'The Hat Trick' : `Round ${round}`, cx, H * 0.36, 'display', { color: A(), alpha: k, size: ui.type('display') * 1.3 });
          const sub = isTrick() ? 'One prompt for everyone. Three answers each. Three votes each.' : round > 1 ? 'Every vote counts double.' : 'Two prompts each. The funniest answer wins the vote.';
          ui.text(sub, cx, H * 0.36 + ui.type('display') * 1.1, 'hand', { color: COLORS.dim, alpha: k, size: ui.type('heading') * 1.2 });
          strip();
        } else if (phase === 'write' || phase === 'trickWrite') {
          ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 10 });
          const k = ui.ease.out(el / 0.5);
          if (phase === 'trickWrite') promptCard(trick.prompt, clamp(H * 0.2, 110, 200));
          else ui.text('Answer your prompts', cx, H * 0.3, 'display', { color: A(), alpha: k });
          ui.text(phase === 'trickWrite' ? `Write ${TRICK} answers on your phone, one at a time` : 'Each prompt went to two of you. Be funnier than the other one.',
            cx, H * (phase === 'trickWrite' ? 0.52 : 0.3) + ui.type('display') * 0.9, 'heading', { alpha: k, shadow: true, wrap: true, maxW: W * 0.8 });
          const done = p => phase === 'write' ? !nextSlot(p.id) : (trick.answers.get(p.id)?.length || 0) >= TRICK;
          strip({ badge: done, dim: p => !done(p) });
        } else if (phase === 'vote' || phase === 'result') {
          if (phase === 'vote') ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 8 });
          drawMatch(el, phase === 'result');
          ui.text(`Matchup ${mi + 1} of ${matches.length} · click an answer to hide it`, cx, H - clamp(H * 0.17, 100, 160), 'caption', { color: COLORS.dim });
          strip(phase === 'vote' ? { badge: p => match().votes.has(p.id), dim: p => match().ids.includes(p.id) } : {});
        } else if (phase === 'scores') {
          drawScores(el);
          ui.hints([['Space', round + 1 > ROUNDS ? 'The Hat Trick' : 'Next round']], { alpha: ui.ease.out((el - 1) / 0.4) });
        } else if (phase === 'trickVote' || phase === 'trickReveal') {
          if (phase === 'trickVote') ui.timer(phaseLen - el, phaseLen, { accent: A(), warnAt: 8 });
          drawEntries(el, phase === 'trickReveal');
          strip(phase === 'trickVote' ? { badge: p => !trickVotesLeft(p.id), dim: p => !!trickVotesLeft(p.id) } : {});
        }
      },

      destroy() { api.showJoin(false); for (const id of roster) api.card(id, null); },
    };
  },
};
