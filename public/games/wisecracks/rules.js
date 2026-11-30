// Wisecracks rules: pure functions, no globals, rnd injectable, so test/wisecracks.mjs can run them in Node.

import { shuffle } from '../../console/deck.js';

export const MAX_ANSWER = 45;  // characters for a round answer; fits two lines on a phone button
export const MAX_TRICK = 30;   // characters for each of the three answers in the Hat Trick
export const TRICK = 3;        // answers each player writes in the Hat Trick, and votes each player gives
export const PTS = { vote: 100, win: 100, sweep: 200, trick: 200 }; // vote, win and sweep times the round number

// A short list of strong words the family filter hides. It masks whole words only, so "class" and
// "Scunthorpe" pass. It is a floor, not a guarantee: the host can still skip a matchup with Space.
const BAD = ['fuck', 'fucking', 'fucker', 'fucked', 'shit', 'shitty', 'bullshit', 'cunt', 'bitch', 'bitches', 'bastard', 'asshole',
  'arsehole', 'dick', 'dickhead', 'cock', 'pussy', 'twat', 'wanker', 'motherfucker', 'slut', 'whore', 'prick', 'bollocks', 'piss'];
const BAD_RE = new RegExp(`\\b(${BAD.join('|')})\\b`, 'gi');

// Cleans what a player typed: single spaces, no control characters, at most `max` characters, strong words masked.
export function clean(text, max = MAX_ANSWER) {
  return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
    .replace(BAD_RE, w => w[0] + '*'.repeat(w.length - 1));
}

// The form two answers are compared in, to spot a jinx: lower case, letters and digits only, no leading article.
export const normalize = text => clean(text, 999).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(a|an|the) /, '').replace(/ /g, '');

// Who answers which prompt in a round: every player gets exactly two prompts, and every prompt goes to two
// different players, so there are as many matchups as players. Players sit in a shuffled ring and each
// prompt goes to two neighbours. Returns [[idA, idB], ...].
export function pairUp(ids, rnd = Math.random) {
  const ring = shuffle([...ids], rnd);
  if (ring.length < 3) return [];
  return ring.map((id, i) => [id, ring[(i + 1) % ring.length]]);
}

// Scores one matchup. answers: [textA, textB] ('' if missing); votes: [voterId, 0|1] entries; mult: round number.
// Returns { pts: [a, b], win: 0|1|-1 (tie), sweep, jinx, forfeit }.
// - Both answers the same: a jinx, nobody scores.
// - One missing: the other wins by forfeit, with the win bonus only.
// - Otherwise PTS.vote per vote, PTS.win to the side with more votes, and PTS.sweep instead when it took
//   every vote and at least two people voted.
export function scoreMatch(answers, votes, mult = 1) {
  const [a, b] = answers.map(s => !!normalize(s || ''));
  const out = { pts: [0, 0], win: -1, sweep: false, jinx: false, forfeit: false, n: [0, 0] };
  if (!a && !b) return out;
  if (!a || !b) { out.forfeit = true; out.win = a ? 0 : 1; out.pts[out.win] = PTS.win * mult; return out; }
  if (normalize(answers[0]) === normalize(answers[1])) { out.jinx = true; return out; }
  for (const [, side] of votes) if (side === 0 || side === 1) out.n[side]++;
  out.pts = out.n.map(k => k * PTS.vote * mult);
  if (out.n[0] !== out.n[1]) {
    out.win = out.n[0] > out.n[1] ? 0 : 1;
    out.sweep = out.n[1 - out.win] === 0 && out.n[out.win] >= 2;
    out.pts[out.win] += (out.sweep ? PTS.sweep : PTS.win) * mult;
  }
  return out;
}

// Whether a matchup needs a vote: both answered and they are not the same.
export const needsVote = answers => answers.every(s => normalize(s || '')) && normalize(answers[0]) !== normalize(answers[1]);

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
