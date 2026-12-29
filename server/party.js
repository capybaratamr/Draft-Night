'use strict';
// Settings, preset lines and small calculations for the party features.
const { PLAYERS, CATEGORIES } = require('./players');

const ALL_CATS = CATEGORIES.map((_, i) => i);
// The shorter draft: Scoring, Shooting, Passing, Athleticism, Clutchness, Defense.
const SHORT_CATS = ['Scoring', 'Shooting', 'Passing', 'Athleticism', 'Clutchness', 'Defense']
  .map((c) => CATEGORIES.indexOf(c)).sort((a, b) => a - b);

const old = ['1950s', '1960s', '1970s', '1980s', '1990s'];
const RULES = {
  none: { name: 'No twist' },
  oldschool: { name: 'Old school (before 2000)', pool: (p) => old.includes(p.era) },
  modern: { name: 'Modern era (2010s and 2020s)', pool: (p) => p.era === '2010s' || p.era === '2020s' },
  bigs: { name: 'Bigs only (PF and C)', pool: (p) => p.pos === 'PF' || p.pos === 'C' },
  guards: { name: 'Guards only (PG and SG)', pool: (p) => p.pos === 'PG' || p.pos === 'SG' },
  short: { name: 'Short money ($20)', money: 20 },
  rich: { name: 'High rollers ($60)', money: 60 },
  mystery: { name: 'Every player is a mystery', mystery: true },
  random: { name: 'Surprise me' },
};

const SPEEDS = {
  relaxed: { bid: 10000, assign: 22000, turn: 30000 },
  normal: { bid: 7000, assign: 15000, turn: 20000 },
  fast: { bid: 4500, assign: 9000, turn: 11000 },
};

const DEFAULTS = { mode: 'classic', rule: 'none', length: 12, speed: 'normal', draft: 'auction', teams: 'solo' };
const CHOICES = {
  mode: ['classic', 'party'],
  rule: Object.keys(RULES),
  length: [12, 6],
  speed: Object.keys(SPEEDS),
  draft: ['auction', 'snake'],
  teams: ['solo', 'duo'],
};

const HECKLES = ['OVERPAY!', 'ROBBERY!', 'AIRHORN', 'crickets…', 'WASHED!', 'Take my money!'];
const TAUNTS = [
  'Start the car.', 'You drafted THAT?', 'This one’s for the group chat.', 'Easy money.',
  'I’ve seen your bench.', 'Hope you saved your receipt.', 'Lights out.', 'Be gentle with me.',
];
const NOTES = 6; // notes a walk-up jingle can use

const MYSTERY_CHANCE = 0.1;
const STEAL_FEE = 3;
const SCOUT_COST = 3;
const tierOf = (rating) => (rating >= 90 ? 'Elite' : rating >= 80 ? 'Great' : rating >= 65 ? 'Solid' : 'Weak');

const clean = (raw, max) => String(raw || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);

// Players from the same era or position give a small boost. Uses only public information.
function chemistry(slots, cats = ALL_CATS) {
  const picks = cats.map((i) => slots[i]).filter(Boolean).map((s) => PLAYERS[s.pid]);
  const most = (key) => {
    const count = {};
    picks.forEach((p) => { count[p[key]] = (count[p[key]] || 0) + 1; });
    return Object.entries(count).sort((a, b) => b[1] - a[1])[0] || ['', 0];
  };
  const short = cats.length < 12;
  const [era, eras] = most('era');
  const [pos, positions] = most('pos');
  const notes = [];
  let bonus = 0;
  const eraBonus = eras >= (short ? 4 : 6) ? 2 : eras >= (short ? 3 : 4) ? 1 : 0;
  if (eraBonus) { bonus += eraBonus; notes.push(`${eras} from the ${era} +${eraBonus}`); }
  if (positions >= (short ? 3 : 5)) { bonus += 1; notes.push(`${positions} ${pos}s +1`); }
  return { bonus, notes };
}

module.exports = {
  ALL_CATS, SHORT_CATS, RULES, SPEEDS, DEFAULTS, CHOICES, HECKLES, TAUNTS, NOTES,
  MYSTERY_CHANCE, STEAL_FEE, SCOUT_COST, tierOf, clean, chemistry,
};
