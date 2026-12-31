'use strict';
// One game room. The server owns every rule: timers, bids, money, order and results.
const crypto = require('crypto');
const { PLAYERS, CATEGORIES } = require('./players');
const PHOTOS = require('./photos.json'); // links to freely licensed Wikimedia photos, see tools/find-photos.js
const { buildTournament, shuffle, power, ratingOf } = require('./tournament');
const party = require('./party');
const { RULES, SPEEDS, DEFAULTS, CHOICES, HECKLES, TAUNTS, STEAL_FEE, SCOUT_COST, chemistry, clean } = party;

// TIME_SCALE < 1 speeds everything up for automated tests. Leave it unset in production.
const SCALE = Number(process.env.TIME_SCALE) > 0 ? Number(process.env.TIME_SCALE) : 1;
const ms = (n) => Math.round(n * SCALE);

const T = {
  bid: ms(SPEEDS.normal.bid),
  assign: ms(SPEEDS.normal.assign),
  turn: ms(SPEEDS.normal.turn),
  freePick: ms(45000), // broke players choosing where their free leftovers go
  steal: ms(3500),
  predict: ms(2500), // how long into a matchup predictions stay open
  sold: ms(1800),
  unsold: ms(1500),
  solo: ms(1600),
  reveal: ms(7000),
  intro: ms(1500),
  beat: ms(7200), // one matchup on screen (two quarterfinals share a split screen)
  closeBeat: ms(8200), // close games get slow motion
  walkout: ms(4000),
  finale: ms(15500),
  botAfter: ms(60000),
  hostAfter: ms(4000),
};

const START_MONEY = 35;
const BOARD = 6; // players on show in a snake draft
const MAX_PLAYERS = 8;
const COLORS = ['#ff5a36', '#2fb4ff', '#38d97a', '#ffc93c', '#b274ff', '#ff5fa8', '#21e0d0', '#f2f2f2'];

class Room {
  constructor(code, io, onEmpty) {
    this.code = code;
    this.io = io;
    this.onEmpty = onEmpty;
    this.players = [];
    this.hostId = null;
    this.phase = 'lobby';
    this.queue = [];
    this.lot = null;
    this.lotSeq = 0;
    this.tourney = null;
    this.timer = null; // the single "what happens next" timer
    this.botTimers = [];
    this.hostTimer = null;
    this.idleTimer = null;
    this.gameNo = 0;
    this.settings = { ...DEFAULTS };
    this.rule = 'none';
    this.cats = party.ALL_CATS;
    this.pauseLeft = null;
    this.viewers = new Set(); // TV screens watching without playing
    this.history = [];
    this.pending = null;
    // remembered across Play Again, keyed by member ids
    this.crown = [];
    this.plunger = [];
    this.record = { last: new Map(), champ: '', streak: 0, titles: new Map() };
  }

  // ---------- membership ----------

  get(id) { return this.players.find((p) => p.id === id); }

