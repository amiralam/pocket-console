// Blend In: a party bluffing game for 3-4 phones.
// Every phone gets the same secret prompt, except one: the Faker sees only the round type and must blend in.
// Everyone answers on their phone at once, the laptop reveals the answers and the prompt, the room argues,
// then everyone votes. The Faker survives a round by not being the top vote, and escapes by surviving 3.
// Platform features used: private per-phone cards (api.card), per-phase phone layouts (api.setConfig), tilt, swing, buttons.

const T = { brief: 7, discuss: 60, vote: 25, verdict: 7, caseover: 8 };
const ROUNDS_PER_CASE = 3;
const PTS = { survive: 300, escape: 1000, catch: 200 };

// Round types. Each says how players answer on the phone and how answers show on the laptop.
const TYPES = {
  yesno: {
    name: 'Yes or No', answerTime: 8, how: 'Tap YES or NO on your phone.',
    config: { inputs: [], buttons: [{ id: 'yes', label: 'YES', color: '#3e8e5e' }, { id: 'no', label: 'NO', color: '#c43d33' }] },
    prompts: [
      'Have you ever pretended to be asleep to avoid a conversation?',
      'Have you ever re-gifted a present?',
      'Have you ever eaten food that fell on the floor?',
      'Have you ever laughed at a joke you did not understand?',
      'Have you ever waved back at someone who was waving at someone else?',
      'Have you ever sent a text to the wrong person?',
      'Have you ever faked being sick to skip something?',
      'Have you ever sung in the shower this week?',
      'Have you ever stalked an ex online?',
      'Have you ever forgotten the name of someone you just met?',
    ],
  },
  dial: {
    name: 'Dial It', answerTime: 10, how: 'Hold the phone flat. Tilt left or right to pick 0-10.',
    config: { inputs: ['tilt'], buttons: [], tilt: { range: 35 } },
    prompts: [
      'From 0 to 10: how much do you like pineapple on pizza?',
      'From 0 to 10: how good are you at keeping secrets?',
      'From 0 to 10: how scared are you of spiders?',
      'From 0 to 10: how messy is your room right now?',
      'How many cups of coffee or tea did you drink yesterday? (0-10)',
      'How many hours did you sleep last night? (0-10)',
      'From 0 to 10: how good a dancer are you?',
      'How many unread messages do you have right now? (0 = none, 10 = way too many)',
      'From 0 to 10: how much do you enjoy karaoke?',
      'From 0 to 10: how likely are you to cry at a movie?',
    ],
  },
  point: {
    name: 'Pick Someone', answerTime: 9, how: 'Tap the name of a player.',
    config: { inputs: [] }, // buttons are the player names, built when the round starts
    prompts: [
      'Pick the player most likely to become famous.',
      'Pick the player most likely to survive a zombie apocalypse.',
      'Pick the player you would trust with your phone unlocked.',
      'Pick the player most likely to be late tonight.',
      'Pick the player who would win a cooking contest.',
      'Pick the player most likely to adopt ten cats.',
      'Pick the player who gives the best advice.',
      'Pick the player most likely to get lost in their own city.',
    ],
  },
  shake: {
    name: 'Shake Meter', answerTime: 6, how: 'Shake the phone. Harder means more.',
    config: { inputs: ['swing'], buttons: [], swing: { acc: 10, rot: 360, cooldown: 160 } },
    prompts: [
      'Shake as hard as you agree: mornings are the best part of the day.',
      'Shake as hard as you agree: cats are better than dogs.',
      'Shake as hard as you hate doing laundry.',
      'Shake as hard as you love spicy food.',
      'Shake as hard as you agree: summer beats winter.',
      'Shake as hard as you want a nap right now.',
      'Shake as hard as you agree: board games ruin friendships.',
      'Shake as hard as you love your phone.',
    ],
  },
};

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export default {
  config: {
    title: 'Blend In',
    hint: 'Party bluffing game for 3-4 phones. Keep your screen to yourself.',
    inputs: [],
    buttons: [{ id: 'start', label: 'START' }],
  },

  create(api) {
    const { ctx, audio, ui } = api;
    const { COLORS } = ui;
    let phase = 'lobby', phaseT = api.now(), phaseLen = 0;
    let roster = [];          // phone ids playing this game, fixed at START
    let fakerQueue = [];      // who fakes in each case; everyone once
    let caseNo = 0, round = 0, faker = null, type = null, prompt = '', caseResult = '', roundResult = null;
    const answers = new Map(), ready = new Set(), votes = new Map();
    const used = new Set();
    let lastSync = 0, lastTick = 0;

    const isPhone = p => p && !String(p.id).startsWith('local');
    const inGame = () => roster.map(id => api.players.get(id)).filter(Boolean);
    const P = p => { if (!p.game.init) Object.assign(p.game, { init: true, score: 0 }); return p.game; };
    const nameOf = id => api.players.get(id)?.name ?? '?';
    api.showJoin(true);

    // ---------------- phones ----------------
    function cardFor(p) {
      const me = p.id, isFaker = me === faker;
      if (phase === 'brief' || phase === 'answer') {
        const sub = answerLabel(me) ? `Your answer: ${answerLabel(me)}` : (phase === 'answer' ? TYPES[type].how : 'Get ready to answer...');
        return isFaker
          ? { title: `${TYPES[type].name} · you are the Faker`, text: 'You did not get the prompt. Watch the others and blend in.', sub }
          : { title: `${TYPES[type].name} · your prompt`, text: prompt, sub };
      }
      if (phase === 'discuss') return { title: 'The prompt was', text: prompt, sub: isFaker ? 'You are the Faker. Explain your answer!' : 'Who faked it? Grill them.' };
      if (phase === 'vote') return { title: 'Vote', text: 'Who is the Faker?', sub: votes.has(me) ? `You voted ${nameOf(votes.get(me))}` : 'Tap a name below.' };
      if (phase === 'verdict' || phase === 'caseover') return { title: 'Result', text: phase === 'caseover' ? caseResult : roundResult?.text ?? '', sub: `Your score: ${P(p).score}` };
      return null;
    }
    // Cards are re-sent every 1.5 s so a phone that reconnects (or just got a new layout) gets its secret back.
    function syncCards() { lastSync = api.now(); for (const p of inGame()) api.card(p.id, cardFor(p)); }
    function layout(patch) { api.setConfig({ buttons: [], inputs: [], choice: false, ...patch }); syncCards(); }
    const nameButtons = () => inGame().map(p => ({ id: 'p:' + p.id, label: p.name, color: p.color }));

    // ---------------- flow ----------------
    function go(next, len = 0) { phase = next; phaseT = api.now(); phaseLen = len; api.musicLevel(MUSIC_LEVEL[next] ?? 1); }

    // ---------- sound ----------
    // A sneaky noir soundtrack that steps back while people talk, and recorded effects, each with a
    // synth fallback until its file loads.
    const MUSIC_LEVEL = { discuss: 0.4, vote: 0.4, verdict: 0.3, caseover: 0.6, final: 0.45 };
    api.music('sound/music.mp3');
    const snd = Object.fromEntries(['deal', 'answer', 'discuss', 'vote', 'tick', 'stamp', 'flash', 'caught', 'escaped', 'final'].map(n => [n, api.sound(`sound/${n}.mp3`)]));
    let reveal = { votes: 0, stamped: true }; // verdict sounds already played, so they follow the drawing

    // Same timing as the verdict drawing: each vote drops with a pencil tick, then the stamp lands
    // on the Faker with the caught / got-away sting.
    function verdictSounds(el) {
      while (reveal.votes < votes.size && el > 0.2 + reveal.votes * 0.15) {
        const i = reveal.votes++;
        snd.vote.play({ vol: 0.45, rate: 1 + i * 0.06 }) || audio.tone(600 + i * 60, 0.06, 'sine', 0.12);
      }
      if (reveal.stamped || el < 0.4 + votes.size * 0.15 + 0.4 + 0.15) return;
      reveal.stamped = true;
      snd.stamp.play({ vol: 0.9 }) || audio.noise(0.12, 0.5, 'lowpass', 400);
      if (roundResult?.caught) snd.caught.play({ vol: 0.85, delay: 0.05 }) || audio.tone(330, 0.5, 'sawtooth', 0.15, 160);
      else snd.escaped.play({ vol: 0.85, delay: 0.05 }) || (audio.tone(660, 0.15, 'triangle', 0.2), audio.tone(990, 0.3, 'triangle', 0.2, null, 0.12));
    }

    function startGame() {
      roster = [...api.players.values()].filter(isPhone).map(p => p.id);
      if (roster.length < 3) { api.toast('Blend In needs at least 3 phones', COLORS.warn); return; }
      for (const p of inGame()) { P(p).score = 0; api.score(p.id, 0); }
      fakerQueue = shuffle([...roster]); caseNo = 0;
      api.showJoin(false);
      startCase();
    }

    function startCase() {
      fakerQueue = fakerQueue.filter(id => roster.includes(id));
      if (!fakerQueue.length || inGame().length < 3) return finish();
      caseNo++; round = 0; faker = fakerQueue.shift();
      startRound();
    }

    function startRound() {
      round++;
      type = shuffle(Object.keys(TYPES))[0];
      const fresh = TYPES[type].prompts.filter(q => !used.has(q));
      prompt = shuffle(fresh.length ? fresh : [...TYPES[type].prompts])[0];
      used.add(prompt);
      answers.clear(); ready.clear(); votes.clear(); roundResult = null;
      for (const p of inGame()) p.game.shakeSum = 0;
      go('brief', T.brief);
      layout({ title: `${TYPES[type].name} · round ${round}/${ROUNDS_PER_CASE}`, hint: 'Read your card. Do not show anyone.' });
      snd.deal.play({ vol: 0.8 }) || (audio.tone(440, 0.15, 'triangle', 0.2), audio.tone(660, 0.2, 'triangle', 0.2, null, 0.12));
    }

    function startAnswer() {
      const ty = TYPES[type];
      go('answer', ty.answerTime);
      layout({ title: ty.name, hint: ty.how, ...ty.config, ...(type === 'point' ? { buttons: nameButtons() } : {}), choice: type === 'yesno' || type === 'point' });
      snd.answer.play({ vol: 0.6 }) || audio.tone(880, 0.25, 'square', 0.12);
    }

    function startDiscuss() {
      // Dial answers lock to the last value; shake answers become a 0-10 level.
      if (type === 'shake') for (const p of inGame()) answers.set(p.id, Math.min(10, Math.round((p.game.shakeSum || 0) / 2)));
      go('discuss', T.discuss);
      layout({ title: 'Discuss', hint: 'Compare answers on the laptop. Who does not fit?', buttons: [{ id: 'ready', label: 'READY TO VOTE' }] });
      snd.discuss.play({ vol: 0.8 }) || [0, 3, 7].forEach((s, i) => audio.tone(523 * 2 ** (s / 12), 0.25, 'triangle', 0.18, null, i * 0.09));
    }

    function startVote() {
      go('vote', T.vote);
      layout({ title: 'Vote', hint: 'Tap the player you think is the Faker.', buttons: nameButtons(), choice: true });
    }

    function resolveVote() {
      const tally = new Map();
      for (const target of votes.values()) tally.set(target, (tally.get(target) || 0) + 1);
      const top = Math.max(0, ...tally.values());
      const leaders = [...tally].filter(([, n]) => n === top).map(([id]) => id);
      const caught = top > 0 && leaders.length === 1 && leaders[0] === faker;
      const f = api.players.get(faker);
      if (caught) {
        const hunters = [...votes].filter(([v, t]) => t === faker && v !== faker).map(([v]) => v);
        for (const id of hunters) { const p = api.players.get(id); if (p) { P(p).score += PTS.catch; api.score(id, P(p).score); } }
        roundResult = { caught: true, text: `${nameOf(faker)} was the Faker and got caught!`, tally };
        caseResult = roundResult.text;
      } else {
        if (f) { P(f).score += PTS.survive; api.score(faker, P(f).score); }
        const accused = leaders.length === 1 ? `${nameOf(leaders[0])} took the blame.` : 'The vote was split.';
        roundResult = { caught: false, text: `${accused} The Faker got away this round (+${PTS.survive}).`, tally };
      }
      reveal = { votes: 0, stamped: false };
      snd.flash.play({ vol: 0.7 }) || audio.noise(0.15, 0.3, 'highpass', 3000); // the lineup photo
      go('verdict', T.verdict);
      layout({ title: caught ? 'Caught!' : 'Not caught', hint: 'Look at the laptop.' });
    }

    function afterVerdict() {
      if (roundResult.caught) return endCase();
      if (round >= ROUNDS_PER_CASE) {
        const f = api.players.get(faker);
        if (f) { P(f).score += PTS.escape; api.score(faker, P(f).score); }
        caseResult = `${nameOf(faker)} was the Faker and survived all ${ROUNDS_PER_CASE} rounds! (+${PTS.escape})`;
        return endCase();
      }
      startRound();
    }

    function endCase() {
      go('caseover', T.caseover);
      layout({ title: 'Case closed', hint: 'Next Faker coming up.' });
    }

    function finish() {
      faker = null; go('final');
      layout({ title: 'Game over', hint: 'Scores are on the laptop.', buttons: [{ id: 'start', label: 'PLAY AGAIN' }] });
      for (const p of inGame()) api.card(p.id, { title: 'Game over', text: `Your score: ${P(p).score}` });
      snd.final.play({ vol: 0.9 }) || [0, 4, 7, 12].forEach((s, i) => audio.tone(392 * 2 ** (s / 12), 0.3, 'triangle', 0.18, null, i * 0.1));
    }

    function abort(why) {
      api.toast(why, COLORS.warn);
      if (inGame().length < 3) { roster = []; faker = null; go('lobby'); layout({ title: 'Blend In', hint: 'Need at least 3 players. Press START when ready.', buttons: [{ id: 'start', label: 'START' }] }); api.showJoin(true); return; }
      endCase();
    }

    // Moves the game on when a timed phase ends, or when the host presses Space on the laptop.
    function advance() {
      if (phase === 'brief') startAnswer();
      else if (phase === 'answer') startDiscuss();
      else if (phase === 'discuss') startVote();
      else if (phase === 'vote') resolveVote();
      else if (phase === 'verdict') afterVerdict();
      else if (phase === 'caseover') startCase();
    }

    function answerLabel(id) {
      if (!answers.has(id)) return '';
      const a = answers.get(id);
      if (type === 'yesno') return a ? 'YES' : 'NO';
      if (type === 'point') return nameOf(a);
      return String(a);
    }

    // ---------------- input ----------------
    function onInput(p, m) {
      const press = m.t === 'button' && m.down;
      if (!isPhone(p)) { if (press && (phase === 'lobby' || phase === 'final')) startGame(); else if (press) advance(); return; } // laptop = host: Space skips ahead
      if (press && m.button === 'start' && (phase === 'lobby' || phase === 'final')) return startGame();
      if (!roster.includes(p.id)) return; // joined mid-game: plays from the next game

      if (phase === 'answer') {
        if (type === 'yesno' && press && (m.button === 'yes' || m.button === 'no')) { answers.set(p.id, m.button === 'yes'); api.card(p.id, cardFor(p)); }
        else if (type === 'point' && press && m.button?.startsWith('p:')) {
          const target = m.button.slice(2);
          if (target === p.id) return api.feedback(p.id, 'Not yourself', 'bad');
          answers.set(p.id, target); api.card(p.id, cardFor(p));
        } else if (type === 'dial' && m.t === 'tilt') {
          const v = Math.round(((Math.max(-1, Math.min(1, +m.x || 0)) + 1) / 2) * 10);
          if (answers.get(p.id) !== v) { answers.set(p.id, v); api.card(p.id, cardFor(p)); }
        } else if (type === 'shake' && m.t === 'swing') {
          p.game.shakeSum = (p.game.shakeSum || 0) + Math.min(3, +m.power || 1);
          answers.set(p.id, Math.min(10, Math.round(p.game.shakeSum / 2)));
          api.feedback(p.id, String(answers.get(p.id)), 'info');
        }
      } else if (phase === 'discuss' && press && m.button === 'ready') {
        ready.add(p.id);
        api.feedback(p.id, 'Ready', 'info');
        if (inGame().every(q => ready.has(q.id))) startVote();
      } else if (phase === 'vote' && press && m.button?.startsWith('p:')) {
        const target = m.button.slice(2);
        if (target === p.id) return api.feedback(p.id, 'Not yourself', 'bad');
        votes.set(p.id, target); api.card(p.id, cardFor(p));
        snd.vote.play({ vol: 0.6, rate: 0.95 + votes.size * 0.04 }) || audio.tone(500 + votes.size * 80, 0.08, 'sine', 0.15);
        if (inGame().every(q => votes.has(q.id))) resolveVote();
      }
    }

    // ---------------- drawing ----------------
    // Player colors only ever mean "this player". Meaning (yes/no, caught, urgency) uses neutral shapes and the game accent.
    const A = () => api.accent;
    // Every image has a code-drawn fallback, so a missing file never breaks the game.
    const art = { bg: api.image('bg.webp'), faker: api.image('faker.webp'), glass: api.image('magnifier.webp') };
    // The lobby's lineup: the cast's four suspects with the Faker, in his fake nose and glasses, squeezed into the middle.
    const LINEUP = [...ui.PLAYER_COLORS.slice(0, 2).map(c => ui.castImage(c, 'bust')), art.faker, ...ui.PLAYER_COLORS.slice(2).map(c => ui.castImage(c, 'bust'))];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    function header() {
      const label = `Case ${caseNo} of ${caseNo + fakerQueue.length}  ·  Round ${round} of ${ROUNDS_PER_CASE}`;
      const g = ui.gutter, h = clamp(api.H * 0.055, 40, 60), w = ui.measure(label.toUpperCase(), 'caption') + h;
      ui.panel(g, g * 0.6 + (clamp(api.H * 0.07, 48, 76) - h) / 2, w, h, { r: h / 2 });
      ui.text(label, g + w / 2, g * 0.6 + clamp(api.H * 0.07, 48, 76) / 2, 'caption', { color: COLORS.dim });
    }
    function phaseTimer(t) {
      if (!phaseLen || phase === 'answer') return;
      ui.timer(phaseLen - (t - phaseT), phaseLen, { accent: A(), warnAt: phase === 'discuss' ? 10 : 5 });
    }
    function strip(o = {}) { ui.playerStrip(inGame(), { score: p => P(p).score, ...o }); }

    // One player's answer. o: {dim, ring, scale, votes: [voter players], stamp: 0..1}
    function answerCard(p, x, y, w, h, o = {}) {
      ctx.save();
      if (o.scale && o.scale !== 1) { ctx.translate(x + w / 2, y + h / 2); ctx.scale(o.scale, o.scale); ctx.translate(-(x + w / 2), -(y + h / 2)); }
      ctx.globalAlpha *= o.dim ?? 1;
      ui.panel(x, y, w, h, { r: 28 * Math.max(0.7, ui.u), ring: o.ring || p.color, ringW: o.ring ? 4 : 2.5 });
      const ar = clamp(h * 0.1, 18, 34);
      ui.avatar(p, x + w / 2, y + h * 0.17, ar);
      ui.text(p.name, x + w / 2, y + h * 0.17 + ar + ui.type('label') * 0.7, 'label', { maxW: w - 24 });
      const cy = y + h * 0.66;
      if (!answers.has(p.id)) ui.text('No answer', x + w / 2, cy, 'body', { color: COLORS.faint });
      else {
        const a = answers.get(p.id);
        if (type === 'yesno') {
          // YES: solid chip with a check; NO: outlined chip with a cross. Shape carries the meaning, not color.
          const cw = w * 0.72, ch = clamp(h * 0.26, 54, 92), cx = x + w / 2 - cw / 2, top = cy - ch / 2;
          ctx.beginPath(); ctx.roundRect(cx, top, cw, ch, ch / 2);
          if (a) { ctx.fillStyle = COLORS.fg; ctx.fill(); } else { ctx.lineWidth = 3; ctx.strokeStyle = COLORS.fg; ctx.stroke(); }
          const col = a ? COLORS.bg : COLORS.fg, s = ch * 0.2, ix = cx + ch * 0.55, iy = top + ch / 2;
          ctx.lineWidth = Math.max(3, ch * 0.07); ctx.lineCap = 'round'; ctx.strokeStyle = col; ctx.beginPath();
          if (a) { ctx.moveTo(ix - s, iy); ctx.lineTo(ix - s * 0.2, iy + s * 0.8); ctx.lineTo(ix + s, iy - s * 0.8); }
          else { ctx.moveTo(ix - s * 0.8, iy - s * 0.8); ctx.lineTo(ix + s * 0.8, iy + s * 0.8); ctx.moveTo(ix + s * 0.8, iy - s * 0.8); ctx.lineTo(ix - s * 0.8, iy + s * 0.8); }
          ctx.stroke();
          ui.text(a ? 'YES' : 'NO', cx + cw / 2 + ch * 0.25, iy + 2, 'title', { size: ch * 0.5, weight: 900, color: col });
        } else if (type === 'point') {
          const target = api.players.get(a);
          ui.text('picked', x + w / 2, cy - h * 0.13, 'caption', { color: COLORS.dim });
          if (target) ui.avatar(target, x + w / 2, cy + h * 0.02, ar * 0.9);
          ui.text(nameOf(a), x + w / 2, cy + h * 0.02 + ar * 0.9 + ui.type('heading') * 0.6, 'heading', { color: target ? ui.deep(target.color) : COLORS.fg, maxW: w - 24 });
        } else {
          ui.text(String(a), x + w / 2, cy - h * 0.03, 'display', { size: clamp(h * 0.26, 54, 104) });
          const bw = w - 40, by = y + h - clamp(h * 0.12, 26, 44);
          ctx.fillStyle = COLORS.hair; ctx.beginPath(); ctx.roundRect(x + 20, by, bw, 10, 5); ctx.fill();
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.roundRect(x + 20, by, Math.max(10, bw * a / 10), 10, 5); ctx.fill();
        }
      }
      // votes received: small discs in the voters' colors
      if (o.votes?.length) {
        const r = clamp(h * 0.035, 7, 12), total = o.votes.length * r * 2.6;
        o.votes.forEach((v, i) => { ctx.beginPath(); ctx.arc(x + w / 2 - total / 2 + r * 1.3 + i * r * 2.6, y + h + r * 2.2 + ui.lift, r, 0, Math.PI * 2); ctx.fillStyle = v.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = COLORS.ink; ctx.stroke(); });
      }
      ctx.restore();
      if (o.stamp > 0) {
        const k = ui.ease.back(o.stamp), sw = w * 0.82, sh = clamp(h * 0.2, 44, 76);
        ctx.save();
        ctx.translate(x + w / 2, y + 2); ctx.rotate(-0.06); // on the top edge, so the Faker's answer stays readable
        ctx.scale(1.6 - 0.6 * k, 1.6 - 0.6 * k);
        ctx.globalAlpha = clamp(o.stamp * 3, 0, 1);
        // a rubber stamp: accent ink, a double border, pressed onto the card
        ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 8);
        ctx.fillStyle = 'rgba(247,241,227,0.92)'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = A(); ctx.stroke();
        ctx.beginPath(); ctx.roundRect(-sw / 2 + 7, -sh / 2 + 7, sw - 14, sh - 14, 4); ctx.lineWidth = 1.5; ctx.stroke();
        ui.text('FAKER', 0, 2, 'title', { size: sh * 0.56, weight: 900, color: A(), tracking: 0.12 });
        ctx.restore();
      }
    }
    function answerRow(t, extra) {
      const list = inGame(), g = ui.gutter, gap = clamp(api.W * 0.018, 14, 32);
      const w = Math.min(api.W * 0.22, (api.W - g * 2 - gap * (list.length - 1)) / list.length), h = clamp(api.H * 0.32, 210, 360);
      const y = api.H * 0.35, x0 = api.W / 2 - (list.length * w + (list.length - 1) * gap) / 2;
      list.forEach((p, i) => answerCard(p, x0 + i * (w + gap), y, w, h, extra?.(p, i) || {}));
      return { y, h };
    }
    function promptBlock() {
      ui.text('The prompt was', api.W / 2, api.H * 0.145, 'caption', { color: A(), shadow: true });
      ui.text(prompt, api.W / 2, api.H * 0.225, 'heading', { wrap: true, maxW: Math.min(api.W * 0.72, 1300), lh: 1.15, shadow: true });
    }

    return {
      get phase() { return phase; },
      get faker() { return faker; },
      get prompt() { return prompt; },
      get type() { return type; },
      get round() { return round; },
      answers, votes,
      advance,
      onInput,

      onJoin(p) { if (roster.includes(p.id)) api.card(p.id, cardFor(p)); },
      onLeave(p) {
        if (!roster.includes(p.id)) return;
        roster = roster.filter(id => id !== p.id);
        answers.delete(p.id); ready.delete(p.id); votes.delete(p.id);
        if (phase === 'lobby' || phase === 'final') return;
        if (p.id === faker && phase !== 'caseover') { caseResult = `${p.name} left. They were the Faker!`; abort(`${p.name} left`); }
        else if (inGame().length < 3) abort(`${p.name} left. Not enough players.`);
      },

      update(dt, t) {
        if (phaseLen && t - phaseT >= phaseLen) advance();
        if (phase === 'answer' && phaseLen - (t - phaseT) < 3.2 && Math.floor(t) !== lastTick) { lastTick = Math.floor(t); snd.tick.play({ vol: 0.7 }) || audio.tone(1000, 0.06, 'square', 0.1); }
        if (phase === 'verdict') verdictSounds(t - phaseT);
        if (phase !== 'lobby' && phase !== 'final' && t - lastSync > 1.5) syncCards();
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, cx = W / 2, el = t - phaseT;
        // the lineup wall under its lamp, washed onto the paper so ink text and cards read on it; anchored at the top center
        ui.paper(0, 0, W, H);
        if (!ui.cover(art.bg, 0, 0, W, H, { fx: 0.5, fy: 0, tx: phase === 'lobby' ? ui.safe.cx : W / 2, ty: 0, alpha: 0.55 })) {
          ctx.strokeStyle = 'rgba(42,36,32,0.12)'; ctx.lineWidth = 1.5; // fallback: the lineup's height lines in pencil
          for (let y = H * 0.18; y < H; y += H * 0.075) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        }

        if (phase === 'lobby') {
          const n = [...api.players.values()].filter(isPhone).length;
          const pulse = ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
          // the usual suspects, shoulder to shoulder; one of them is not like the others
          const mh = clamp(H * 0.21, 120, 250), top = Math.max(ui.gutter * 0.6, H * 0.04);
          if (LINEUP.every(ui.ready)) {
            const ws = LINEUP.map(img => mh * img.naturalWidth / img.naturalHeight), overlap = mh * 0.08;
            let x = ui.safe.cx - (ws.reduce((a, b) => a + b, 0) - overlap * (ws.length - 1)) / 2;
            LINEUP.forEach((img, i) => {
              const k = ui.ease.out((t - phaseT - i * 0.1) / 0.6), shifty = i === 2 && !ui.reducedMotion;
              const bob = ui.reducedMotion ? 0 : Math.sin(t * 1.6 + i * 1.3) * mh * 0.015;
              ui.sprite(img, x + ws[i] / 2, top + mh / 2 + bob + (1 - k) * 30, ws[i], { alpha: k, rot: shifty ? Math.sin(t * 0.9) * 0.04 : 0 });
              x += ws[i] - overlap;
            });
          }
          const box = ui.lobby({
            y: top + mh + ui.gutter * 0.6,
            title: 'Blend In', accent: A(),
            tagline: 'Everyone gets the same secret prompt on their phone, except the Faker. Answer together, argue, then vote out the Faker.',
            status: n >= 3 ? `${n} players ready · press START on a phone` : `${n} of 3 phones joined · scan the QR code`,
            statusColor: n >= 3 ? COLORS.fg : COLORS.dim, statusAlpha: n >= 3 ? pulse : 1,
          });
          ui.hints([['Space', 'Start · skip a timer'], ['Esc', 'Menu']], { x: ui.safe.cx, y: box.y + box.h + ui.gutter * 0.5 });
          ui.playerStrip([...api.players.values()].filter(isPhone), { leader: false });
          return;
        }
        if (phase === 'final') {
          ui.results(inGame().map(p => ({ p, score: P(p).score })), el, { title: 'Final scores', accent: A(), empty: 'Nobody scored. Rematch?' });
          if (el > 2) ui.hints([['PLAY AGAIN', 'on a phone'], ['Space', 'Play again'], ['Esc', 'Menu']], { alpha: ui.ease.out((el - 2) / 0.4) });
          return;
        }

        header();
        phaseTimer(t);
        const ty = TYPES[type];
        if (phase === 'brief') {
          ui.text(ty.name, cx, H * 0.3, 'display', { color: A(), size: ui.type('display') * 1.2 });
          ui.text('Read your phone. Keep it hidden.', cx, H * 0.3 + ui.type('display') * 0.95, 'heading');
          ui.text('One of you did not get the prompt…', cx, H * 0.3 + ui.type('display') * 0.95 + ui.type('heading') * 1.3, 'body', { color: COLORS.dim });
          strip();
        } else if (phase === 'answer') {
          const left = phaseLen - el;
          ui.text(ty.name, cx, H * 0.15, 'caption', { color: A(), shadow: true });
          ui.text(ty.how, cx, H * 0.15 + ui.type('heading') * 1.1, 'heading', { shadow: true });
          ui.timer(left, phaseLen, { mode: 'hero', x: cx, y: H * 0.52, warnAt: 3, accent: A() });
          strip({ badge: p => answers.has(p.id), dim: p => !answers.has(p.id) });
        } else if (phase === 'discuss' || phase === 'vote') {
          promptBlock();
          const row = answerRow(t);
          const below = row.y + row.h + clamp(H * 0.08, 48, 90);
          if (phase === 'discuss') {
            ui.text('Who faked it? Make them explain their answer.', cx, below, 'heading');
            strip({ badge: p => ready.has(p.id) });
          } else {
            ui.text('Vote now on your phone', cx, below, 'heading', { color: A() });
            strip({ badge: p => votes.has(p.id), dim: p => !votes.has(p.id) });
          }
        } else if (phase === 'verdict') {
          promptBlock();
          // Reveal: votes drop in one by one, then the Faker gets stamped and everyone else fades.
          const voters = new Map();
          let i = 0;
          for (const [v, target] of votes) { if (!voters.has(target)) voters.set(target, []); voters.get(target).push({ p: api.players.get(v), at: 0.2 + i++ * 0.15 }); }
          const stampAt = 0.4 + votes.size * 0.15 + 0.4, s = clamp((el - stampAt) / 0.35, 0, 1);
          const row = answerRow(t, p => ({
            votes: (voters.get(p.id) || []).filter(v => v.p && el > v.at).map(v => v.p),
            stamp: p.id === faker ? s : 0,
            scale: p.id === faker ? 1 + 0.06 * ui.ease.out(s) : 1,
            ring: p.id === faker && s > 0 ? COLORS.fg : null,
            dim: p.id !== faker ? 1 - 0.6 * ui.ease.out(s) : 1,
          }));
          if (el > stampAt + 0.3) {
            const a = ui.ease.out((el - stampAt - 0.3) / 0.4), y = row.y + row.h + clamp(H * 0.1, 56, 110);
            const label = roundResult.caught ? 'CAUGHT' : 'GOT AWAY', bh = clamp(H * 0.055, 40, 60), bw = ui.measure(label, 'label', { weight: 900 }) + bh * 1.2;
            ctx.save(); ctx.globalAlpha = a;
            ctx.beginPath(); ctx.roundRect(cx - bw / 2, y - bh * 1.35, bw, bh, bh / 2);
            if (roundResult.caught) { ctx.fillStyle = COLORS.fg; ctx.fill(); } else { ctx.lineWidth = 3; ctx.strokeStyle = A(); ctx.stroke(); }
            ctx.restore();
            ui.text(label, cx, y - bh * 0.85, 'label', { weight: 900, color: roundResult.caught ? COLORS.bg : A(), alpha: a });
            ui.text(roundResult.text, cx, y + bh * 0.25, 'heading', { wrap: true, maxW: W * 0.8, alpha: a });
          }
          strip();
        } else if (phase === 'caseover') {
          // the Faker takes a bow, under the timer and above the verdict, with the detective's magnifying glass on him
          const sk = ui.ease.back(el / 0.6), sh = clamp(H * 0.2, 120, 250), ty = H * 0.44, fy = ty - ui.type('display') * 0.6 - sh * 0.52;
          if (ui.ready(art.faker)) {
            const fw = sh * art.faker.naturalWidth / art.faker.naturalHeight * Math.max(0, sk);
            ui.sprite(art.faker, cx, fy, fw, { rot: 0.05 });
            const gk = ui.ease.out((el - 0.35) / 0.5);
            if (gk > 0) ui.sprite(art.glass, cx + sh * (0.62 + 0.3 * (1 - gk)), fy - sh * 0.08, sh * 0.62, { alpha: gk, rot: -0.35 + (ui.reducedMotion ? 0 : Math.sin(t * 1.4) * 0.05) });
          }
          ui.text('Case closed', cx, ty, 'display', { color: A() });
          ui.text(caseResult, cx, ty + ui.type('display') * 1.05, 'heading', { wrap: true, maxW: Math.min(W * 0.75, 1300) });
          ui.text(fakerQueue.length ? 'Next Faker coming up…' : 'Final scores coming up…', cx, ty + ui.type('display') * 1.05 + ui.type('heading') * 2.2, 'body', { color: COLORS.dim });
          strip();
        }
      },

      destroy() { api.showJoin(false); for (const id of roster) api.card(id, null); },
    };
  },
};
