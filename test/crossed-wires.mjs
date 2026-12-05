// Unit test for Crossed Wires: the question pairs and the rules (public/games/crossed-wires/rules.js). No browser needed.
// Usage: npm test (runs this before the end-to-end test)

import { PAIRS } from '../public/games/crossed-wires/prompts.js';
import { ROUNDS, ME, PTS, pickOdd, tally, scoreRound } from '../public/games/crossed-wires/rules.js';
import { mask } from '../public/console/words.js';

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); }
const rng = (s = 1) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the question pairs ----
check('there are at least 100 question pairs', PAIRS.length >= 100, String(PAIRS.length));
check('every pair has a unique id and two different questions',
  new Set(PAIRS.map(p => p.id)).size === PAIRS.length && PAIRS.every(p => p.id && p.q && p.odd && p.q !== p.odd));
const qs = PAIRS.flatMap(p => [p.q, p.odd]);
const long = qs.filter(q => q.length > 75);
check('every question fits a phone card (75 characters or less)', !long.length, long.join(' | '));
check('no question trips the family filter', qs.every(q => mask(q) === q), qs.filter(q => mask(q) !== q).join(' | '));
check('no main question appears twice', new Set(PAIRS.map(p => p.q.toLowerCase())).size === PAIRS.length);

// ---- dealing the odd question ----
const ids = ['a', 'b', 'c', 'd'];
{
  const r = rng(7), turns = new Map(), seen = [];
  for (let i = 0; i < 400; i++) { const id = pickOdd(ids, turns, r); turns.set(id, (turns.get(id) || 0) + 1); seen.push(id); }
  const n = ids.map(id => turns.get(id)), spread = Math.max(...n) - Math.min(...n);
  check('the odd question goes round evenly over many rounds', spread <= 6, n.join(','));
  // over a 5-round game, can anyone get it twice? (that is the point: nobody can count their way to the answer)
  let twice = 0;
  for (let g = 0; g < 200; g++) { const t = new Map(); for (let k = 0; k < ROUNDS; k++) { const id = pickOdd(ids.slice(0, 3), t, r); t.set(id, (t.get(id) || 0) + 1); } if ([...t.values()].some(v => v >= 3)) twice++; }
  check('the dealing is weighted, not a queue: a player sometimes gets it 3 times in 5 rounds', twice > 0 && twice < 200, String(twice));
}
check('players with fewer odd turns are more likely to get it', (() => {
  const r = rng(3), turns = new Map([['a', 2], ['b', 2], ['c', 0]]); let c = 0;
  for (let i = 0; i < 600; i++) if (pickOdd(['a', 'b', 'c'], turns, r) === 'c') c++;
  return c > 300; // 4 of 6 weight
})());
check('pickOdd with no players returns null', pickOdd([]) === null);

// ---- tallying and scoring ----
const V = o => new Map(Object.entries(o));
check('a self-claim and a vote for yourself are not accusations', JSON.stringify([...tally(V({ a: ME, b: 'b', c: 'a', d: 'a' }))]) === '[["a",2]]');
{
  const r = scoreRound({ ids, odd: 'a', votes: V({ b: 'a', c: 'a', d: 'b', a: 'c' }) });
  check('caught: the odd one got the most votes, each catcher scores, the odd one scores nothing',
    r.kind === 'caught' && r.pts.get('b') === PTS.catch && r.pts.get('c') === PTS.catch && r.pts.get('d') === 0 && r.pts.get('a') === 0 && r.catchers.join() === 'b,c', JSON.stringify([...r.pts]));
}
{
  const r = scoreRound({ ids, odd: 'a', votes: V({ b: 'a', c: 'd', d: 'c', a: 'b' }) });
  check('a tie at the top means the odd one got away; the one catcher still scores',
    r.kind === 'escaped' && r.pts.get('a') === PTS.escape && r.pts.get('b') === PTS.catch, JSON.stringify([...r.pts]));
}
{
  const r = scoreRound({ ids, odd: 'a', votes: new Map() });
  check('nobody voted: the odd one got away', r.kind === 'escaped' && r.pts.get('a') === PTS.escape);
}
{
  const r = scoreRound({ ids, odd: 'a', votes: V({ a: ME, b: 'c', c: 'b', d: ME }) });
  check('"It was me!" pays the odd one the claim instead of the escape, not both; a wrong claim pays nothing',
    r.claimed && r.kind === 'escaped' && r.pts.get('a') === PTS.claim && r.pts.get('d') === 0, JSON.stringify([...r.pts]));
}
{
  const r = scoreRound({ ids, odd: 'a', votes: V({ a: ME, b: 'a', c: 'a', d: 'a' }), mult: 2 });
  check('the odd one can be caught and still score the claim; the final round doubles everything',
    r.kind === 'caught' && r.pts.get('a') === PTS.claim * 2 && r.pts.get('b') === PTS.catch * 2, JSON.stringify([...r.pts]));
}
{
  const r = scoreRound({ ids, odd: 'a', answered: false, votes: V({ b: 'a', c: 'a' }) });
  const g = scoreRound({ ids: ['b', 'c', 'd'], odd: 'a', votes: V({ b: 'a' }) });
  check('no answer from the odd one, or the odd one gone: the round is void and nobody scores',
    r.kind === 'void' && g.kind === 'void' && [...r.pts.values(), ...g.pts.values()].every(n => n === 0));
}
{
  const r = scoreRound({ ids: ['a', 'b', 'c'], odd: 'a', votes: V({ b: 'a', z: 'a' }) });
  check('votes from someone no longer in the round do not pay', !r.pts.has('z') && r.catchers.join() === 'b');
}

