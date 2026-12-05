// Tall Tales rules: pure functions, no globals, rnd injectable, so test/tall-tales.mjs can run them in Node.
// A fact is { q, a, alt?, decoys }: q has one "___" blank, a is the true answer, alt are other spellings of
// the truth, decoys are two house lies that fill the list when few players wrote one.

import { shuffle } from '../../console/deck.js';

export const MAX_LIE = 40;      // characters; fits one or two lines on a phone button
export const TARGET_CHOICES = 5; // house lies top the list up to this many answers
export const PTS = { truth: 500, fooled: 250 }; // times the round multiplier

// Cleans what a player typed: single spaces, no control characters, at most MAX_LIE characters.
export function clean(text) {
  return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LIE).trim();
}

// The form two answers are compared in: lower case, no accents, punctuation or leading article,
// digits and letters only, and no plural s at the end. "The Emus!" and "emu" are the same answer.
export function normalize(text) {
  return clean(text).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(a|an|the) /, '').replace(/ /g, '').replace(/(?<=[a-z]{3})s$/, '');
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const tmp = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; }
  }
  return row[b.length];
}

// Whether two answers are the same once normalized, allowing a typo in a long word ("flamboyence").
// Short words stay exact: one letter is all that separates real, different answers like Monet and Manet,
// or horse and house.
export function same(x, y) {
  const a = normalize(x), b = normalize(y);
  if (!a || !b) return false;
  if (a === b) return true;
  const n = Math.min(a.length, b.length), d = distance(a, b);
  return (n >= 7 && d <= 1) || (n >= 10 && d <= 2);
}

// True when a typed lie is really the true answer (or one of its spellings), so it must be refused.
export const isTruth = (fact, text) => [fact.a, ...(fact.alt || [])].some(t => same(t, text));

// Builds the answers players pick from: the truth, the players' lies (identical lies merge and keep
// every author), and house lies until there are TARGET_CHOICES. Shuffled.
// lies: Map or entries of [playerId, text]. Returns [{text, kind: 'truth'|'lie'|'house', authors: [ids]}].
export function buildChoices(fact, lies, rnd = Math.random) {
  const out = [{ text: fact.a, kind: 'truth', authors: [] }];
  for (const [id, raw] of lies) {
    const text = clean(raw);
    if (!text || isTruth(fact, text)) continue;
    const twin = out.find(c => c.kind === 'lie' && same(c.text, text));
    if (twin) twin.authors.push(id); else out.push({ text, kind: 'lie', authors: [id] });
  }
  for (const d of shuffle([...(fact.decoys || [])], rnd)) {
    if (out.length >= TARGET_CHOICES) break;
    if (!out.some(c => same(c.text, d))) out.push({ text: d, kind: 'house', authors: [] });
  }
  return shuffle(out, rnd);
}

// Whether a player may pick choice i: not their own lie.
export const canPick = (choices, i, id) => !!choices[i] && !choices[i].authors.includes(id);

// Scores a round. picks: Map or entries of [playerId, choice index]. mult: the round multiplier.
// Finding the truth earns PTS.truth; every player your lie fooled earns you PTS.fooled.
// Returns Map playerId -> points this round (only players who scored).
export function scoreRound(choices, picks, mult = 1) {
  const pts = new Map(), add = (id, n) => pts.set(id, (pts.get(id) || 0) + n);
  for (const [id, i] of picks) {
    const c = choices[i];
    if (!c || c.authors.includes(id)) continue;
    if (c.kind === 'truth') add(id, PTS.truth * mult);
    else for (const author of c.authors) add(author, PTS.fooled * mult);
  }
  return pts;
}

// How many friends a lie fooled: the players who picked it, minus its own authors (they cannot pick it anyway).
export const fooledCount = (choice, pickerIds) => pickerIds.filter(id => !choice.authors.includes(id)).length;

// The rounds of a game: fact rounds and one round about each player who answered a question about themselves,
// mixed evenly and starting with a fact, then the final. Fewer players means more fact rounds, so a game always
// has at least `minRounds` rounds before the final. A big group trades fact rounds for its "about" rounds,
// down to one fact, so the game stays near `maxRounds` while everyone still gets their round.
// Returns [{kind: 'fact'} | {kind: 'about', who: playerId} | {kind: 'final'}].
export function planRounds(aboutIds, minFacts = 3, minRounds = 5, maxRounds = 8) {
  const about = aboutIds.length, plan = [];
  const facts = Math.max(minRounds - about, Math.min(minFacts, Math.max(1, maxRounds - about)));
  let f = 0, a = 0;
  while (f < facts || a < about) {
    if (a >= about || (f < facts && f / facts <= a / about)) { plan.push({ kind: 'fact' }); f++; }
    else plan.push({ kind: 'about', who: aboutIds[a++] });
  }
  plan.push({ kind: 'final' });
  return plan;
}

// The order answers are revealed in: every lie somebody picked (in list order), then the truth.
export function revealOrder(choices, picks) {
  const picked = new Set([...picks].map(([, i]) => i));
  const lies = choices.map((c, i) => i).filter(i => choices[i].kind !== 'truth' && picked.has(i));
  return [...lies, choices.findIndex(c => c.kind === 'truth')];
}
