// Crossed Wires rules: pure functions, no globals, rnd injectable, so test/crossed-wires.mjs can run them in Node.

export const MAX_ANSWER = 40; // characters for an answer; fits a card on the laptop
export const ROUNDS = 5;      // the last one counts double
export const ME = 'me';       // the vote of a player who thinks they had the odd question themselves
// catch: you voted for the odd one; escape: the odd one was not the clear top vote; claim: the odd one said
// "It was me!" (instead of escape, not on top of it)
export const PTS = { catch: 100, escape: 150, claim: 200 };

// Who gets the odd question this round. Not a strict queue: if everyone got exactly one turn, the last
// round could be worked out, and "It was me!" would be free points. Players with the fewest odd turns so far
// are four times as likely as the others, so turns stay roughly even but nobody can ever be sure.
// turns: Map id -> odd turns so far.
export function pickOdd(ids, turns = new Map(), rnd = Math.random) {
  if (!ids.length) return null;
  const least = Math.min(...ids.map(id => turns.get(id) || 0));
  const weight = id => ((turns.get(id) || 0) === least ? 4 : 1);
  let r = rnd() * ids.reduce((s, id) => s + weight(id), 0);
  for (const id of ids) { r -= weight(id); if (r < 0) return id; }
  return ids[ids.length - 1];
}

// The accusations each player got. votes: Map voterId -> accusedId, or ME for a self-claim.
// A claim, or a vote for yourself, is not an accusation.
export function tally(votes) {
  const n = new Map();
  for (const [voter, target] of votes) if (target !== ME && target !== voter) n.set(target, (n.get(target) || 0) + 1);
  return n;
}

// Scores a round. ids: the players in it; odd: who had the odd question; answered: whether the odd one's
// answer counts (they sent one and the host did not hide it); votes: as in tally; mult: 2 in the last round.
// Returns { kind, accusations: Map accused -> votes, pts: Map id -> points, catchers: [id], claimed: bool }, where kind is:
// - 'void': the odd one sent nothing, their answer was hidden, or they left; nobody scores;
// - 'caught': the odd one got more accusations than anyone else;
// - 'escaped': a tie at the top, nobody accused them, or nobody voted.
// Either way, everyone who accused the odd one scores PTS.catch. The odd one scores PTS.claim if they said
// "It was me!", otherwise PTS.escape if they got away: a claim is a sure thing that pays a little more than a
// gamble on getting away, and the two don't add up. A player who claims but was not the odd one gave up their
// vote for nothing.
export function scoreRound({ ids, odd, answered = true, votes = new Map(), mult = 1 }) {
  const accusations = tally(votes), pts = new Map(ids.map(id => [id, 0]));
  if (!ids.includes(odd) || !answered) return { kind: 'void', accusations, pts, catchers: [], claimed: false };
  const oddVotes = accusations.get(odd) || 0;
  const caught = oddVotes > 0 && [...accusations].every(([id, k]) => id === odd || k < oddVotes);
  const catchers = [...votes].filter(([voter, t]) => t === odd && voter !== odd && pts.has(voter)).map(([voter]) => voter);
  for (const id of catchers) pts.set(id, pts.get(id) + PTS.catch * mult);
  const claimed = votes.get(odd) === ME || votes.get(odd) === odd;
  pts.set(odd, (claimed ? PTS.claim : caught ? 0 : PTS.escape) * mult);
  return { kind: caught ? 'caught' : 'escaped', accusations, pts, catchers, claimed };
}
