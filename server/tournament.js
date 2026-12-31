'use strict';
const { PLAYERS, CATEGORIES } = require('./players');
const { chemistry, ALL_CATS } = require('./party');

// How much each category counts toward a build's overall strength.
const WEIGHTS = {
  Mentality: 0.9, Scoring: 1.3, Height: 0.8, Shooting: 1.1, Handles: 0.8, Passing: 0.9,
  Dunking: 0.6, Build: 0.8, Athleticism: 1.0, Clutchness: 0.8, Defense: 1.2, Teammates: 1.0,
};
const W = CATEGORIES.map((c) => WEIGHTS[c]);
const CLUTCH = CATEGORIES.indexOf('Clutchness');

// A slot can carry its own rating, which beats the player's usual one.
const ratingOf = (slot, i) => slot.rating || PLAYERS[slot.pid].ratings[i];
const ratingsOf = (player) => player.slots.map((s, i) => (s ? ratingOf(s, i) : 1));
// `cats` are the categories in play (all 12, or 6 in a short draft).
const strength = (r, cats = ALL_CATS) => cats.reduce((sum, i) => sum + r[i] * W[i], 0) / cats.reduce((sum, i) => sum + W[i], 0);
// Overall power of a build, including its chemistry boost.
const power = (player, cats = ALL_CATS) => strength(ratingsOf(player), cats) + chemistry(player.slots, cats).bonus;

function shuffle(list, rand = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function gaussian(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// Standard bracket slot order, e.g. size 8 -> [1,8,4,5,2,7,3,6]. Keeps byes spread out.
function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

function simulateGame(a, b, rand = Math.random, cats = ALL_CATS) {
  const ra = ratingsOf(a);
  const rb = ratingsOf(b);
  const sa = power(a, cats);
  const sb = power(b, cats);

  // Positive margin means `a` wins. Skill gap counts most, then luck.
  let margin = (sa - sb) * 1.7 + gaussian(rand) * 7.5;
  const close = Math.abs(margin) < 7;
  if (close) margin += (ra[CLUTCH] - rb[CLUTCH]) / 7;
  const aWins = margin === 0 ? rand() < 0.5 : margin > 0;
  const gap = Math.max(1, Math.min(34, Math.round(Math.abs(margin))));

  // Pace of the game: better offense raises the score, better defense lowers it.
  const off = (r) => (r[1] + r[3] + r[5]) / 3;
  const def = (r) => r[10];
  const loserScore = Math.round(
    Math.max(78, Math.min(122, 102 + (off(ra) + off(rb) - def(ra) - def(rb)) * 0.08 + gaussian(rand) * 6)),
  );
  const scoreA = aWins ? loserScore + gap : loserScore;
  const scoreB = aWins ? loserScore : loserScore + gap;

  const winner = aWins ? a : b;
  const loser = aWins ? b : a;
  return { scoreA, scoreB, winnerId: winner.id, line: decidingLine(winner, loser, gap, rand, cats) };
}

function decidingLine(winner, loser, gap, rand, cats) {
  const w = ratingsOf(winner);
  const l = ratingsOf(loser);
  const star = (p, i) => (p.slots[i] ? PLAYERS[p.slots[i].pid].name : '?');
  const edges = cats.map((i) => ({ c: CATEGORIES[i], i, edge: (w[i] - l[i]) * W[i] })).sort((x, y) => y.edge - x.edge);
  const best = edges[0];
  const upset = power(winner, cats) < power(loser, cats) - 1;

  if (gap <= 5 && w[CLUTCH] > l[CLUTCH]) {
    return `Clutch time: ${star(winner, CLUTCH)}'s nerve (${w[CLUTCH]} vs ${l[CLUTCH]}) sealed it.`;
  }
  if (best.edge <= 0) return `Stunner! ${winner.name} got hot and nothing else mattered.`;
  const who = star(winner, best.i);
  const nums = `(${w[best.i]} vs ${l[best.i]})`;
  if (upset) return `Upset! ${who}'s ${best.c} ${nums} flipped the script.`;
  const templates = gap >= 18
    ? [`Blowout: ${who}'s ${best.c} ${nums} ran them off the floor.`, `No contest. ${who}'s ${best.c} ${nums} was too much.`]
    : [`${who}'s ${best.c} ${nums} made the difference.`, `The edge: ${best.c}, thanks to ${who} ${nums}.`];
  return templates[Math.floor(rand() * templates.length)];
}

// Seeds players at random and plays out the whole single-elimination bracket.
function buildTournament(players, rand = Math.random, cats = ALL_CATS) {
  const seeds = shuffle(players, rand);
  const size = 2 ** Math.ceil(Math.log2(seeds.length));
  const slots = seedOrder(size).map((s) => (s <= seeds.length ? seeds[s - 1] : null));
  const rounds = [];
  const games = [];
  let entrants = slots;
  let r = 0;
  while (entrants.length > 1) {
    const matches = [];
    const next = [];
    for (let m = 0; m < entrants.length / 2; m++) {
      const a = entrants[2 * m];
      const b = entrants[2 * m + 1];
      const match = { aId: a ? a.id : null, bId: b ? b.id : null, bye: false, result: null };
      if (a && b) {
        match.result = simulateGame(a, b, rand, cats);
        games.push({ r, m });
        next.push(match.result.winnerId === a.id ? a : b);
      } else {
        match.bye = true;
        next.push(a || b);
      }
      matches.push(match);
    }
    rounds.push(matches);
    entrants = next;
    r++;
  }
  return { rounds, games, championId: entrants[0].id };
}

module.exports = { buildTournament, simulateGame, strength, power, ratingOf, ratingsOf, shuffle, seedOrder };
