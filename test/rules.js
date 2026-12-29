'use strict';
// Rules test: full games over real sockets, sped up. Run with: npm test
process.env.TIME_SCALE = process.env.TIME_SCALE || '0.03';
const assert = require('assert');
const { io } = require('socket.io-client');
const { createServer } = require('../server');
const { PLAYERS, CATEGORIES } = require('../server/players');
const { T } = require('../server/room');
const SCALE = Number(process.env.TIME_SCALE);
const { buildTournament, strength, ratingsOf } = require('../server/tournament');

const sleep = (n) => new Promise((r) => setTimeout(r, n));
let url;

function client() {
  const c = { socket: io(url, { transports: ['websocket'], forceNew: true }), state: null, listeners: [] };
  c.socket.on('state', (s) => {
    c.state = s;
    check(s);
    c.listeners.forEach((fn) => fn(s));
  });
  c.send = (ev, data) => new Promise((r) => c.socket.emit(ev, data || {}, r));
  return c;
}

// Invariants that must hold in every message any device receives.
function check(s) {
  const owned = [];
  for (const p of s.players) {
    assert(p.money >= 0, `${p.name} went below $0`);
    p.slots.forEach((x) => x && owned.push(x.name));
  }
  assert.strictEqual(new Set(owned).size, owned.length, 'a player was drafted twice');
  if (s.phase === 'lobby' || s.phase === 'auction') {
    assert(!/"rating"|"ratings"/.test(JSON.stringify(s)), 'ratings leaked before the reveal');
  }
}

