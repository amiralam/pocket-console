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
    config: { inputs: [], buttons: [{ id: 'yes', label: 'YES', color: '#3ddc97' }, { id: 'no', label: 'NO', color: '#ff4d6d' }] },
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
    const { ctx, audio } = api;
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
    function layout(patch) { api.setConfig({ buttons: [], inputs: [], ...patch }); syncCards(); }
    const nameButtons = () => inGame().map(p => ({ id: 'p:' + p.id, label: p.name, color: p.color }));

    // ---------------- flow ----------------
    function go(next, len = 0) { phase = next; phaseT = api.now(); phaseLen = len; }

    function startGame() {
      roster = [...api.players.values()].filter(isPhone).map(p => p.id);
      if (roster.length < 3) { api.toast('Blend In needs at least 3 phones', '#ff4d6d'); return; }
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
      audio.tone(440, 0.15, 'triangle', 0.2); audio.tone(660, 0.2, 'triangle', 0.2, null, 0.12);
    }

    function startAnswer() {
      const ty = TYPES[type];
      go('answer', ty.answerTime);
      layout({ title: ty.name, hint: ty.how, ...ty.config, ...(type === 'point' ? { buttons: nameButtons() } : {}) });
      audio.tone(880, 0.25, 'square', 0.12);
    }

    function startDiscuss() {
      // Dial answers lock to the last value; shake answers become a 0-10 level.
      if (type === 'shake') for (const p of inGame()) answers.set(p.id, Math.min(10, Math.round((p.game.shakeSum || 0) / 2)));
      go('discuss', T.discuss);
      layout({ title: 'Discuss', hint: 'Compare answers on the laptop. Who does not fit?', buttons: [{ id: 'ready', label: 'READY TO VOTE' }] });
      [0, 3, 7].forEach((s, i) => audio.tone(523 * 2 ** (s / 12), 0.25, 'triangle', 0.18, null, i * 0.09));
    }

    function startVote() {
      go('vote', T.vote);
      layout({ title: 'Vote', hint: 'Tap the player you think is the Faker.', buttons: nameButtons() });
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
        audio.tone(330, 0.5, 'sawtooth', 0.15, 160);
      } else {
        if (f) { P(f).score += PTS.survive; api.score(faker, P(f).score); }
        const accused = leaders.length === 1 ? `${nameOf(leaders[0])} took the blame.` : 'The vote was split.';
        roundResult = { caught: false, text: `${accused} The Faker got away this round (+${PTS.survive}).`, tally };
        audio.tone(660, 0.15, 'triangle', 0.2); audio.tone(990, 0.3, 'triangle', 0.2, null, 0.12);
      }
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
      [0, 4, 7, 12].forEach((s, i) => audio.tone(392 * 2 ** (s / 12), 0.3, 'triangle', 0.18, null, i * 0.1));
    }

    function abort(why) {
      api.toast(why, '#ff4d6d');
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
        audio.tone(500 + votes.size * 80, 0.08, 'sine', 0.15);
        if (inGame().every(q => votes.has(q.id))) resolveVote();
      }
    }

    // ---------------- drawing ----------------
    function txt(s, x, y, size, color = '#fff', align = 'center', weight = 800) {
      ctx.font = `${weight} ${size}px -apple-system, system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.fillStyle = color; ctx.fillText(s, x, y);
    }
    function wrap(s, x, y, maxW, size, color = '#fff', lineH = size * 1.25) {
      ctx.font = `800 ${size}px -apple-system, system-ui, sans-serif`;
      const lines = []; let line = '';
      for (const w of s.split(' ')) { const tryL = line ? line + ' ' + w : w; if (ctx.measureText(tryL).width > maxW && line) { lines.push(line); line = w; } else line = tryL; }
      lines.push(line);
      lines.forEach((l, i) => txt(l, x, y + (i - (lines.length - 1) / 2) * lineH, size, color));
    }
    function timer(W) {
      if (!phaseLen) return;
      const left = Math.max(0, phaseLen - (api.now() - phaseT));
      txt(String(Math.ceil(left)), W - 60, 50, 44, left < 4 ? '#ff4d6d' : '#fff');
    }
    function answerChip(p, x, y, w, h) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.strokeStyle = p.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.fill(); ctx.stroke();
      txt(p.name, x + w / 2, y + 34, 26, p.color);
      const a = answers.get(p.id);
      if (!answers.has(p.id)) { txt('no answer', x + w / 2, y + h / 2 + 20, 28, '#8b90c0', 'center', 600); return; }
      if (type === 'yesno') txt(a ? 'YES' : 'NO', x + w / 2, y + h / 2 + 20, 64, a ? '#3ddc97' : '#ff4d6d');
      else if (type === 'point') { txt('picked', x + w / 2, y + h / 2, 20, '#8b90c0', 'center', 600); txt(nameOf(a), x + w / 2, y + h / 2 + 40, 40, api.players.get(a)?.color ?? '#fff'); }
      else {
        txt(String(a), x + w / 2, y + h / 2 + 10, 64, '#fff');
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 20, y + h - 36, w - 40, 12);
        ctx.fillStyle = p.color; ctx.fillRect(x + 20, y + h - 36, (w - 40) * a / 10, 12);
      }
    }
    function roster_(W, H, mark) {
      const list = inGame(), w = Math.min(220, (W - 80) / Math.max(1, list.length) - 16);
      list.forEach((p, i) => {
        const x = W / 2 + (i - (list.length - 1) / 2) * (w + 16);
        ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.beginPath(); ctx.roundRect(x - w / 2, H - 92, w, 64, 14); ctx.fill();
        txt(`${p.name}  ${P(p).score}`, x, H - 70, 20, p.color);
        txt(mark ? mark(p) : '', x, H - 44, 16, '#8b90c0', 'center', 600);
      });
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
        if (phase === 'answer' && phaseLen - (t - phaseT) < 3.2 && Math.floor(t) !== lastTick) { lastTick = Math.floor(t); audio.tone(1000, 0.06, 'square', 0.1); }
        if (phase !== 'lobby' && phase !== 'final' && t - lastSync > 1.5) syncCards();
      },

      draw(ctx, t) {
        const W = api.W, H = api.H, cx = W / 2;
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#2a1240'); g.addColorStop(1, '#0b0e2a');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        if (phase !== 'lobby' && phase !== 'final') txt(`Case ${caseNo} of ${caseNo + fakerQueue.length}  ·  Round ${round} of ${ROUNDS_PER_CASE}`, 30, 40, 20, '#8b90c0', 'left', 600);
        timer(W);

        if (phase === 'lobby') {
          const lx = W > 900 ? (W - 340) / 2 : cx;
          txt('BLEND IN', lx, H * 0.24, 84, '#fff');
          wrap('Everyone gets the same secret prompt on their phone. Except one: the Faker. Answer together, argue, then vote out the Faker.', lx, H * 0.4, Math.min(640, W - 420), 22, '#c8cbf0');
          const n = [...api.players.values()].filter(isPhone).length;
          txt(n >= 3 ? `${n} players ready. Press START on a phone (or Space).` : `${n} of 3 phones joined. Scan the QR code to join.`, lx, H * 0.58, 22, n >= 3 ? '#3ddc97' : '#ffd23f', 'center', 700);
          txt('Laptop: Space skips the current timer · Esc for menu', lx, H * 0.66, 16, '#8b90c0', 'center', 600);
          return;
        }
        if (phase === 'final') {
          txt('FINAL SCORES', cx, H * 0.16, 56);
          inGame().sort((a, b) => P(b).score - P(a).score).forEach((p, i) => txt(`${i + 1}.  ${p.name}   ${P(p).score}`, cx, H * 0.3 + i * 64, 42, p.color));
          txt('Press PLAY AGAIN on a phone (or Space) · Esc for menu', cx, H * 0.85, 20, '#8b90c0', 'center', 600);
          return;
        }

        const ty = TYPES[type];
        if (phase === 'brief') {
          txt(ty.name.toUpperCase(), cx, H * 0.3, 72, '#ffd23f');
          txt('Read your phone. Keep it hidden.', cx, H * 0.45, 32);
          txt('One of you did not get the prompt...', cx, H * 0.53, 22, '#8b90c0', 'center', 600);
          roster_(W, H);
        } else if (phase === 'answer') {
          const left = phaseLen - (t - phaseT);
          txt(ty.name.toUpperCase(), cx, H * 0.2, 48, '#ffd23f');
          txt(ty.how, cx, H * 0.3, 26);
          txt(String(Math.max(1, Math.ceil(left))), cx, H * 0.52, 160 + (left % 1) * 30, left < 3 ? '#ff4d6d' : '#fff');
          roster_(W, H, p => answers.has(p.id) ? 'answered' : 'thinking...');
        } else if (phase === 'discuss' || phase === 'vote' || phase === 'verdict') {
          txt('THE PROMPT WAS', cx, 90, 18, '#8b90c0', 'center', 700);
          wrap(prompt, cx, 140, Math.min(1000, W - 160), 32, '#ffd23f');
          const list = inGame(), w = Math.min(240, (W - 80) / list.length - 20), h = 200, y = H * 0.32;
          list.forEach((p, i) => answerChip(p, cx + (i - (list.length - 1) / 2) * (w + 20) - w / 2, y, w, h));
          if (phase === 'discuss') {
            txt('Who faked it? Make them explain their answer.', cx, y + h + 60, 30);
            roster_(W, H, p => ready.has(p.id) ? 'ready to vote' : '');
          } else if (phase === 'vote') {
            txt('VOTE NOW on your phone', cx, y + h + 60, 36, '#ff4d6d');
            roster_(W, H, p => votes.has(p.id) ? 'voted' : '...');
          } else {
            wrap(roundResult.text, cx, y + h + 70, W - 160, 34, roundResult.caught ? '#3ddc97' : '#ff4d6d');
            roster_(W, H, p => `${roundResult.tally.get(p.id) || 0} vote(s)`);
          }
        } else if (phase === 'caseover') {
          txt('CASE CLOSED', cx, H * 0.3, 64, '#ffd23f');
          wrap(caseResult, cx, H * 0.45, W - 160, 34);
          txt(fakerQueue.length ? 'Next Faker coming up...' : 'Final scores coming up...', cx, H * 0.58, 22, '#8b90c0', 'center', 600);
          roster_(W, H);
        }
      },

      destroy() { api.showJoin(false); for (const id of roster) api.card(id, null); },
    };
  },
};
