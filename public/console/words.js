// Typed text shared by the writing games (Wisecracks, Crossed Wires): the family filter and tidying.
// Pure functions, no globals, so the unit tests can run them in Node.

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
export const tidy = (text, max) =>
  String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
