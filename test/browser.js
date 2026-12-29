'use strict';
// Plays full games by clicking the real UI in separate browser windows (needs Edge or Chrome installed).
// Usage: node test/browser.js <players> [screenshotDir] [--chaos]
const players = Number(process.argv[2] || 2);
const shots = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : null;
const chaos = process.argv.includes('--chaos');
process.env.TIME_SCALE = process.env.TIME_SCALE || '0.2';
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright-core');
const { createServer } = require('../server');

const sleep = (n) => new Promise((r) => setTimeout(r, n));

(async () => {
  const { server, io, rooms } = createServer();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  const errors = [];
  const windows = [];
  const shot = async (w, name) => { if (shots) await w.page.screenshot({ path: path.join(shots, `${players}p-${name}.png`) }); };

  async function open(i, link) {
    // Window 2 is a desktop, window 3 a small phone, the rest are regular phones.
    const viewport = i === 1 ? { width: 1366, height: 800 } : i === 2 ? { width: 360, height: 640 } : { width: 390, height: 800 };
    const context = await browser.newContext({ viewport, hasTouch: i !== 1 });
    await context.addInitScript(() => localStorage.setItem('bbd-howto', '1')); // skip the first-visit explainer
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`window ${i}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`window ${i}: ${m.text()}`));
    await page.goto(link);
    return { i, context, page, gone: false };
  }
  const state = (w) => w.page.evaluate(() => window.__state || null);
  const room = () => [...rooms.values()][0];
  const live = () => windows.filter((w) => !w.gone);
  const until = async (fn, what, timeout = 30000) => {
    const end = Date.now() + timeout;
    while (!(await fn())) {
      if (Date.now() > end) throw new Error(`Stuck waiting for ${what}`);
      await sleep(60);
    }
  };

  // Create and join through the forms, using the share link.
  windows.push(await open(0, url));
  await shot(windows[0], '01-home');
  await windows[0].page.fill('#name', 'Ava');
  await windows[0].page.click('#create-btn');
  await until(async () => !!(await state(windows[0])), 'room');
  const code = (await state(windows[0])).code;
  const names = ['Ben', 'Cleo', 'Dre', 'Eli', 'Fatima <b>', 'Gus', 'Hana Longname'];
  for (let i = 1; i < players; i++) {
    const w = await open(i, `${url}/?room=${code}`);
    windows.push(w);
    await w.page.fill('#name', names[i - 1]);
    if (await w.page.isHidden('#code')) await w.page.click('#join-btn'); // opens the code box
    await w.page.fill('#code', code);
    await w.page.click('#join-btn');
  }
  await until(async () => (await state(windows[0])).players.length === players, 'everyone to join');
  await shot(windows[0], '02-lobby');
  await windows[0].page.click('#start-btn');

  // Click around like a person would.
  const act = async (w) => {
    await w.page.evaluate(() => {
      const s = window.__state;
      if (!s || s.phase !== 'auction' || !s.lot) return;
      const usable = (el) => el && !el.disabled && el.offsetParent !== null;
      const pick = [...document.querySelectorAll('#my-slots .pick')];
      if (pick.length) return pick[Math.floor(Math.random() * pick.length)].click();
      const bids = [...document.querySelectorAll('.bid')].filter(usable);
      const pass = document.querySelector('#pass-btn');
      const r = Math.random();
      if (r < 0.12 && bids.length) bids[Math.floor(Math.random() * bids.length)].click();
      else if (r < 0.5 && usable(pass)) pass.click();
    });
  };

  // Every window must show the same thing as the server.
  let syncChecks = 0;
  async function checkSync() {
    const stamp = () => {
      const r = room();
      return JSON.stringify([r.phase, r.lot && [r.lot.seq, r.lot.stage, r.lot.bid]]);
    };
    const before = stamp();
    await sleep(120);
    const views = await Promise.all(live().map((w) => w.page.evaluate(() => {
      const s = window.__state;
      if (s.phase !== 'auction') return null;
      return {
        data: JSON.stringify([s.lot.seq, s.lot.stage, s.lot.bid, s.lot.bidderId, s.players.map((p) => [p.money, p.slots])]),
        screen: `${document.querySelector('#p-name').textContent}|${document.querySelector('#price').textContent}`,
        money: s.players.map((p) => p.money),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    })));
    if (stamp() !== before || views.some((v) => !v)) return;
    syncChecks++;
    assert.strictEqual(new Set(views.map((v) => v.data)).size, 1, 'windows disagree on state');
    assert.strictEqual(new Set(views.map((v) => v.screen)).size, 1, 'windows show different players or prices');
    assert(views[0].money.every((m) => m >= 0), 'negative money');
    assert(views.every((v) => v.overflow <= 0), `page scrolls sideways ${views.map((v) => v.overflow)}`);
  }

  // Two windows tap +$1 at the same moment on the first player.
  const two = windows.slice(0, 2);
  await Promise.all(two.map((w) => w.page.waitForFunction(() => window.__state.lot && !document.querySelector('.bid[data-inc="1"]').disabled)));
  await Promise.all(two.map((w) => w.page.evaluate(() => document.querySelector('.bid[data-inc="1"]').click())));
  await sleep(100);
  assert.strictEqual(room().lot.bid, 1, 'two simultaneous +$1 taps must give a $1 bid');
  assert(room().lot.bidderId);
  await Promise.all(two.map((w) => w.page.waitForSelector('#toast:not([hidden])', { timeout: 1000 }).catch(() => null)));
  const toasts = await Promise.all(two.map((w) => w.page.locator('#toast').textContent()));
  assert.strictEqual(toasts.filter((t) => t.startsWith('Beaten to it')).length, 1, `expected one loser, got ${toasts}`);
  console.log('ok - simultaneous taps: first one wins, the other is told');

  const done = {};
  const once = async (key, fn) => { if (!done[key]) { done[key] = true; await fn(); } };
  const started = Date.now();
  let step = 0;
  while (room().phase === 'auction') {
    assert(Date.now() - started < 15 * 60000, 'draft never finished');
    const lot = room().lot;
    const filled = room().players.reduce((n, p) => n + p.slots.filter(Boolean).length, 0);
    if (filled >= 4) await once('shot3', async () => {
      for (const w of live().slice(0, 3)) await shot(w, `03-auction-w${w.i}`);
      await live()[0].page.locator('.rival').first().click();
      await shot(live()[0], '04-rival-build');
      await live()[0].page.click('#modal .close');
    });
    if (lot && lot.stage === 'assign') await once('shotAssign', async () => {
      const w = live().find((x) => room().players[x.i].id === lot.bidderId);
      if (w) await shot(w, '05-assign');
    });
    if (filled >= players * 2) await once('refresh', async () => {
      const w = live()[1];
      const before = (await state(w)).you;
      const mine = JSON.stringify(room().get(before).slots);
      await w.page.reload();
      await until(async () => { const s = await state(w); return s && s.you === before; }, 'refresh to rejoin');
      assert(room().get(before).connected && !room().get(before).bot);
      assert.strictEqual(room().players.length, players);
      assert(JSON.stringify(room().get(before).slots).startsWith(mine.slice(0, 1)));
      console.log('ok - refresh mid-auction rejoined the same seat');
    });
    if (chaos && players > 2 && filled >= players * 3) await once('quit', async () => {
      const w = windows[0]; // the host leaves for good
      const id = (await state(w)).you;
      await w.context.close();
      w.gone = true;
      await until(async () => room().get(id).bot && room().hostId !== id, 'bot and new host');
      console.log('ok - host left for good: new host chosen, bot playing the seat');
    });
    await Promise.all(live().map((w) => act(w).catch((e) => { if (!/context|closed|navigation/i.test(e.message)) throw e; })));
    if (++step % 12 === 0) await checkSync();
    await sleep(70);
  }

  console.log(`draft done in ${Math.round((Date.now() - started) / 1000)}s, ${syncChecks} sync checks`);
  assert(room().players.every((p) => p.slots.every(Boolean)), 'a category was left empty');
  assert(room().players.every((p) => p.money >= 0));

  const watcher = live()[live().length - 1];
  await until(async () => (await state(watcher)).phase === 'reveal', 'reveal');
  await shot(watcher, '06-reveal');
  await until(async () => room().tourney.stage === 'beat', 'first matchup');
  await sleep(room().tourney.duration * 0.5);
  await shot(watcher, '07-matchup');
  await until(async () => room().phase === 'finale', 'finale', 90000);
  await sleep(room().tourney.duration * 0.9);
  await shot(watcher, '09-finale');
  await until(async () => (await Promise.all(live().map(state))).every((s) => s.phase === 'done'), 'results everywhere');
  await sleep(400);
  const views = await Promise.all(live().map(state));
  const bracket = (s) => JSON.stringify([s.tourney.rounds, s.tourney.championId, s.players.map((p) => p.slots)]);
  assert.strictEqual(new Set(views.map(bracket)).size, 1, 'windows disagree on results');
  assert.strictEqual(views[0].tourney.rounds.flat().filter((m) => !m.bye).length, players - 1);
  await shot(watcher, '10-results');
  assert.strictEqual(await watcher.page.locator('#show-cards .vcard').count(), 12);
  await watcher.page.click('#view-btn');
  assert.strictEqual(await watcher.page.locator('#champ-build .locker-tile').count(), 12);
  await watcher.page.click('#back-btn');
  console.log('ok - reveal, bracket, finale and results match on every window');

  const host = live().find((w) => room().players.find((p) => p.id === room().hostId) && w.page);
  let pressed = false;
  for (const w of live()) {
    if (await w.page.locator('#again-btn').isVisible()) { await w.page.click('#again-btn'); pressed = true; break; }
  }
  assert(host && pressed, 'no window had Play Again');
  await until(async () => (await Promise.all(live().map(state))).every((s) => s.phase === 'lobby' && s.code === code), 'same room lobby');
  console.log('ok - Play Again returns everyone to the same room');

  assert.deepStrictEqual(errors, [], 'browser errors');
  console.log(`PASSED with ${players} windows${chaos ? ' (chaos)' : ''}`);
  await browser.close();
  io.close();
  process.exit(0);
})().catch((err) => {
  console.error('FAILED:', err.stack);
  process.exit(1);
});
