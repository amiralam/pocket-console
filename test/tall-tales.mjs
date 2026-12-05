// Unit test for Tall Tales: the fact pool and the rules (public/games/tall-tales/rules.js). No browser needed.
// Usage: npm test (runs this before the end-to-end test)

import { FACTS } from '../public/games/tall-tales/facts.js';
import { ABOUT } from '../public/games/tall-tales/about.js';
import { MAX_LIE, TARGET_CHOICES, clean, normalize, same, isTruth, buildChoices, canPick, scoreRound, fooledCount, planRounds, revealOrder } from '../public/games/tall-tales/rules.js';

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); }
const rng = (s = 1) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the fact pool ----
check('there are at least 100 facts', FACTS.length >= 100, String(FACTS.length));
check('no fact appears twice', new Set(FACTS.map(f => f.q)).size === FACTS.length);
const shape = FACTS.filter(f => f.q.split('___').length !== 2 || !f.a || !Array.isArray(f.decoys) || f.decoys.length < 2);
check('every fact has exactly one blank, an answer and two house lies', !shape.length, shape.map(f => f.q).join(' | '));
const long = FACTS.filter(f => f.q.length > 110);
check('every fact fits on a phone card (110 characters or less)', !long.length, long.map(f => f.q).join(' | '));
const longA = FACTS.filter(f => [f.a, ...f.decoys].some(s => clean(s) !== s || s.length > MAX_LIE));
check('every answer and house lie fits on a button', !longA.length, longA.map(f => f.a).join(' | '));
const leaky = FACTS.filter(f => f.decoys.some(d => isTruth(f, d)) || same(f.decoys[0], f.decoys[1]));
check('no house lie is another spelling of the truth, or of the other house lie', !leaky.length, leaky.map(f => `${f.a}: ${f.decoys}`).join(' | '));

// ---- the questions about the players ----
check('there are enough questions about the players for a few games', ABOUT.length >= 16, String(ABOUT.length));
const badAbout = ABOUT.filter(a => a.you.split('___').length !== 2 || a.q.split('___').length !== 2 || !a.q.includes('{name}') || a.decoys?.length < 2
  || a.decoys.some(d => clean(d) !== d || d.length > MAX_LIE) || same(a.decoys[0], a.decoys[1]) || a.q.replace('{name}', 'Alexandra').length > 110);
check('every question has a blank both ways, a {name}, two house lies and fits a card', !badAbout.length, badAbout.map(a => a.q).join(' | '));
check('no question appears twice', new Set(ABOUT.map(a => a.q)).size === ABOUT.length);

// ---- matching the truth ----
const emus = FACTS.find(f => f.a === 'emus');
check('the truth is recognized in any case, with an article, punctuation or as a singular',
  ['EMUS', 'the emus!', 'an emu', '  Emus. '].every(s => isTruth(emus, s)));
check('a typo in a long answer still counts as the truth', isTruth(FACTS.find(f => f.a === 'flamboyance'), 'flamboyence'));
check('the other spellings of the truth count', isTruth(FACTS.find(f => f.a === 'Dr. Seuss'), 'doctor seuss') && isTruth(FACTS.find(f => f.a === '4 AM'), "4 o'clock"));
check('a short answer is not matched by a near miss', !isTruth(FACTS.find(f => f.a === 'cow'), 'cot') && !isTruth(emus, 'emu war heroes'));
check('different short answers one letter apart stay different', !same('Monet', 'Manet') && !same('horse', 'house') && !same('tittle', 'title'));
// After "a ___", an answer that is said with a vowel sound would need "an" and give itself away. U is skipped
// because it is often said "you" ("a US president").
const an = FACTS.filter(f => / an ___/.test(f.q) || / a ___/.test(f.q) && /^[aeio8]|^1[18]\b/i.test(f.a));
check('no "a ___" or "an ___" blank gives the answer away', !an.length, an.map(f => f.q).join(' | '));
check('clean() trims, collapses spaces and caps the length', clean('  a\n  b\t c ') === 'a b c' && clean('x'.repeat(99)).length === MAX_LIE);
check('normalize() ignores accents and spacing', normalize('Café  Crème') === normalize('cafe creme') && normalize('ice cream') === normalize('icecream'));

