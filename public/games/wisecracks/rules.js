// Wisecracks rules: pure functions, no globals, rnd injectable, so test/wisecracks.mjs can run them in Node.

import { shuffle } from '../../console/deck.js';

export const MAX_ANSWER = 45;  // characters for a round answer; fits two lines on a phone button
export const MAX_TRICK = 30;   // characters for each of the three answers in the Hat Trick
export const TRICK = 3;        // answers each player writes in the Hat Trick, and votes each player gives
export const PTS = { vote: 100, win: 100, sweep: 200, trick: 200 }; // vote, win and sweep times the round number

// The family filter. It is a floor, not a guarantee: the host can also hide any answer by clicking it.
// - WORDS are hidden as whole words only, because they are also parts of innocent words ("prick" in "prickly").
// - STEMS are hidden wherever they appear in a word ("shithead"), except in the SAFE words that contain them.
// - Look-alike spellings are caught too: "f.u.c.k", "f u c k", "sh1t", "$hit".
const WORDS = ['ass', 'arse', 'asshole', 'arsehole', 'bastard', 'bollocks', 'cock', 'dick', 'dickhead', 'piss', 'prick', 'pussy',
  'fag', 'fags', 'spic', 'kike', 'tranny', 'paki', 'coon'];
const STEMS = ['fuck', 'shit', 'cunt', 'bitch', 'wank', 'twat', 'slut', 'whore', 'nigg', 'faggot', 'retard'];
const SAFE = ['scunthorpe', 'shiitake', 'shitake', 'swank', 'snigg', 'niggl', 'niggard', 'retardant'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const letters = w => [...w.toLowerCase()].map(c => LEET[c] ?? c).join('').replace(/[^a-z]/g, '');
function rude(w) {
  const l = letters(w);
  if (!l) return false;
  if (WORDS.includes(l)) return true;
  return STEMS.some(st => l.includes(st)) && !SAFE.some(ok => l.includes(ok));
}
// "S***": the first letter stays, the other letters and digits become stars, punctuation stays.
const star = w => { let first = true; return w.replace(/[\p{L}\p{N}@$!]/gu, c => (first ? (first = false, c) : '*')); };

// Masks rude words in text that has already been tidied.
export function mask(text) {
  // a word spelled out one letter at a time: "f u c k", "s-h-i-t"
  text = text.replace(/(?<![\p{L}\p{N}])(?:[\p{L}\p{N}@$](?:[ .\-_*]+|$)){3,}/gu, run => rude(run) ? star(run.trimEnd()) + run.slice(run.trimEnd().length) : run);
  return text.replace(/[^\s]+/g, w => (rude(w) ? star(w) : w));
}

// What a player typed, tidied: single spaces, no control characters, at most `max` characters. Not masked.
export const tidy = (text, max = MAX_ANSWER) =>
  String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// What a player typed, ready to show: tidied and masked.
export const clean = (text, max = MAX_ANSWER) => mask(tidy(text, max));

// The form two answers are compared in, to spot a jinx: lower case, no accents, punctuation or leading article.
// Emoji count as content. An answer that is only punctuation ("?!") is compared as typed. '' means no answer.
// Pass the unmasked text: masked, "shit" and "slut" would both read "s***" and look the same.
export function answerKey(text) {
  const t = tidy(text, 999);
  if (!t) return '';
  const k = t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\p{Extended_Pictographic}]+/gu, ' ')
    .trim().replace(/^(a|an|the) /, '').replace(/ /g, '');
  return k || t.toLowerCase().replace(/ /g, '');
}

// Who answers which prompt in a round: every player gets exactly two prompts, and every prompt goes to two
// different players, so there are as many matchups as players. Players sit in a shuffled ring and each
// prompt goes to two neighbours. Returns [[idA, idB], ...].
export function pairUp(ids, rnd = Math.random) {
  const ring = shuffle([...ids], rnd);
  if (ring.length < 3) return [];
  return ring.map((id, i) => [id, ring[(i + 1) % ring.length]]);
}

// Scores one matchup. answers: [textA, textB], unmasked, '' if missing or hidden by the host;
// votes: [voterId, 0|1] entries; mult: round number.
// Returns { kind, pts: [a, b], win: 0|1|-1 (none), sweep, n: [votes for a, votes for b] }, where kind is:
// - 'empty': nobody answered, nobody scores;
// - 'forfeit': one side answered, and it wins with the win bonus only;
// - 'jinx': both wrote the same answer, nobody scores;
// - 'vote': PTS.vote per vote, PTS.win to the side with more votes, and PTS.sweep instead when it took every
//   vote and at least two people voted.
export function scoreMatch(answers, votes, mult = 1) {
  const keys = answers.map(answerKey);
  const out = { kind: 'vote', pts: [0, 0], win: -1, sweep: false, n: [0, 0] };
  if (!keys[0] && !keys[1]) return { ...out, kind: 'empty' };
  if (!keys[0] || !keys[1]) { const win = keys[0] ? 0 : 1; out.pts[win] = PTS.win * mult; return { ...out, kind: 'forfeit', win }; }
  if (keys[0] === keys[1]) return { ...out, kind: 'jinx' };
  for (const [, side] of votes) if (side === 0 || side === 1) out.n[side]++;
  out.pts = out.n.map(k => k * PTS.vote * mult);
  if (out.n[0] !== out.n[1]) {
    out.win = out.n[0] > out.n[1] ? 0 : 1;
    out.sweep = out.n[1 - out.win] === 0 && out.n[out.win] >= 2;
    out.pts[out.win] += (out.sweep ? PTS.sweep : PTS.win) * mult;
  }
  return out;
}

// Whether a matchup needs a vote: both answered (unmasked text) and the answers are not the same.
export const needsVote = answers => { const [a, b] = answers.map(answerKey); return !!a && !!b && a !== b; };

// The Hat Trick: every voter hands out TRICK votes among the other players' entries (more than one to the same
// entry is fine). votes: Map voterId -> [authorId, ...]. Returns Map authorId -> votes received.
export function tallyTrick(votes) {
  const got = new Map();
  for (const [voter, list] of votes) for (const id of list) if (id !== voter) got.set(id, (got.get(id) || 0) + 1);
  return got;
}

// Whether `voter` may give another Hat Trick vote to `author`.
export const canTrickVote = (votes, voter, author, authors) =>
  voter !== author && authors.includes(author) && (votes.get(voter)?.length || 0) < TRICK;
