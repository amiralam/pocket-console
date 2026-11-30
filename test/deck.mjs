// Unit test for Blend In's prompt pool and deck dealing (public/console/deck.js, shared by the games). No browser needed.
// Usage: npm test (runs this before the end-to-end test)

import { deal, drawSaved } from '../public/console/deck.js';
import { PROMPTS } from '../public/games/blend-in/prompts.js';

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); }
// Seeded random (mulberry32), so a failure can be replayed.
const rng = (s = 1) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Deals n cards; the deck goes through a JSON round trip each time, as it does through localStorage.
function dealMany(n, ids, rnd, deck) { const out = []; for (let i = 0; i < n; i++) { const r = deal(deck, ids, rnd); out.push(r.id); deck = JSON.parse(JSON.stringify(r.deck)); } return { out, deck }; }

// ---- the prompt pool ----
const all = Object.values(PROMPTS).flat();
check('every round type has at least 60 prompts', Object.values(PROMPTS).every(l => l.length >= 60), Object.entries(PROMPTS).map(([k, l]) => `${k} ${l.length}`).join(', '));
check('no prompt appears twice', new Set(all).size === all.length);
const long = all.filter(p => p.length > 90);
check('every prompt fits on a phone (90 characters or less)', !long.length, long.join(' | '));

// ---- prompt decks ----
let ok = true, rnd = rng(7);
for (const [type, ids] of Object.entries(PROMPTS)) {
  const { out } = dealMany(ids.length * 3, ids, rnd);
  for (let k = 0; k < 3; k++) { const pass = out.slice(k * ids.length, (k + 1) * ids.length); if (new Set(pass).size !== ids.length) ok = false; }
  if (out.some((id, i) => i && id === out[i - 1])) ok = false;
}
check('no prompt repeats until its whole deck has been dealt', ok);

let edge = true;
for (let s = 1; s <= 300; s++) { const { out } = dealMany(6, ['a', 'b', 'c'], rng(s)); if (out.some((id, i) => i && id === out[i - 1])) edge = false; }
check('a reshuffled deck never starts with the card the last one ended on', edge);

// ---- round-type bag ----
const types = Object.keys(PROMPTS), seq = dealMany(400, types, rng(3)).out;
check('round type never repeats back to back', seq.every((t, i) => !i || t !== seq[i - 1]));
check('every round type comes up once per bag', Array.from({ length: 100 }, (_, k) => new Set(seq.slice(k * 4, k * 4 + 4)).size === 4).every(Boolean));
// Across case boundaries (every 3 rounds) the type bag keeps going, so there is no seam to check separately.

// ---- persistence ----
const ids = PROMPTS.yesno;
const first = dealMany(20, ids, rng(11));
const saved = JSON.stringify({ yesno: first.deck });                       // what localStorage holds
const rest = dealMany(ids.length - 20, ids, rng(12), JSON.parse(saved).yesno);
check('a saved deck picks up where it left off after a reload', new Set([...first.out, ...rest.out]).size === ids.length);

const grown = [...ids.slice(5), 'NEW 1', 'NEW 2'];                         // 5 prompts removed, 2 added
const after = dealMany(first.deck.left.filter(id => grown.includes(id)).length + 2, grown, rng(13), first.deck).out;
check('removed prompts are dropped and new ones join the remaining deck',
  !after.some(id => ids.slice(0, 5).includes(id)) && after.includes('NEW 1') && after.includes('NEW 2') && !after.some(id => first.out.includes(id)) && new Set(after).size === after.length);
const drawn = Array.from({ length: 6 }, () => drawSaved('test.decks', 'a', ['x', 'y', 'z'], rng(7))), other = drawSaved('test.decks', 'b', ['q'], rng(7));
check('drawSaved keeps each named deck going without localStorage', new Set(drawn.slice(0, 3)).size === 3 && new Set(drawn.slice(3)).size === 3 && other === 'q', drawn.join());
check('a corrupt saved deck starts fresh', [null, 'x', 5, { left: 'nope', known: 3 }].every(d => ids.includes(deal(d, ids).id)));

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