// ---- building the choices ----
const fact = { q: 'A ___ walked in.', a: 'horse', alt: ['pony'], decoys: ['duck', 'bear'] };
let c = buildChoices(fact, [['a', 'Goose'], ['b', 'goose!'], ['c', 'Pony'], ['d', '']], rng(1));
check('identical lies merge and keep both authors', c.filter(x => x.kind === 'lie').length === 1 && c.find(x => x.kind === 'lie').authors.join() === 'a,b');
check('a lie that is the truth is dropped', !c.some(x => x.kind === 'lie' && same(x.text, 'pony')));
check('house lies top the list up to the target', c.length === Math.min(TARGET_CHOICES, 2 + fact.decoys.length) && c.filter(x => x.kind === 'house').length === 2, c.map(x => x.text).join());
check('exactly one truth in the list', c.filter(x => x.kind === 'truth').length === 1);
c = buildChoices(fact, [['a', 'cat'], ['b', 'dog'], ['c', 'Duck'], ['d', 'fish']], rng(2));
check('a lie equal to a house lie keeps the player as author, no duplicate', c.filter(x => same(x.text, 'duck')).length === 1 && c.find(x => same(x.text, 'duck')).kind === 'lie');
check('four lies and the truth need no house lie', c.length === 5 && !c.some(x => x.kind === 'house'));
c = buildChoices(fact, [], rng(3));
check('with no lies the list is the truth and the house lies', c.length === 3);
let mixed = 0;
for (let s = 1; s <= 200; s++) if (buildChoices(fact, [['a', 'cat']], rng(s))[0].kind !== 'truth') mixed++;
check('the truth is not always first', mixed > 100, `${mixed}/200`);

// ---- picking and scoring ----
c = [{ text: 'horse', kind: 'truth', authors: [] }, { text: 'goose', kind: 'lie', authors: ['a', 'b'] }, { text: 'cat', kind: 'lie', authors: ['c'] }, { text: 'duck', kind: 'house', authors: [] }];
check('you cannot pick your own lie', !canPick(c, 1, 'a') && !canPick(c, 1, 'b') && canPick(c, 1, 'c') && !canPick(c, 9, 'c'));
const pts = scoreRound(c, [['a', 0], ['b', 2], ['c', 1], ['d', 1], ['e', 3]], 1);
check('truth +500; each author gets +250 per player fooled; house lies score nothing',
  pts.get('a') === 500 + 500 && pts.get('b') === 500 && pts.get('c') === 250 && !pts.has('d') && !pts.has('e'), JSON.stringify([...pts]));
check('a pick of your own lie scores nothing', !scoreRound(c, [['c', 2]], 1).size);
check('the multiplier doubles everything', scoreRound(c, [['a', 0], ['c', 1]], 2).get('a') === 1000 + 500);
check('fooledCount counts the pickers who did not write the lie', fooledCount(c[1], ['c', 'd', 'a']) === 2 && fooledCount(c[2], []) === 0);
check('reveal shows picked lies in list order, then the truth', revealOrder(c, [['a', 3], ['b', 1], ['c', 0]]).join() === '1,3,0');
check('reveal with no picks shows just the truth', revealOrder(c, []).join() === '0');

// ---- the round plan ----
const kinds = ids => planRounds(ids).map(r => r.kind[0]).join('');
check('with nobody to ask about, the game is fact rounds then the final', kinds([]) === 'ffffff' && planRounds([]).at(-1).kind === 'final');
const plan4 = planRounds(['a', 'b', 'c', 'd']);
check('every player who answered gets one round, mixed in among at least 3 facts, final last',
  plan4.filter(r => r.kind === 'about').map(r => r.who).join() === 'a,b,c,d' && plan4.filter(r => r.kind === 'fact').length === 3 && plan4[0].kind === 'fact' && plan4.at(-1).kind === 'final', kinds(['a', 'b', 'c', 'd']));
check('a game always has at least 5 rounds before the final', [0, 1, 2, 3, 4].every(n => planRounds([...'abcd'].slice(0, n)).length - 1 >= 5));
check('rounds about players are spread out, never three in a row', [1, 2, 3, 4].every(n => !kinds([...'abcd'].slice(0, n)).includes('aaa')));
const eight = [...'abcdefgh'];
check('a big group trades fact rounds for its rounds, so the game stays near 8 rounds',
  [5, 6, 7, 8].map(n => planRounds(eight.slice(0, n)).filter(r => r.kind === 'fact').length).join() === '3,2,1,1'
  && [5, 6, 7, 8].map(n => planRounds(eight.slice(0, n)).length - 1).join() === '8,8,8,9', [5, 6, 7, 8].map(n => kinds(eight.slice(0, n))).join(' '));
check('with 8 players everyone still gets a round, the game opens with a fact and ends with the final', (pl => pl.filter(r => r.kind === 'about').map(r => r.who).join('') === 'abcdefgh' && pl[0].kind === 'fact' && pl.at(-1).kind === 'final')(planRounds(eight)));
c = buildChoices(fact, eight.map((id, k) => [id, ['cat', 'dog', 'eel', 'yak', 'emu', 'owl', 'ant', 'bee'][k]]), rng(4));
check('eight different lies and the truth make nine choices and no house lie', c.length === 9 && !c.some(x => x.kind === 'house'));

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
