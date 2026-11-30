// Deals cards like a real deck: shuffle once, draw in order, reshuffle only when it runs out.
// A deck is plain JSON ({left, known, last}) so it can live in localStorage. deal() is pure: no globals, rnd is injectable.

export const shuffle = (a, rnd = Math.random) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Deals the next id from `deck` for the current list `ids`, returning {id, deck} (the old deck is not changed).
// Ids no longer in the list are dropped; ids the deck has never seen are shuffled into what is left.
// A fresh deck never starts with the card the old one ended on, so nothing comes up twice in a row.
export function deal(deck, ids, rnd = Math.random) {
  const all = new Set(ids), known = new Set(Array.isArray(deck?.known) ? deck.known : []);
  const left = (Array.isArray(deck?.left) ? deck.left : []).filter((id, i, a) => all.has(id) && a.indexOf(id) === i);
  for (const id of all) if (!known.has(id) && !left.includes(id)) left.splice(Math.floor(rnd() * (left.length + 1)), 0, id);
  if (!left.length) left.push(...shuffle([...all], rnd));
  if (left.length > 1 && left[0] === deck?.last) { const j = 1 + Math.floor(rnd() * (left.length - 1)); [left[0], left[j]] = [left[j], left[0]]; }
  const id = left.shift();
  return { id, deck: { left, known: [...all], last: id } };
}

// Deals from a deck that is saved in localStorage, so a reload or a server restart does not bring the same cards
// back early. One storage key holds several named decks: drawSaved('blend-in.decks', 'yesno', ids).
// Without localStorage (Node, private mode) the decks live in memory for as long as the page does.
const memory = {};
export function drawSaved(storageKey, name, ids, rnd = Math.random) {
  let decks = memory[storageKey] || {};
  try { const saved = JSON.parse(localStorage.getItem(storageKey)); if (saved && typeof saved === 'object' && !Array.isArray(saved)) decks = saved; } catch {}
  const r = deal(decks[name], ids, rnd);
  decks[name] = r.deck; memory[storageKey] = decks;
  try { localStorage.setItem(storageKey, JSON.stringify(decks)); } catch {}
  return r.id;
}