  uniqueName(raw) {
    const base = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) || 'Player';
    let name = base;
    for (let n = 2; this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()); n++) {
      name = `${base.slice(0, 12)} ${n}`;
    }
    return name;
  }

  join(socket, rawName) {
    if (this.phase !== 'lobby') return { error: 'That game has already started.' };
    if (this.players.length >= MAX_PLAYERS) return { error: 'That room is full (8 players).' };
    const color = COLORS.find((c) => !this.players.some((p) => p.color === c));
    const player = this.member(crypto.randomBytes(5).toString('hex'), this.uniqueName(rawName), color);
    this.players.push(player);
    this.attach(socket, player);
    return { ok: true, code: this.code, token: player.token, id: player.id };
  }

  member(id, name, color) {
    const player = {
      id, name, color,
      token: crypto.randomBytes(16).toString('hex'),
      socketId: null,
      connected: false,
      bot: false,
      awayTimer: null,
      teamOf: null, // set for the second person of a 2v2 team
      persona: null,
    };
    this.resetBuild(player);
    return player;
  }

  resetBuild(p) {
    Object.assign(p, {
      money: this.startMoney(), slots: Array(12).fill(null), teamOf: null, teamName: null,
      scoutUsed: false, scout: null, stealUsed: false, passes: 0, brokeAt: 0, taunt: null,
      clout: 0, champPick: null, picks: new Map(), heckles: 0,
    });
  }

  startMoney() { return RULES[this.rule].money || START_MONEY; }

  // ---------- teams ----------
  // A "team" is whoever owns a build: one person, or in 2v2 the first of two partners.
  teams() { return this.players.filter((p) => !p.teamOf); }
  members(team) { return this.players.filter((p) => p === team || p.teamOf === team.id); }
  teamFor(playerId) {
    const p = this.get(playerId);
    return p && p.teamOf ? this.get(p.teamOf) : p;
  }
  teamName(team) { return team.teamName || team.name; }
  teamBot(team) { return this.members(team).every((m) => m.bot); }
  teamKey(team) { return this.members(team).map((m) => m.id).sort().join('+'); }

  // Reclaim a seat after a refresh or dropped connection.
  // strong = same browser tab, so it may take over a socket that hasn't timed out yet.
  rejoin(socket, token, strong) {
    const player = this.players.find((p) => p.token === token);
    if (!player) return { error: 'Your seat in that room is gone.' };
    if (player.connected && player.socketId !== socket.id) {
      if (!strong) return { error: 'That seat is already in use on another screen.' };
      const old = this.io.sockets.sockets.get(player.socketId);
      if (old) {
        old.data.room = null;
        old.data.playerId = null;
        old.leave(this.code);
        old.emit('kicked', 'You opened this game somewhere else.');
      }
    }
    this.attach(socket, player);
    return { ok: true, code: this.code, token: player.token, id: player.id };
  }

  attach(socket, player) {
    clearTimeout(player.awayTimer);
    clearTimeout(this.idleTimer);
    const wasBot = player.bot;
    player.socketId = socket.id;
    player.connected = true;
    player.bot = false;
    socket.data.room = this.code;
    socket.data.playerId = player.id;
    socket.join(this.code);
    const host = this.get(this.hostId);
    if (!host || (!host.connected && !this.hostTimer)) this.hostId = player.id;
    if (wasBot && this.pauseLeft === null) this.scheduleBots();
    this.broadcast();
  }

  disconnect(playerId, socketId) {
    const player = this.get(playerId);
    if (!player || player.socketId !== socketId) return;
    player.connected = false;
    player.socketId = null;
    clearTimeout(player.awayTimer);
    player.awayTimer = setTimeout(() => this.away(player), T.botAfter);
    if (this.hostId === player.id) this.scheduleHostHandoff();
    this.checkIdle();
    this.broadcast();
  }

  // A TV or laptop that shows the game without taking a seat.
  watch(socket) {
    socket.data.room = this.code;
    socket.data.playerId = null;
    socket.join(this.code);
    this.viewers.add(socket.id);
    this.broadcast();
    return { ok: true, code: this.code };
  }

  unwatch(socketId) { this.viewers.delete(socketId); }

  // The player tapped "Leave room".
  quit(playerId, socketId) {
    if (this.phase === 'lobby') return this.remove(playerId);
    this.disconnect(playerId, socketId);
    const player = this.get(playerId);
    // Their name stays on the results screen; Play Again clears the seat.
    if (player && this.phase === 'done') {
      player.bot = true;
      this.broadcast();
    }
  }

  // Gone for more than 60 seconds.
  away(player) {
    if (player.connected) return;
    if (this.phase === 'lobby') return this.remove(player.id);
    player.bot = true;
    this.broadcast();
    if (this.pauseLeft === null) this.scheduleBots();
  }

  remove(playerId) {
    const player = this.get(playerId);
    if (!player) return;
    clearTimeout(player.awayTimer);
    this.players = this.players.filter((p) => p !== player);
    if (this.hostId === player.id) this.pickHost();
    if (!this.players.length) return this.destroy();
    this.checkIdle();
    this.broadcast();
  }

  scheduleHostHandoff() {
    clearTimeout(this.hostTimer);
    this.hostTimer = setTimeout(() => {
      this.hostTimer = null;
      const host = this.get(this.hostId);
      if (host && host.connected) return;
      this.pickHost();
      this.broadcast();
    }, T.hostAfter);
  }

  pickHost() {
    const next = this.players.find((p) => p.connected) || this.players[0];
    this.hostId = next ? next.id : null;
  }

  checkIdle() {
    clearTimeout(this.idleTimer);
    if (this.players.some((p) => p.connected)) return;
    this.idleTimer = setTimeout(() => this.destroy(), 10 * 60 * 1000);
  }

  destroy() {
    clearTimeout(this.timer);
    clearTimeout(this.hostTimer);
    clearTimeout(this.idleTimer);
    this.clearBots();
    this.players.forEach((p) => clearTimeout(p.awayTimer));
    this.onEmpty(this.code);
  }

  later(delay, fn) {
    clearTimeout(this.timer);
    this.pending = fn;
    this.timer = setTimeout(fn, delay);
  }

  // ---------- settings ----------

  configure(playerId, changes) {
    if (playerId !== this.hostId) return { error: 'Only the host can change settings.' };
    if (this.phase !== 'lobby') return { error: 'The game has started.' };
    for (const [key, allowed] of Object.entries(CHOICES)) {
      if (allowed.includes(changes[key])) this.settings[key] = changes[key];
    }
    this.broadcast();
    return { ok: true };
  }

  persona(playerId, data) {
    const p = this.get(playerId);
    if (!p || this.phase !== 'lobby') return { error: 'You can only change that in the lobby.' };
    const jingle = Array.isArray(data.jingle)
      ? data.jingle.filter((n) => Number.isInteger(n) && n >= 0 && n < party.NOTES).slice(0, 4) : [];
    p.persona = { name: clean(data.name, 16), phrase: clean(data.phrase, 44), jingle };
    this.broadcast();
    return { ok: true };
  }

  // Classic mode ignores the party settings.
  active() { return this.settings.mode === 'party' ? this.settings : DEFAULTS; }

  // ---------- auction ----------

  empties(p) { return this.cats.filter((i) => !p.slots[i]).length; }
  openCats(p) { return this.cats.filter((i) => !p.slots[i]); }

  canOutbid(p) {
    const lot = this.lot;
    return this.empties(p) > 0 && p.id !== lot.bidderId && p.money > lot.bid;
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Only the host can start.' };
    if (this.phase !== 'lobby') return { error: 'Already started.' };
    if (this.players.length < 2) return { error: 'You need at least 2 players.' };
    const set = this.active();
    if (set.teams === 'duo' && (this.players.length < 4 || this.players.length % 2)) {
      return { error: '2v2 teams need 4, 6 or 8 players.' };
    }
    const twists = Object.keys(RULES).filter((k) => k !== 'none' && k !== 'random');
    this.rule = set.rule === 'random' ? twists[Math.floor(Math.random() * twists.length)] : set.rule;
    this.cats = set.length === 6 ? party.SHORT_CATS : party.ALL_CATS;
    this.snake = set.draft === 'snake';
    this.phase = 'auction';
    this.gameNo++;
    this.tourney = null;
    this.history = [];
    this.pauseLeft = null;
    this.players.forEach((p) => this.resetBuild(p));
    if (set.teams === 'duo') {
      const order = shuffle(this.players);
      for (let i = 0; i < order.length; i += 2) {
        order[i + 1].teamOf = order[i].id;
        order[i].teamName = `${order[i].name} & ${order[i + 1].name}`;
      }
    }
    const fits = RULES[this.rule].pool;
    const ids = shuffle(PLAYERS.map((p) => p.id));
    this.queue = fits ? [...ids.filter((i) => fits(PLAYERS[i])), ...ids.filter((i) => !fits(PLAYERS[i]))] : ids;
    if (this.snake) {
      this.turns = shuffle(this.teams()).map((p) => p.id);
      this.pickNo = 0;
      this.board = this.queue.splice(0, Math.max(BOARD, this.turns.length));
    }
    this.nextLot();
    return { ok: true };
  }

  timing(key) { return ms(SPEEDS[this.active().speed][key]); }
  bidTime() { return this.active().speed === 'normal' ? T.bid : this.timing('bid'); }
  assignTime() { return this.active().speed === 'normal' ? T.assign : this.timing('assign'); }
  turnTime() { return this.active().speed === 'normal' ? T.turn : this.timing('turn'); }

  newLot(pid, extra) {
    this.lot = {
      seq: ++this.lotSeq,
      pid,
      stage: 'bidding',
      bid: 0,
      bidderId: null,
      passed: new Set(),
      declined: new Set(),
      category: null,
      auto: false,
      free: false,
      mystery: false,
      allIn: false,
      stolenFrom: null,
      raises: [],
      war: null,
      guesses: new Map(), // member id -> who they think will get this player
      deadline: 0,
      duration: 0,
      want: new Map(), // bot price limits for this player
      ...extra,
    };
  }

  // Start a timed step of the current lot.
  stage(stage, duration, next) {
    this.lot.stage = stage;
    this.setClock(duration);
    this.later(duration, next);
    this.broadcast();
    this.scheduleBots();
  }

  nextLot() {
    this.clearBots();
    const unfinished = this.teams().filter((p) => this.empties(p) > 0);
    if (!unfinished.length) return this.startReveal();
    if (this.snake) return this.nextTurn();
    // Only people with money can still buy. When there are none, broke players
    // are shown the leftovers one at a time and choose where each one goes.
    const buyers = unfinished.filter((p) => p.money > 0);
    const pid = this.queue.shift();
    if (!buyers.length) {
      const next = unfinished.sort((a, b) => this.empties(b) - this.empties(a))[0];
      this.newLot(pid, { free: true, bidderId: next.id });
      return this.stage('assign', T.freePick, () => this.autoAssign());
    }
    this.newLot(pid);
    if (buyers.length === 1) {
      // The last person who can still pay gets every new player for $1.
      this.lot.bid = 1;
      this.lot.bidderId = buyers[0].id;
      return this.stage('solo', T.solo, () => this.closeLot());
    }
    this.lot.mystery = !!RULES[this.rule].mystery || Math.random() < party.MYSTERY_CHANCE;
    this.stage('bidding', this.bidTime(), () => this.closeLot());
  }

  setClock(duration) {
    this.lot.duration = duration;
    this.lot.deadline = Date.now() + duration;
  }

  // Checks shared by every action on the current lot.
  acting(playerId, seq, stage) {
    const p = this.teamFor(playerId);
    const lot = this.lot;
    if (this.pauseLeft !== null) return { error: 'The host has paused the game.' };
    if (!p || this.phase !== 'auction' || !lot || lot.stage !== stage || lot.seq !== seq) return { error: 'Too late.' };
    return { p, lot };
  }

  bid(playerId, seq, amount) {
    const { p, lot, error } = this.acting(playerId, seq, 'bidding');
    if (error) return { error };
    if (Date.now() > lot.deadline) return { error: 'Too late.' };
    if (!Number.isInteger(amount) || amount < 1) return { error: 'Bids are whole dollars.' };
    if (this.empties(p) === 0) return { error: 'Your build is full.' };
    if (lot.bidderId === p.id) return { error: 'You already have the high bid.' };
    // First bid to arrive wins a tie: a second bid for the same amount is no longer higher.
    if (amount <= lot.bid) return { error: `Beaten to it. Bid is $${lot.bid}.` };
    if (amount > p.money) return { error: `You only have $${p.money}.` };
    lot.bid = amount;
    lot.bidderId = p.id;
    lot.allIn = amount === p.money;
    lot.raises.push(p.id);
    // Two people trading raises is a bidding war.
    const [a, b, c, d] = lot.raises.slice(-4);
    lot.war = d && a === c && b === d && a !== b ? [a, b] : null;
    lot.passed.clear();
    this.setClock(this.bidTime());
    this.later(this.bidTime(), () => this.closeLot());
    if (this.allPassed()) return this.closeLot(), { ok: true };
    this.broadcast();
    this.scheduleBots();
    return { ok: true };
  }

  pass(playerId, seq) {
    const { p, error } = this.acting(playerId, seq, 'bidding');
    if (error) return { error };
    if (!this.canOutbid(p)) return { error: 'Nothing to pass on.' };
    this.lot.passed.add(p.id);
    p.passes++;
    if (this.allPassed()) this.closeLot();
    else this.broadcast();
    return { ok: true };
  }

  // True when everyone who can still bid has passed (or nobody can).
  allPassed() {
    return this.teams().every((p) => !this.canOutbid(p) || this.lot.passed.has(p.id));
  }

  closeLot() {
    const lot = this.lot;
    if (!lot || (lot.stage !== 'bidding' && lot.stage !== 'solo')) return;
    this.clearBots();
    const winner = lot.bidderId && this.get(lot.bidderId);
    if (!winner) {
      this.queue.push(lot.pid);
      lot.stage = 'unsold';
      this.setClock(T.unsold);
      this.later(T.unsold, () => this.nextLot());
      this.broadcast();
      return;
    }
    winner.money -= lot.bid;
    if (this.stealers().length) return this.stage('steal', T.steal, () => this.toAssign());
    this.toAssign();
  }

  // Who could use their steal card on the player just sold.
  stealers() {
    const lot = this.lot;
    return this.teams().filter((p) => p.id !== lot.bidderId && !p.stealUsed
      && this.empties(p) > 0 && p.money >= lot.bid + STEAL_FEE);
  }

  steal(playerId, seq) {
    const { p, lot, error } = this.acting(playerId, seq, 'steal');
    if (error) return { error };
    if (!this.stealers().includes(p)) return { error: 'You cannot steal this one.' };
    const victim = this.get(lot.bidderId);
    lot.bid += STEAL_FEE;
    p.money -= lot.bid;
    p.stealUsed = true;
    victim.money += lot.bid; // their price back, plus the fee
    lot.stolenFrom = victim.id;
    lot.bidderId = p.id;
    this.toAssign();
    return { ok: true };
  }

  keep(playerId, seq) {
    const { p, lot, error } = this.acting(playerId, seq, 'steal');
    if (error) return { error };
    lot.declined.add(p.id);
    if (this.stealers().every((s) => lot.declined.has(s.id))) this.toAssign();
    else this.broadcast();
    return { ok: true };
  }

  toAssign() {
    const winner = this.get(this.lot.bidderId);
    if (winner.money === 0 && !winner.brokeAt) winner.brokeAt = this.lot.seq;
    this.stage('assign', this.assignTime(), () => this.autoAssign());
  }

  autoAssign() {
    const open = this.openCats(this.get(this.lot.bidderId));
    this.place(this.get(this.lot.bidderId), open[Math.floor(Math.random() * open.length)], true);
  }

  assign(playerId, seq, category) {
    const { p, lot, error } = this.acting(playerId, seq, 'assign');
    if (error || lot.bidderId !== p.id) return { error: error || 'Too late.' };
    if (!this.cats.includes(category)) return { error: 'Pick a category.' };
    if (p.slots[category]) return { error: 'That category is already filled.' };
    this.place(p, category, false);
    return { ok: true };
  }

  place(p, category, auto) {
    const lot = this.lot;
    if (lot.stage !== 'assign') return;
    this.clearBots();
    p.slots[category] = { pid: lot.pid, price: lot.bid };
    for (const [memberId, guess] of lot.guesses) {
      const m = this.get(memberId);
      if (m && guess === p.id) m.clout++;
    }
    this.log(p, category, lot.bid, lot.stolenFrom);
    lot.category = category;
    lot.auto = auto;
    this.sold();
  }

  log(team, category, price, stolenFrom) {
    this.history.push({ n: this.history.length + 1, name: PLAYERS[this.lot.pid].name, team: team.id, price, category, stolen: !!stolenFrom });
  }

  sold() {
    this.lot.stage = 'sold';
    this.setClock(T.sold);
    this.later(T.sold, () => this.nextLot());
    this.broadcast();
  }

  scout(playerId, seq, category) {
    const { p, lot, error } = this.acting(playerId, seq, 'bidding');
    if (error) return { error };
    if (p.scoutUsed) return { error: 'You have used your scout this game.' };
    if (!this.cats.includes(category)) return { error: 'Pick a category.' };
    const reserved = lot.bidderId === p.id ? lot.bid : 0;
    if (p.money - reserved < SCOUT_COST) return { error: `Scouting costs $${SCOUT_COST}.` };
    p.money -= SCOUT_COST;
    p.scoutUsed = true;
    if (p.money === 0 && !p.brokeAt) p.brokeAt = lot.seq;
    // Only this team is told, and only a rough tier.
    p.scout = { seq, category, tier: party.tierOf(PLAYERS[lot.pid].ratings[category]) };
    if (this.allPassed()) this.closeLot();
    else this.broadcast();
    return { ok: true };
  }

  // ---------- snake draft ----------

  turnTeam() {
    const n = this.turns.length;
    const round = Math.floor(this.pickNo / n);
    const at = round % 2 ? n - 1 - (this.pickNo % n) : this.pickNo % n;
    return this.get(this.turns[at]);
  }

  nextTurn() {
    while (!this.empties(this.turnTeam())) this.pickNo++;
    this.newLot(this.board[0], { bidderId: this.turnTeam().id });
    this.stage('snake', this.turnTime(), () => this.autoPick());
  }

  snakePick(playerId, seq, choice, category) {
    const { p, lot, error } = this.acting(playerId, seq, 'snake');
    if (error || lot.bidderId !== p.id) return { error: error || 'It is not your turn.' };
    if (!Number.isInteger(choice) || choice < 0 || choice >= this.board.length) return { error: 'Pick a player.' };
    if (!this.cats.includes(category) || p.slots[category]) return { error: 'Pick an empty category.' };
    this.take(p, choice, category, false);
    return { ok: true };
  }

  take(p, choice, category, auto) {
    this.clearBots();
    const pid = this.board[choice];
    this.board.splice(choice, 1, this.queue.shift());
    this.lot.pid = pid;
    this.lot.category = category;
    this.lot.auto = auto;
    p.slots[category] = { pid, price: 0 };
    this.log(p, category, 0);
    this.pickNo++;
    this.sold();
  }

  // Best rating for an open category, with some noise so it is not perfect.
  autoPick() {
    const p = this.turnTeam();
    let best = null;
    this.board.forEach((pid, choice) => this.openCats(p).forEach((category) => {
      const score = PLAYERS[pid].ratings[category] + Math.random() * 25;
      if (!best || score > best.score) best = { choice, category, score };
    }));
    this.take(p, best.choice, best.category, true);
  }

  // ---------- pause ----------

  pause(playerId, on) {
    if (playerId !== this.hostId) return { error: 'Only the host can pause.' };
    if (this.phase !== 'auction') return { error: 'You can only pause the draft.' };
    if (on && this.pauseLeft === null) {
      this.pauseLeft = Math.max(0, this.lot.deadline - Date.now());
      clearTimeout(this.timer);
      this.clearBots();
    } else if (!on && this.pauseLeft !== null) {
      this.lot.deadline = Date.now() + this.pauseLeft;
      this.later(this.pauseLeft, this.pending);
      this.pauseLeft = null;
      this.scheduleBots();
    }
    this.broadcast();
    return { ok: true };
  }

  // ---------- stand-in bot ----------

  clearBots() {
    this.botTimers.forEach(clearTimeout);
    this.botTimers = [];
  }

  scheduleBots() {
    this.clearBots();
    const lot = this.lot;
    if (this.phase !== 'auction' || !lot || this.pauseLeft !== null) return;
    const soon = (delay, fn) => this.botTimers.push(setTimeout(fn, ms(delay)));
    for (const bot of this.teams().filter((p) => this.teamBot(p))) {
      if (lot.stage === 'bidding' && this.canOutbid(bot) && !lot.passed.has(bot.id)) {
        soon(900 + Math.random() * 2200, () => this.botBid(bot, lot.seq));
      } else if (lot.stage === 'assign' && lot.bidderId === bot.id) {
        soon(1500, () => this.botAssign(bot, lot.seq));
      } else if (lot.stage === 'steal' && !lot.declined.has(bot.id) && this.stealers().includes(bot)) {
        soon(600, () => this.keep(bot.id, lot.seq));
      } else if (lot.stage === 'snake' && lot.bidderId === bot.id) {
        soon(1500, () => { if (this.lot === lot && lot.stage === 'snake') this.autoPick(); });
      }
    }
  }

  botBid(bot, seq) {
    const lot = this.lot;
    if (!this.teamBot(bot) || !lot || lot.seq !== seq || lot.stage !== 'bidding' || !this.canOutbid(bot)) return;
    if (!lot.want.has(bot.id)) {
      // Spend roughly an even share of the budget, with some variety.
      const share = bot.money / this.empties(bot);
      lot.want.set(bot.id, Math.max(1, Math.round(share * (0.4 + Math.random() * 1.3))));
    }
    const next = lot.bid + 1;
    if (next <= Math.min(lot.want.get(bot.id), bot.money)) this.bid(bot.id, seq, next);
    else this.pass(bot.id, seq);
  }

  botAssign(bot, seq) {
    const lot = this.lot;
    if (!this.teamBot(bot) || !lot || lot.seq !== seq || lot.stage !== 'assign') return;
    const ratings = PLAYERS[lot.pid].ratings;
    let best = -1;
    let bestScore = -Infinity;
    this.openCats(bot).forEach((i) => {
      const score = ratings[i] + Math.random() * 30;
      if (score > bestScore) [best, bestScore] = [i, score];
    });
    this.place(bot, best, false);
  }

  // ---------- party actions ----------

  emit(event) { this.io.to(this.code).emit('fx', event); }

  // Throttle for buttons people can mash.
  cooling(p, key, wait) {
    const now = Date.now();
    if (now - (p[key] || 0) < wait) return true;
    p[key] = now;
    return false;
  }

  heckle(playerId, i) {
    const p = this.get(playerId);
    if (!p || !HECKLES[i] || this.phase === 'lobby') return { error: 'Not now.' };
    if (this.cooling(p, 'heckledAt', 3000)) return { error: 'Easy. Wait a second.' };
    p.heckles++;
    this.emit({ type: 'heckle', i, name: p.name, color: p.color });
    return { ok: true };
  }

  taunt(playerId, i) {
    const team = this.teamFor(playerId);
    if (!team || !TAUNTS[i] || this.phase === 'lobby') return { error: 'Not now.' };
    team.taunt = i;
    this.broadcast();
    return { ok: true };
  }

  // Games a person may still predict or cheer: the ones about to be, or just being, played.
  openGames() {
    const t = this.tourney;
    if (!t) return [];
    if (t.stage === 'intro') return t.beats[0];
    if (t.stage === 'walkout') return t.beats[t.started];
    if (t.stage === 'beat' && Date.now() - t.stageStart < T.predict) return t.beats[t.started - 1];
    return [];
  }

  predict(playerId, data) {
    const p = this.get(playerId);
    const team = this.teamFor(playerId);
    if (!p) return { error: 'Not now.' };
    // who will get the player on the block
    if (this.phase === 'auction') {
      const lot = this.lot;
      if (!lot || lot.stage !== 'bidding' || lot.seq !== data.seq || !this.get(data.id)) return { error: 'Too late.' };
      if (!lot.passed.has(team.id) && this.canOutbid(team)) return { error: 'Pass first, then guess.' };
      lot.guesses.set(p.id, data.id);
      this.broadcast();
      return { ok: true };
    }
    // the champion, before the games start
    if (data.champion) {
      const early = this.tourney && ['reveal', 'intro'].includes(this.tourney.stage);
      if (!early || !this.get(data.id)) return { error: 'Too late.' };
      p.champPick = data.id;
      this.broadcast();
      return { ok: true };
    }
    const game = this.openGames().find((g) => g.r === data.r && g.m === data.m);
    if (!game) return { error: 'Too late.' };
    const match = this.tourney.rounds[game.r][game.m];
    if (![match.aId, match.bId].includes(data.id) || [match.aId, match.bId].includes(team.id)) {
      return { error: 'Pick one of the two playing.' };
    }
    p.picks.set(`${game.r}:${game.m}`, data.id);
    this.broadcast();
    return { ok: true };
  }

  hype(playerId, id) {
    const p = this.get(playerId);
    const t = this.tourney;
    if (!p || !t || t.stage !== 'beat') return { error: 'No game on.' };
    const team = this.teamFor(playerId).id;
    const ok = t.beats[t.started - 1].some((g) => {
      const match = t.rounds[g.r][g.m];
      const sides = [match.aId, match.bId];
      return sides.includes(id) && !sides.includes(team);
    });
    if (!ok) return { error: 'You can only cheer from the stands.' };
    if (!this.cooling(p, 'hypedAt', 120)) this.emit({ type: 'hype', id });
    return { ok: true };
  }

  // ---------- reveal + tournament ----------

  startReveal() {
    this.phase = 'reveal';
    this.lot = null;
    this.pauseLeft = null;
    this.prepareTournament();
    this.tourStage('reveal', T.reveal, () => this.startIntro());
  }

  // Shh. A player who goes by this name turns every pick into a 99 Mike Conley.
  // It happens after the draft, so nobody sees it coming.
  secretSwap() {
    const pid = PLAYERS.find((p) => p.name === 'Mike Conley').id;
    const secret = (m) => m.name.trim().toLowerCase().replace(/\s+/g, ' ') === 'mike conley';
    this.teams().filter((team) => this.members(team).some(secret)).forEach((team) => {
      this.cats.forEach((i) => { team.slots[i] = { pid, price: team.slots[i] ? team.slots[i].price : 0, rating: 99 }; });
    });
  }

  // Results come from tournament.js. This only decides how they are presented.
  prepareTournament() {
    this.secretSwap();
    const bracket = buildTournament(this.teams(), Math.random, this.cats);
    bracket.games.forEach((g) => {
      const match = bracket.rounds[g.r][g.m];
      match.note = this.rivalry(match.aId, match.bId);
    });
    const total = bracket.rounds.length;
    const beats = [];
    for (let r = 0; r < total; r++) {
      const games = bracket.games.filter((g) => g.r === r);
      const size = r === total - 3 ? 2 : 1; // quarterfinals run two at a time
      for (let i = 0; i < games.length; i += size) beats.push(games.slice(i, i + size));
    }
    this.tourney = { ...bracket, beats, started: 0, done: 0, stage: 'reveal', stageStart: 0, duration: 0 };
  }

  // Banner for a matchup with history behind it.
  rivalry(aId, bId) {
    const [a, b] = [aId, bId].map((id) => this.teamKey(this.get(id)));
    const { champ, streak, last } = this.record;
    if (streak >= 2 && (champ === a || champ === b)) return `${streak + 1}-PEAT ON THE LINE`;
    if (last.has([a, b].sort().join('|'))) return 'REVENGE GAME';
    return streak === 1 && (champ === a || champ === b) ? 'TITLE DEFENCE' : '';
  }

  // Remember results for the next game in this room.
  remember() {
    const t = this.tourney;
    const key = (id) => this.teamKey(this.get(id));
    let worst = null;
    t.rounds.forEach((matches, r) => matches.forEach((match) => {
      if (!match.result) return;
      const { winnerId, scoreA, scoreB } = match.result;
      const loserId = winnerId === match.aId ? match.bId : match.aId;
      this.record.last.set([key(match.aId), key(match.bId)].sort().join('|'), key(winnerId));
      if (r === 0 && (!worst || Math.abs(scoreA - scoreB) > worst.gap)) worst = { id: loserId, gap: Math.abs(scoreA - scoreB) };
    }));
    const champ = key(t.championId);
    this.record.streak = this.record.champ === champ ? this.record.streak + 1 : 1;
    this.record.champ = champ;
    this.record.titles.set(champ, (this.record.titles.get(champ) || 0) + 1);
    this.crown = this.members(this.get(t.championId)).map((m) => m.id);
    this.plunger = worst ? this.members(this.get(worst.id)).map((m) => m.id) : [];
  }

  // Predictions score one point per game and three for the champion.
  clout(p) {
    const t = this.tourney;
    let points = p.clout;
    if (!t || (this.phase !== 'finale' && this.phase !== 'done')) return points;
    for (const [game, id] of p.picks) {
      const [r, m] = game.split(':').map(Number);
      if (t.rounds[r][m].result.winnerId === id) points++;
    }
    return points + (p.champPick === t.championId ? 3 : 0);
  }

  awards() {
    const teams = this.teams();
    const picks = teams.flatMap((team) => this.cats.filter((i) => team.slots[i]).map((i) => ({
      team, price: team.slots[i].price, rating: ratingOf(team.slots[i], i), name: PLAYERS[team.slots[i].pid].name,
    })));
    const out = [];
    const add = (title, who, detail) => out.push({ title, who, detail });
    const top = picks.slice().sort((a, b) => b.rating - a.rating)[0];
    if (top) add('Best Pick', this.teamName(top.team), `${top.name} (${top.rating})`);
    const paid = picks.filter((x) => x.price > 0);
    const over = paid.slice().sort((a, b) => (b.price - (b.rating - 55) / 5) - (a.price - (a.rating - 55) / 5))[0];
    if (over) add('Biggest Overpay', this.teamName(over.team), `$${over.price} for ${over.name} (${over.rating})`);
    const steal = paid.slice().sort((a, b) => b.rating / (b.price + 1) - a.rating / (a.price + 1))[0];
    if (steal) add('Best Steal', this.teamName(steal.team), `${steal.name} (${steal.rating}) for $${steal.price}`);
    const passer = teams.slice().sort((a, b) => b.passes - a.passes)[0];
    if (passer.passes) add('Pass Master', this.teamName(passer), `${passer.passes} passes`);
    const broke = teams.filter((p) => p.brokeAt).sort((a, b) => a.brokeAt - b.brokeAt)[0];
    if (broke) add('Broke First', this.teamName(broke), 'spent every dollar');
    if (this.phase === 'finale' || this.phase === 'done') {
      const seer = this.players.slice().sort((a, b) => this.clout(b) - this.clout(a))[0];
      if (this.clout(seer)) add('Best Predictor', seer.name, `${this.clout(seer)} points`);
      const loud = this.players.slice().sort((a, b) => b.heckles - a.heckles)[0];
      if (loud.heckles) add('Loudest Heckler', loud.name, `${loud.heckles} heckles`);
    }
    return out;
  }

  startIntro() {
    this.phase = 'tournament';
    this.tourStage('intro', T.intro, () => this.playBeat(0));
  }

  tourStage(stage, duration, next) {
    Object.assign(this.tourney, { stage, stageStart: Date.now(), duration });
    if (next) this.later(duration, next);
    this.broadcast();
  }

  margin(game) {
    const { result } = this.tourney.rounds[game.r][game.m];
    return Math.abs(result.scoreA - result.scoreB);
  }

  playBeat(index) {
    const t = this.tourney;
    if (index >= t.beats.length) return this.startFinale();
    t.started = index + 1;
    t.done = index;
    const close = t.beats[index].some((g) => this.margin(g) <= 5);
    const isFinalNext = index + 1 === t.beats.length - 1;
    this.tourStage('beat', close ? T.closeBeat : T.beat, () => (isFinalNext ? this.walkout(index + 1) : this.playBeat(index + 1)));
  }

  // The two finalists walk out before the championship game.
  walkout(finalBeat) {
    this.phase = 'tournament';
    this.tourney.started = finalBeat;
    this.tourney.done = finalBeat;
    this.tourStage('walkout', T.walkout, () => this.playBeat(finalBeat));
  }

  allPlayed() {
    this.tourney.started = this.tourney.beats.length;
    this.tourney.done = this.tourney.beats.length;
  }

  startFinale() {
    this.phase = 'finale';
    this.allPlayed();
    this.tourStage('finale', T.finale, () => this.finish());
  }

  finish() {
    clearTimeout(this.timer);
    if (this.phase !== 'done') this.remember();
    this.phase = 'done';
    this.allPlayed();
    this.tourStage('done', 0, null);
  }

  // ---------- hidden test mode ----------

  // Fills the room with 8 pretend players and random drafts, then jumps to the tournament.
  startTest(from) {
    clearTimeout(this.timer);
    this.clearBots();
    this.test = from;
    this.gameNo++;
    const you = this.players[0];
    const names = ['Nova', 'Blaze', 'Frost', 'Volt', 'Echo', 'Titan', 'Ace'];
    this.rule = 'none';
    this.cats = party.ALL_CATS;
    this.players = [you, ...names.map((name, i) => this.member(`fake${i}`, name, COLORS.filter((c) => c !== you.color)[i]))];
    const pool = shuffle(PLAYERS.map((p) => p.id));
    this.players.forEach((p) => {
      this.resetBuild(p);
      p.money = 0;
      p.slots = Array.from({ length: 12 }, () => ({ pid: pool.pop(), price: 1 + Math.floor(Math.random() * 5) }));
      p.taunt = Math.floor(Math.random() * TAUNTS.length);
    });
    this.lot = null;
    this.prepareTournament();
    if (from === 'final') this.walkout(this.tourney.beats.length - 1);
    else if (from === 'champion') this.startFinale();
    else this.startIntro();
    return { ok: true };
  }

  skip(playerId) {
    if (playerId !== this.hostId) return { error: 'Only the host can skip.' };
    if (this.phase === 'reveal' || this.phase === 'tournament') this.startFinale();
    else if (this.phase === 'finale') this.finish();
    else return { error: 'Nothing to skip.' };
    return { ok: true };
  }

  again(playerId) {
    if (playerId !== this.hostId) return { error: 'Only the host can restart.' };
    if (this.phase !== 'done') return { error: 'The game is still going.' };
    if (this.test) return this.startTest(this.test);
    clearTimeout(this.timer);
    this.clearBots();
    this.phase = 'lobby';
    this.lot = null;
    this.tourney = null;
    this.players.filter((p) => p.bot).forEach((p) => clearTimeout(p.awayTimer));
    this.players = this.players.filter((p) => !p.bot);
    this.rule = 'none';
    this.cats = party.ALL_CATS;
    this.history = [];
    this.players.forEach((p) => {
      this.resetBuild(p);
      if (!p.connected) {
        clearTimeout(p.awayTimer);
        p.awayTimer = setTimeout(() => this.away(p), T.botAfter);
      }
    });
    this.broadcast();
    return { ok: true };
  }

  // ---------- what devices are allowed to see ----------

  // Presentation hints for a finished result: was it close, a blowout, an upset?
  flavor(match) {
    const { winnerId, scoreA, scoreB } = match.result;
    const gap = Math.abs(scoreA - scoreB);
    const loserId = winnerId === match.aId ? match.bId : match.aId;
    const [w, l] = [winnerId, loserId].map((id) => this.get(id));
    const upset = !!w && !!l && power(w, this.cats) < power(l, this.cats) - 1;
    return { close: gap <= 5, blowout: gap >= 18, upset };
  }

  card(pid) {
    const { name, pos, era } = PLAYERS[pid];
    return { name, pos, era };
  }

  lotState() {
    const lot = this.lot;
    // A mystery player stays hidden until someone has bought them.
    const hidden = lot.mystery && ['bidding', 'unsold'].includes(lot.stage);
    const { pos, era, name } = PLAYERS[lot.pid];
    const player = hidden
      ? { pos, era, name: 'Mystery player', mystery: true, photo: null }
      : { pos, era, name, photo: PHOTOS[name] || null };
    return {
      seq: lot.seq,
      stage: lot.stage,
      player,
      bid: lot.bid,
      bidderId: lot.bidderId,
      passed: [...lot.passed],
      declined: [...lot.declined],
      stealers: lot.stage === 'steal' ? this.stealers().map((p) => p.id) : [],
      category: lot.category,
      auto: lot.auto,
      free: lot.free,
      allIn: lot.allIn,
      war: lot.war,
      stolenFrom: lot.stolenFrom,
      deadline: lot.deadline,
      duration: lot.duration,
      board: lot.stage === 'snake' ? this.board.map((pid) => ({ ...this.card(pid), photo: PHOTOS[PLAYERS[pid].name] || null })) : null,
    };
  }

  snapshot() {
    const revealed = ['reveal', 'tournament', 'finale', 'done'].includes(this.phase);
    const state = {
      code: this.code,
      phase: this.phase,
      gameNo: this.gameNo,
      categories: CATEGORIES,
      cats: this.cats,
      settings: this.settings,
      rule: RULES[this.rule].name,
      twist: this.rule !== 'none',
      paused: this.pauseLeft !== null,
      startMoney: this.startMoney(),
      now: Date.now(),
      players: this.teams().map((p) => {
        const members = this.members(p);
        return {
          id: p.id,
          name: this.teamName(p),
          color: p.color,
          connected: members.some((m) => m.connected),
          bot: this.teamBot(p),
          members: members.map((m) => m.name),
          money: p.money,
          chem: chemistry(p.slots, this.cats),
          persona: (members.find((m) => m.persona) || {}).persona || null,
          taunt: p.taunt === null ? '' : TAUNTS[p.taunt],
          crown: members.some((m) => this.crown.includes(m.id)),
          plunger: members.some((m) => this.plunger.includes(m.id)),
          titles: this.record.titles.get(this.teamKey(p)) || 0,
          slots: p.slots.map((s, i) => {
            if (!s) return null;
            const slot = { ...this.card(s.pid), price: s.price };
            if (revealed) slot.rating = ratingOf(s, i); // never sent before the reveal
            return slot;
          }),
        };
      }),
      history: this.history.slice(-120),
      lot: this.lot ? this.lotState() : null,
      tourney: null,
      awards: revealed && this.tourney ? this.awards() : [],
      revealEnds: this.phase === 'reveal' ? this.tourney.stageStart + this.tourney.duration : 0,
    };
    const t = this.tourney;
    if (t && this.phase !== 'reveal') {
      // Results are only sent once their game has started.
      const keys = (count) => new Set(t.beats.slice(0, count).flat().map((g) => `${g.r}:${g.m}`));
      const shown = keys(t.started);
      const finished = keys(t.done);
      const all = this.phase === 'finale' || this.phase === 'done';
      const known = (r, m) => all || t.rounds[r][m].bye || finished.has(`${r}:${m}`);
      state.tourney = {
        stage: t.stage,
        stageStart: t.stageStart,
        duration: t.duration,
        beat: t.stage === 'beat' ? t.beats[t.started - 1] : null,
        next: t.stage === 'intro' ? t.beats[0] : t.stage === 'walkout' ? t.beats[t.started] : null,
        championId: all ? t.championId : null,
        rounds: t.rounds.map((matches, r) => matches.map((match, m) => {
          // A later-round spot stays blank until the game that feeds it is over.
          const feeder = (side, id) => (r === 0 || known(r - 1, 2 * m + side) ? id : null);
          const visible = match.result && (all || shown.has(`${r}:${m}`));
          return {
            aId: feeder(0, match.aId),
            bId: feeder(1, match.bId),
            bye: match.bye,
            note: match.note || '',
            result: visible ? { ...match.result, ...this.flavor(match) } : null,
          };
        })),
      };
    }
    return state;
  }

  // Everyone gets the same board, plus what only they may see.
  broadcast() {
    const state = this.snapshot();
    const hostTeam = this.teamFor(this.hostId);
    for (const p of this.players) {
      if (!p.socketId) continue;
      const team = this.teamFor(p.id);
      const host = p.id === this.hostId;
      this.io.to(p.socketId).emit('state', {
        ...state,
        you: team.id,
        self: p.id,
        host,
        hostId: host ? team.id : hostTeam && hostTeam !== team ? hostTeam.id : null,
        mine: {
          scoutUsed: team.scoutUsed,
          scout: team.scout && this.lot && team.scout.seq === this.lot.seq ? team.scout : null,
          stealUsed: team.stealUsed,
          clout: this.clout(p),
          guess: this.lot ? this.lot.guesses.get(p.id) || null : null,
          champPick: p.champPick,
          picks: Object.fromEntries(p.picks),
          persona: p.persona,
        },
      });
    }
    for (const id of this.viewers) {
      this.io.to(id).emit('state', { ...state, you: null, self: null, host: false, hostId: hostTeam && hostTeam.id, mine: null });
    }
  }
}

module.exports = { Room, T, COLORS };