// ---- phones dropping out and coming back, against a stand-in console (no drawing) ----
{
  const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  const { default: game } = await import('../public/games/crossed-wires/game.js');
  const players = new Map(), cards = {}, noop = () => {};
  let buttons = [], config = {}, t = 0;
  const ui = { COLORS: {}, PLAYER_COLORS: [], DRAWN_COLORS: [], castImage: noop, hit: (rs, pt) => rs.find(r => pt && pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) };
  const api = { players, now: () => t, W: 1440, H: 900, accent: '#000', ctx: {}, audio: { tone: noop, noise: noop, chord: noop }, ui,
    card: (id, c) => { cards[id] = c; }, feedback: noop, score: noop, setConfig: c => { config = c; buttons = (c.buttons || []).map(b => b.id); },
    sound: () => ({ play: () => false }), music: noop, musicLevel: noop, image: noop, showJoin: noop, toast: noop };
  const join = id => { const p = { id, name: id, color: '#000' }; players.set(id, p); return p; };
  const g = game.create(api);
  const leave = id => { const p = players.get(id); players.delete(id); g.onLeave(p); };
  const back = id => g.onJoin(join(id));
  const send = (id, m) => g.onInput(players.get(id), m);
  const tap = (id, button) => send(id, { t: 'button', button, down: true });
  const until = phase => { for (let i = 0; i < 20 && g.phase !== phase; i++) g.advance(); };
  const stamp = () => { until('unmask'); if (!g.cur.stamped) g.advance(); };
  const all = ['a', 'b', 'c', 'd'];
  all.forEach(join);

  // round 1: the odd one answers, drops before the vote and is back by the unmask
  tap('a', 'start'); until('write');
  const odd = g.cur.odd, rest = all.filter(id => id !== odd);
  for (const id of all) send(id, { t: 'text', text: 'hello ' + id });
  leave(odd); until('vote');
  check('the vote has a button for the odd one even while their phone is away', buttons.includes('v:' + odd) && buttons.includes('claim'), buttons.join());
  for (const id of rest) tap(id, 'v:' + odd);
  back(odd); stamp();
  check('they are back by the unmask, so they can be caught', g.cur.res.kind === 'caught', g.cur.res.kind);

  // round 2: a player who dropped before the round comes back in the middle of it and sits it out
  const late = rest[0], live = all.filter(id => id !== late);
  until('scores'); leave(late); until('write'); back(late);
  check('a player back mid-round is told they are in from the next round', /next round/.test(cards[late]?.text || ''), JSON.stringify(cards[late]));
  send(late, { t: 'text', text: 'me too' });
  check('their answer is not taken', !g.cur.answers.has(late));
  for (const id of live) send(id, { t: 'text', text: 'hi ' + id });
  check('nobody waits for them: once everyone dealt in has answered, the answers go up', g.phase === 'reveal', g.phase);
  until('vote'); tap(late, 'v:' + live[0]);
  check('their vote is not taken', !g.cur.votes.has(late));
  for (const id of live) tap(id, id === g.cur.odd ? 'claim' : 'v:' + g.cur.odd);
  check('the vote ends when everyone dealt in has voted', g.phase === 'unmask', g.phase);

  // after the stamp, a catcher leaves, then the host hides the odd answer: the void takes their points back too
  stamp();
  const catcher = live.find(id => id !== g.cur.odd), had = g.scoreOf(catcher);
  leave(catcher);
  g.hits.push({ id: g.cur.odd, x: 0, y: 0, w: 2000, h: 2000 }); // the odd answer's card, as if drawn
  g.onInput({ id: 'local' }, { t: 'aim', x: 0, y: 0 }); g.onInput({ id: 'local' }, { t: 'swing' });
  check('a re-score after a hide also reaches a player who has left since', g.cur.res.kind === 'void' && g.scoreOf(catcher) === had - PTS.catch * g.cur.mult, `${had} -> ${g.scoreOf(catcher)}`);

  // a full room of 8: everyone is dealt in, the talk runs longer, and the vote fits on a phone in two columns
  {
    const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    for (const id of eight) if (!players.has(id)) join(id);
    until('final'); tap('a', 'start'); until('write');
    check('all 8 phones are dealt into the round', g.cur.ids.length === 8, String(g.cur.ids.length));
    for (const id of eight) send(id, { t: 'text', text: 'hi ' + id });
    until('discuss'); t = 99; g.update(0, t);
    check('with 8 players the talk lasts 100 s, not 60', g.phase === 'discuss', g.phase);
    t = 101; g.update(0, t);
    check('and then the vote starts', g.phase === 'vote', g.phase);
    check('the 8-player vote has every name and IT WAS ME!, laid out in columns', buttons.length === 9 && config.stack === false, `${buttons.length} ${config.stack}`);
    t = 0;
    for (const id of ['e', 'f', 'g', 'h']) leave(id);
  }

  // too few players left: back to the lobby, and the secret question cards are cleared
  while (players.size > 2) leave([...players.keys()][0]);
  check('an abort to the lobby clears the secret question from every phone', g.phase === 'lobby' && [...players.keys()].every(id => cards[id] === null), JSON.stringify(cards));
}

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