const waitFor = async (cond, timeout = 20000, what = 'condition') => {
  const end = Date.now() + timeout;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Stuck waiting for ${what}`);
    await sleep(5);
  }
};

// A simple automatic "human" that bids, passes and assigns.
function autoplay(c, style = Math.random) {
  c.listeners.push((s) => {
    const lot = s.lot;
    if (s.phase !== 'auction' || !lot) return;
    const me = s.players.find((p) => p.id === s.you);
    if (lot.stage === 'assign' && lot.bidderId === s.you) {
      if (style() < 0.05) return; // sometimes let the clock run out
      const open = me.slots.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      c.send('assign', { seq: lot.seq, category: open[Math.floor(style() * open.length)] });
    } else if (lot.stage === 'bidding' && lot.bidderId !== s.you && me.money > lot.bid && !lot.passed.includes(s.you)) {
      setTimeout(() => {
        const r = style();
        if (r < 0.3) c.send('bid', { seq: lot.seq, amount: lot.bid + [1, 2, 5][Math.floor(style() * 3)] });
        else if (r < 0.93) c.send('pass', { seq: lot.seq });
      }, style() * 15);
    }
  });
}

async function lobby(n) {
  const clients = Array.from({ length: n }, client);
  const made = await clients[0].send('create', { name: 'P1' });
  clients[0].token = made.token;
  for (let i = 1; i < n; i++) {
    const res = await clients[i].send('join', { code: made.code.toLowerCase(), name: `P${i + 1}` });
    assert(res.ok, res.error);
    clients[i].token = res.token;
  }
  await waitFor(() => clients[0].state && clients[0].state.players.length === n, 3000, 'lobby');
  return { clients, code: made.code };
}

function checkBracket(s) {
  const n = s.players.length;
  const t = s.tourney;
  const size = 2 ** Math.ceil(Math.log2(n));
  assert.strictEqual(t.rounds[0].length, size / 2);
  assert.strictEqual(t.rounds[0].filter((m) => m.bye).length, size - n);
  let games = 0;
  t.rounds.forEach((round, r) => round.forEach((m, i) => {
    if (m.bye) return;
    games++;
    const res = m.result;
    assert(res && res.line);
    const [win, lose] = res.winnerId === m.aId ? [res.scoreA, res.scoreB] : [res.scoreB, res.scoreA];
    assert(win > lose && lose >= 78 && win <= 160, `odd score ${win}-${lose}`);
    if (r + 1 < t.rounds.length) {
      const next = t.rounds[r + 1][Math.floor(i / 2)];
      assert.strictEqual(i % 2 ? next.bId : next.aId, res.winnerId);
    } else assert.strictEqual(t.championId, res.winnerId);
  }));
  assert.strictEqual(games, n - 1);
}

async function playToEnd(clients) {
  await waitFor(() => clients[0].state.phase === 'done', 120000, 'the end of the game');
  await sleep(50);
  const s = clients[0].state;
  for (const p of s.players) {
    assert.strictEqual(p.slots.filter(Boolean).length, 12, `${p.name} has empty categories`);
    assert(p.slots.every((x) => x.rating >= 1 && x.rating <= 99));
  }
  checkBracket(s);
  for (const c of clients.filter((x) => x.socket.connected)) {
    const rest = shared(c.state);
    const first = shared(s);
    assert.deepStrictEqual(rest, first, 'devices are out of sync');
  }
}

// Everything except the fields that are meant to differ between devices.
function shared(state) {
  const { you, self, host, hostId, mine, now, ...rest } = state;
  return rest;
}

// A plays one steal, one scout and a pause; the rest of the party actions are checked too.
async function partyMoves() {
  const { clients } = await lobby(3);
  const [a, b, c] = clients;
  await a.send('start');
  await waitFor(() => clients.every((x) => x.state.lot), 3000, 'lot');
  let { seq } = a.state.lot;
  // pause freezes the clock and blocks bids
  assert((await b.send('pause', { on: true })).error);
  assert((await a.send('pause', { on: true })).ok);
  assert((await b.send('bid', { seq, amount: 1 })).error);
  await sleep(T.bid * 2);
  assert.strictEqual(a.state.lot.stage, 'bidding');
  assert((await a.send('pause', { on: false })).ok);
  // scout: costs $3, only the buyer sees it, once a game
  const cat = a.state.cats[0];
  assert((await c.send('scout', { seq, category: cat })).ok);
  await waitFor(() => c.state.mine.scout, 2000, 'scout result');
  assert(['Elite', 'Great', 'Solid', 'Weak'].includes(c.state.mine.scout.tier));
  assert(!a.state.mine.scout && !b.state.mine.scout, 'scout leaked');
  assert.strictEqual(a.state.players.find((p) => p.id === c.state.you).money, 32);
  assert((await c.send('scout', { seq, category: cat })).error);
  // guessing needs a pass first
  assert((await c.send('predict', { seq, id: b.state.you })).error);
  await c.send('pass', { seq });
  assert((await c.send('predict', { seq, id: b.state.you })).ok);
  // b buys for 4, a steals for 7
  assert((await b.send('bid', { seq, amount: 4 })).ok);
  await a.send('pass', { seq });
  await c.send('pass', { seq });
  await waitFor(() => a.state.lot.stage === 'steal', 3000, 'steal window');
  assert((await b.send('steal', { seq })).error);
  assert((await a.send('steal', { seq })).ok);
  await waitFor(() => b.state.lot.stage === 'assign', 2000, 'stolen');
  const money = (x) => b.state.players.find((p) => p.id === x.state.you).money;
  assert.strictEqual(money(a), 28);
  assert.strictEqual(money(b), 38);
  assert((await b.send('assign', { seq, category: cat })).error);
  assert((await a.send('assign', { seq, category: cat })).ok);
  await waitFor(() => c.state.history.length === 1, 2000, 'history');
  assert(c.state.history[0].stolen);
  assert.strictEqual(c.state.mine.clout, 0); // guessed b, a got him
  assert((await b.send('heckle', { i: 0 })).ok);
  assert((await b.send('heckle', { i: 0 })).error, 'heckles are throttled');
  clients.forEach((x) => x.socket.disconnect());
  console.log('ok - pause, scout, steal, guess, history, heckle');
}

// Party mode: 2v2 short draft, snake draft, and a TV screen.
async function partyModes() {
  for (const settings of [{ draft: 'auction', teams: 'duo', length: 6, rule: 'short' }, { draft: 'snake', teams: 'solo', length: 6, rule: 'guards' }]) {
    const { clients, code } = await lobby(4);
    const [a, b] = clients;
    assert((await b.send('settings', { mode: 'party' })).error);
    assert((await a.send('settings', { mode: 'party', ...settings })).ok);
    assert((await a.send('persona', { name: 'Big <Toast>', phrase: 'Butter side up', jingle: [0, 2, 4, 5] })).ok);
    const tv = client();
    assert((await tv.send('watch', { code })).ok);
    for (const x of clients) {
      x.listeners.push((s) => {
        const lot = s.lot;
        if (s.phase !== 'auction' || !lot) return;
        const me = s.players.find((p) => p.id === s.you);
        const open = s.cats.filter((i) => !me.slots[i]);
        if (lot.stage === 'assign' && lot.bidderId === s.you) x.send('assign', { seq: lot.seq, category: open[0] });
        else if (lot.stage === 'snake' && lot.bidderId === s.you) x.send('snake', { seq: lot.seq, choice: 0, category: open[0] });
        else if (lot.stage === 'bidding' && lot.bidderId !== s.you && me.money > lot.bid) {
          if (Math.random() < 0.4) x.send('bid', { seq: lot.seq, amount: lot.bid + 1 });
          else x.send('pass', { seq: lot.seq });
        }
      });
    }
    assert((await a.send('start')).ok);
    await waitFor(() => a.state.phase === 'reveal', 90000, 'reveal');
    const duo = settings.teams === 'duo';
    assert.strictEqual(a.state.players.length, duo ? 2 : 4);
    assert(a.state.players.every((p) => p.slots.filter(Boolean).length === 6), 'short draft should fill 6');
    assert.strictEqual(tv.state.you, null);
    assert.strictEqual(a.state.players.find((p) => p.id === a.state.you).persona.name, 'Big Toast');
    await a.send('skip');
    await a.send('skip');
    await waitFor(() => tv.state.phase === 'done', 3000, 'done');
    assert(tv.state.awards.length);
    assert(tv.state.players.some((p) => p.crown));
    checkBracket(tv.state);
    assert((await a.send('again')).ok);
    await waitFor(() => tv.state.phase === 'lobby', 3000, 'lobby');
    assert.strictEqual(tv.state.players.length, 4);
    clients.concat(tv).forEach((x) => x.socket.disconnect());
    console.log(`ok - party mode: ${settings.draft}, ${settings.teams}, ${settings.rule}`);
  }
}

// Hidden test mode: 8 pretend players, straight to each part of the show.
async function testMode() {
  for (const [from, stage] of [['start', 'intro'], ['final', 'walkout'], ['champion', 'finale']]) {
    const c = client();
    assert((await c.send('test', { from })).ok);
    await waitFor(() => c.state && c.state.tourney && c.state.tourney.stage === stage, 3000, `test mode ${from}`);
    assert.strictEqual(c.state.players.length, 8);
    await waitFor(() => c.state.phase === 'done', 30000, 'test mode to finish');
    checkBracket(c.state);
    assert((await c.send('again')).ok);
    await waitFor(() => c.state.phase !== 'done', 3000, 'replay');
    c.socket.disconnect();
  }
  console.log('ok - test mode (start, final, champion) and replay');
}

async function fullGame(n) {
  const { clients } = await lobby(n);
  clients.forEach((c) => autoplay(c));
  assert((await clients[1].send('start')).error, 'non-host started the game');
  assert((await clients[0].send('start')).ok);
  await playToEnd(clients);
  if (n === 3) {
    // The champion leaving the results screen must not break it for everyone else.
    const champion = clients[0].state.tourney.championId;
    const leaver = clients.findIndex((c, i) => i > 0 && c.state.you === champion);
    const gone = clients.splice(leaver > 0 ? leaver : 2, 1)[0];
    const goneId = gone.state.you;
    await gone.send('leave');
    await waitFor(() => clients[0].state.players.find((p) => p.id === goneId).bot, 3000, 'leaver marked');
    assert(clients[0].state.players.some((p) => p.id === clients[0].state.tourney.championId));
    gone.socket.disconnect();
    n = 2;
  }
  // Play Again keeps the room, players and resets money.
  assert((await clients[0].send('again')).ok);
  await waitFor(() => clients.every((c) => c.state.phase === 'lobby'), 3000, 'lobby after play again');
  assert(clients[0].state.players.every((p) => p.money === 35 && p.slots.every((x) => !x)));
  assert.strictEqual(clients[0].state.players.length, n);
  clients.forEach((c) => c.socket.disconnect());
  console.log(`ok - full game (${n} seats at the end)`);
}

async function simultaneousBids() {
  const { clients } = await lobby(3);
  await clients[0].send('start');
  await waitFor(() => clients.every((c) => c.state.lot), 3000, 'first lot');
  const { seq } = clients[0].state.lot;
  const results = await Promise.all(clients.slice(0, 2).map((c) => c.send('bid', { seq, amount: 4 })));
  assert.strictEqual(results.filter((r) => r.ok).length, 1, 'exactly one of two equal bids must win');
  assert(results.find((r) => r.error).error.startsWith('Beaten to it'));
  await waitFor(() => clients[2].state.lot.bid === 4, 2000, 'bid to reach everyone');
  // Bad input is refused.
  const max = 35; // all the money you have
  for (const amount of [max + 1, 4.5, -1, 0, '30', null]) {
    assert((await clients[2].send('bid', { seq, amount })).error, `accepted bid ${amount}`);
  }
  assert((await clients[2].send('assign', { seq, category: 0 })).error);
  // Everyone else passing ends the countdown early.
  const holder = clients[2].state.lot.bidderId;
  const started = Date.now();
  await Promise.all(clients.filter((c) => c.state.you !== holder).map((c) => c.send('pass', { seq })));
  await waitFor(() => clients[0].state.lot.stage === 'assign', 3000, 'early close');
  assert(Date.now() - started < T.bid, 'pass did not skip the countdown');
  // Nobody bids: the player goes to the back of the line.
  await waitFor(() => clients[0].state.lot.seq > seq && clients[0].state.lot.stage === 'bidding', 8000, 'next lot');
  const lot = clients[0].state.lot;
  await waitFor(() => clients[0].state.lot.stage === 'unsold', 3000, 'unsold');
  assert.strictEqual(clients[0].state.lot.seq, lot.seq);
  clients.forEach((c) => c.socket.disconnect());
  console.log('ok - simultaneous bids, bad input, pass to skip, unsold');
}

async function disconnects() {
  const { clients, code } = await lobby(3);
  const [host, quitter, other] = clients;
  autoplay(host);
  autoplay(other);
  await host.send('start');
  await waitFor(() => quitter.state.lot, 3000, 'lot');
  const { seq } = quitter.state.lot;
  const quitterId = quitter.state.you;
  await quitter.send('bid', { seq, amount: 35 }); // everything, so nobody can outbid
  await waitFor(() => host.state.lot.stage === 'assign', 3000, 'assign');
  await quitter.send('assign', { seq, category: 3 });
  await waitFor(() => host.state.players.find((p) => p.id === quitterId).slots[3], 3000, 'slot filled');

  // Refresh: a new socket with the same token gets the same seat, money and picks.
  quitter.socket.disconnect();
  await waitFor(() => !host.state.players.find((p) => p.id === quitterId).connected, 3000, 'drop');
  const again = client();
  assert((await again.send('rejoin', { code, token: quitter.token, strong: true })).ok);
  await waitFor(() => again.state, 3000, 'state after rejoin');
  const seat = again.state.players.find((p) => p.id === quitterId);
  assert.strictEqual(seat.money, 0);
  assert(seat.slots[3] && !seat.bot);
  console.log('ok - refresh mid-auction keeps the seat');

  // Host leaves for good: someone else becomes host and a bot plays the seat.
  const hostId = host.state.you;
  host.socket.disconnect();
  await waitFor(() => other.state.hostId !== hostId, T.hostAfter + 2000, 'new host');
  await waitFor(() => other.state.players.find((p) => p.id === hostId).bot, T.botAfter + 2000, 'bot takeover');
  console.log('ok - host handoff and bot takeover');

  // The other two leave too, except one: the bot seats must still finish the draft.
  autoplay(again);
  again.socket.disconnect();
  await waitFor(() => other.state.phase === 'done', 120000, 'finish with bots');
  assert(other.state.players.every((p) => p.slots.every(Boolean)), 'bot seats unfinished');
  checkBracket(other.state);
  assert((await other.send('again')).ok);
  await waitFor(() => other.state.phase === 'lobby', 3000, 'lobby');
  assert.strictEqual(other.state.players.length, 1, 'bot seats should be cleared on play again');
  other.socket.disconnect();
  console.log('ok - game finishes after players leave for good');
}

async function skipAndSolo() {
  const { clients } = await lobby(2);
  const [a, b] = clients;
  await a.send('start');
  // A buys with everything it may spend, so A finishes slowly while B passes: forces $1 solo picks.
  let soloSeen = 0;
  for (const c of clients) {
    c.listeners.push((s) => {
      const lot = s.lot;
      if (s.phase !== 'auction' || !lot) return;
      if (lot.stage === 'solo' && c === b) soloSeen++;
      const me = s.players.find((p) => p.id === s.you);
      if (lot.stage === 'assign' && lot.bidderId === s.you) {
        c.send('assign', { seq: lot.seq, category: me.slots.findIndex((x) => !x) });
      } else if (lot.stage === 'bidding' && c === a && lot.bidderId !== s.you && me.money > lot.bid) {
        c.send('bid', { seq: lot.seq, amount: lot.bid + 1 });
      } else if (lot.stage === 'bidding' && c === b && !lot.passed.includes(s.you) && me.money > lot.bid) {
        c.send('pass', { seq: lot.seq });
      }
    });
  }
  await waitFor(() => a.state.phase === 'reveal', 60000, 'reveal');
  assert(soloSeen >= 12, 'last player should get $1 picks');
  assert.strictEqual(a.state.players.find((p) => p.id === b.state.you).money, 23);
  assert(!a.state.tourney, 'results sent early');
  assert((await b.send('skip')).error);
  assert((await a.send('skip')).ok);
  await waitFor(() => b.state.phase === 'finale', 3000, 'finale');
  await a.send('skip');
  await waitFor(() => b.state.phase === 'done', 3000, 'done');
  clients.forEach((c) => c.socket.disconnect());
  console.log('ok - $1 picks for the last player, host skip');
}

async function allIn() {
  const { clients } = await lobby(2);
  const [a, b] = clients;
  await a.send('start');
  // A spends everything on the first player; B pays $1 for 12; A's other 11 are free leftovers.
  for (const c of clients) {
    c.listeners.push((s) => {
      const lot = s.lot;
      if (s.phase !== 'auction' || !lot) return;
      const me = s.players.find((p) => p.id === s.you);
      if (lot.stage === 'assign' && lot.bidderId === s.you) {
        c.send('assign', { seq: lot.seq, category: me.slots.findIndex((x) => !x) });
      } else if (lot.stage === 'bidding' && c === a && lot.bidderId !== s.you && me.money > lot.bid) {
        c.send('bid', { seq: lot.seq, amount: me.money });
      }
    });
  }
  await waitFor(() => a.state.phase === 'reveal', 60000, 'reveal');
  const [pa, pb] = [a, b].map((c) => a.state.players.find((p) => p.id === c.state.you));
  assert.strictEqual(pa.money, 0);
  assert.strictEqual(pb.money, 23);
  assert(pa.slots.every(Boolean) && pb.slots.every(Boolean), 'a category was left empty');
  assert.strictEqual(pa.slots.filter((x) => x.price === 0).length, 11);
  clients.forEach((c) => c.socket.disconnect());
  console.log('ok - bid everything, free leftover players at the end');
}

function poolAndOdds() {
  assert.strictEqual(PLAYERS.length, 356);
  assert.strictEqual(new Set(PLAYERS.map((p) => p.name.toLowerCase())).size, 356);
  for (const n of ['Stephon Castle', 'Rajon Rondo', 'DeMar DeRozan', 'Kawhi Leonard']) assert(PLAYERS.some((p) => p.name === n), n);
  assert.strictEqual(CATEGORIES.length, 12);
  assert(PLAYERS.every((p) => p.ratings.length === 12 && p.ratings.every((v) => Number.isInteger(v) && v >= 1 && v <= 99)));

  // A clearly better build should usually win, but not always.
  const team = (id, order) => ({ id, name: id, slots: order.map((pid) => ({ pid, price: 1 })) });
  // Two builds a clear step apart: for each category take the player ranked `rank` there.
  const used = new Set();
  const build = (rank) => CATEGORIES.map((_, c) => {
    const pick = [...PLAYERS].sort((x, y) => y.ratings[c] - x.ratings[c]).slice(rank).find((p) => !used.has(p.id));
    used.add(pick.id);
    return pick.id;
  });
  const good = team('good', build(40));
  const weak = team('weak', build(90));
  const gap = strength(ratingsOf(good)) - strength(ratingsOf(weak));
  assert(gap > 3 && gap < 9, `test builds are ${gap} apart`);
  const bySum = [...PLAYERS].sort((x, y) => strength(y.ratings) - strength(x.ratings));
  let wins = 0;
  for (let i = 0; i < 4000; i++) if (buildTournament([good, weak]).championId === 'good') wins++;
  assert(wins > 2600 && wins < 3960, `better build won ${wins}/4000`);
  for (let n = 2; n <= 8; n++) {
    const t = buildTournament(Array.from({ length: n }, (_, i) => team(`t${i}`, bySum.slice(i, i + 12).map((p) => p.id))));
    assert.strictEqual(t.games.length, n - 1);
  }
  // Longest possible 8-player tournament (every game close), before the champion finale.
  const sizes = [2, 2, 1, 1, 1];
  const longest = (T.intro + sizes.length * T.closeBeat + T.walkout) / SCALE / 1000;
  assert(longest < 75, `tournament takes ${longest}s`);
  console.log(`ok - 356 unique players, brackets 2-8, better build wins ${(wins / 40).toFixed(1)}%`);
}

(async () => {
  const { server, io: ioServer } = createServer();
  await new Promise((r) => server.listen(0, r));
  url = `http://localhost:${server.address().port}`;
  poolAndOdds();
  await simultaneousBids();
  await disconnects();
  await skipAndSolo();
  await allIn();
  await testMode();
  await partyMoves();
  await partyModes();
  for (const n of [2, 3, 5, 6, 8]) await fullGame(n);
  console.log('ALL RULE TESTS PASSED');
  ioServer.close();
  process.exit(0);
})().catch((err) => {
  console.error('FAILED:', err.message);
  process.exit(1);
});
