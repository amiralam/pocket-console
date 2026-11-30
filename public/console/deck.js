// Deals cards like a real deck: shuffle once, draw in order, reshuffle only when it runs out.
// A deck is plain JSON ({left, known, last}) so it can live in localStorage. Pure: no globals, rnd is injectable.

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
