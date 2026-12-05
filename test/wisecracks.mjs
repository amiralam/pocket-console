// Unit test for Wisecracks: the prompt pool and the rules (public/games/wisecracks/rules.js). No browser needed.
// Usage: npm test (runs this before the end-to-end test)

import { PROMPTS, TRICKS } from '../public/games/wisecracks/prompts.js';
import { MAX_ANSWER, TRICK, PTS, clean, answerKey, pairUp, scoreMatch, needsVote, tallyTrick, canTrickVote } from '../public/games/wisecracks/rules.js';
import { tidy } from '../public/console/words.js';

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); }
const rng = (s = 1) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the prompt pool ----
check('there are at least 120 head-to-head prompts and 30 Hat Trick prompts', PROMPTS.length >= 120 && TRICKS.length >= 30, `${PROMPTS.length}, ${TRICKS.length}`);
const all = [...PROMPTS, ...TRICKS];
check('no prompt appears twice', new Set(all.map(p => p.toLowerCase())).size === all.length);
const long = all.filter(p => p.length > 90 || clean(p, 999) !== p);
check('every prompt is clean and fits a phone card (90 characters or less)', !long.length, long.join(' | '));
check(`every Hat Trick prompt asks for ${TRICK} things`, TRICKS.every(p => p.startsWith('Three ')), TRICKS.filter(p => !p.startsWith('Three ')).join(' | '));
check('no prompt trips the family filter', all.every(p => !clean(p, 999).includes('*')));

// ---- cleaning ----
check('answers are trimmed, single-spaced and cut to length', clean('  a\n\tcat   in a hat ') === 'a cat in a hat' && clean('x'.repeat(80)).length === MAX_ANSWER);
check('the family filter masks strong words but not words that contain them', clean('Oh SHIT, a class act in Scunthorpe') === 'Oh S***, a class act in Scunthorpe');
check('the filter catches strong words inside longer words and look-alike spellings', clean('shithead fuckface f.u.c.k sh1t f u c k it') === 's******* f******* f.*.*.* s*** f * * * it', clean('shithead fuckface f.u.c.k sh1t f u c k it'));
const innocent = 'a prickly cocktail, a shiitake, an assassin in Sussex, flame retardant, a snigger and the Dickens';
check('words that only contain a strong word pass', clean(innocent, 999) === innocent, clean(innocent, 999));
check('tidy keeps what was typed, unmasked', tidy('  oh   shit ', MAX_ANSWER) === 'oh shit');
check('a jinx is spotted through case, punctuation and a leading article', answerKey('The Banana!') === answerKey('banana') && answerKey('banana') !== answerKey('bananas'));
check('emoji and punctuation are real answers', answerKey('🙂🙂') && answerKey('?!') && answerKey('🙂') !== answerKey('🙃') && !answerKey('   '));
check('two different strong words are not a jinx, though both mask to the same stars', clean('shit') === clean('slut') && needsVote(['shit', 'slut']));

// ---- who answers what ----
let fair = true;
for (const n of [3, 4, 5, 6, 7, 8]) for (let s = 1; s <= 50; s++) {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n), pairs = pairUp(ids, rng(s));
  if (pairs.length !== n || pairs.some(([x, y]) => x === y)) fair = false;
  for (const id of ids) if (pairs.filter(p => p.includes(id)).length !== 2) fair = false;
  if (new Set(pairs.map(p => [...p].sort().join())).size !== pairs.length) fair = false;
}
check('every player gets two prompts, every prompt two different players, no pair twice', fair);
// a crowded matchup: 8 players, 6 voters
{ const r = scoreMatch(['x', 'y'], [['c', 0], ['d', 0], ['e', 0], ['f', 0], ['g', 0], ['h', 0]], 2);
  check('six votes, all one way, is a clean sweep', r.sweep && r.n[0] === 6 && r.pts[0] === (6 * PTS.vote + PTS.sweep) * 2 && r.pts[1] === 0); }
{ const votes = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((v, i) => [v, ['a', 'b', 'c'].filter(x => x !== v).concat('h').slice(0, TRICK)]));
  const got = tallyTrick(votes);
  check('the Hat Trick tally adds up with 8 voters', [...got.values()].reduce((a, b) => a + b, 0) === 8 * TRICK - (votes.get('h').includes('h') ? 1 : 0)); }
check('fewer than 3 players get no matchups', pairUp(['a', 'b']).length === 0);

// ---- scoring a matchup ----
const v = (...sides) => sides.map((s, i) => ['v' + i, s]);
const r1 = scoreMatch(['cheese', 'a spoon'], v(0, 0, 1));
check('each vote scores, the side with more votes gets the win bonus', r1.win === 0 && !r1.sweep && r1.pts[0] === 2 * PTS.vote + PTS.win && r1.pts[1] === PTS.vote, JSON.stringify(r1.pts));
const r2 = scoreMatch(['cheese', 'a spoon'], v(1, 1), 2);
check('taking every vote from two or more voters is a clean sweep, and round 2 doubles it', r2.sweep && r2.pts[1] === 2 * (2 * PTS.vote + PTS.sweep) && r2.pts[0] === 0, JSON.stringify(r2.pts));
const r3 = scoreMatch(['cheese', 'a spoon'], v(1));
check('a single voter cannot make a clean sweep', !r3.sweep && r3.pts[1] === PTS.vote + PTS.win);
const r4 = scoreMatch(['cheese', 'a spoon'], v(0, 1));
check('a tied vote has no winner', r4.kind === 'vote' && r4.win === -1 && r4.pts[0] === PTS.vote && r4.pts[1] === PTS.vote);
const r5 = scoreMatch(['The cheese!', 'cheese'], v(0, 1));
check('the same answer twice is a jinx: nobody scores', r5.kind === 'jinx' && r5.win === -1 && r5.pts.every(n => n === 0) && !needsVote(['The cheese!', 'cheese']));
const r6 = scoreMatch(['', 'a spoon'], []);
check('a missing answer loses by forfeit, with the win bonus only and no vote', r6.kind === 'forfeit' && r6.win === 1 && r6.pts[1] === PTS.win && !needsVote(['', 'a spoon']));
const r7 = scoreMatch(['', ''], []);
check('two missing answers are empty: nobody scores', r7.kind === 'empty' && r7.win === -1 && r7.pts.every(n => n === 0));
check('an emoji answer goes to a vote like any other', needsVote(['🙂🙂', 'a spoon']) && scoreMatch(['🙂🙂', 'a spoon'], v(0)).kind === 'vote');

// ---- the Hat Trick ----
const votes = new Map([['a', ['b', 'b', 'c']], ['b', ['a', 'c']], ['c', ['c', 'a']]]);
const got = tallyTrick(votes);
check('Hat Trick votes are counted per entry, and a vote for yourself never counts', got.get('b') === 2 && got.get('c') === 2 && got.get('a') === 2);
check(`a voter gets ${TRICK} votes, never for their own entry`, canTrickVote(votes, 'b', 'a', ['a', 'b', 'c']) && !canTrickVote(votes, 'a', 'b', ['a', 'b', 'c'])
  && !canTrickVote(votes, 'b', 'b', ['a', 'b', 'c']) && !canTrickVote(votes, 'b', 'z', ['a', 'b', 'c']));

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
