'use strict';
// Captures the tournament animations at real speed. Usage: node test/visual.js <screenshotDir>
process.env.TIME_SCALE = '0.05';
const path = require('path');
const { chromium } = require('playwright-core');
const { createServer } = require('../server');
const { T } = require('../server/room');
Object.assign(T, { reveal: 800, intro: 1500, game: 4800, finale: 8500 }); // real tournament timings

const dir = process.argv[2];
const sleep = (n) => new Promise((r) => setTimeout(r, n));

(async () => {
  const { server, rooms } = createServer();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  const errors = [];
  const pages = [];
  for (let i = 0; i < 4; i++) {
    const page = await (await browser.newContext({ viewport: i === 3 ? { width: 375, height: 553 } : { width: 390, height: 760 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(i ? `${url}/?room=${[...rooms.keys()][0]}` : url);
    await page.fill('#name', ['Ava', 'Ben', 'Cleo', 'Dre'][i]);
    await page.click(i ? '#join-btn' : '#create-btn');
    await page.waitForSelector('#lobby:not([hidden])');
    pages.push(page);
  }
  const room = [...rooms.values()][0];
  await pages[0].click('#start-btn');
  await pages[3].waitForSelector('#auction:not([hidden])');
  await pages[3].screenshot({ path: path.join(dir, 'v-short-phone.png') });
  // Draft quickly: everyone passes to nobody, a random bidder takes each player.
  while (room.phase === 'auction') {
    const lot = room.lot;
    if (lot.stage === 'bidding' && !lot.bidderId) {
      const who = room.players.find((p) => room.canOutbid(p));
      if (who) room.bid(who.id, lot.seq, 1);
    } else if (lot.stage === 'assign') {
      const who = room.get(lot.bidderId);
      room.assign(who.id, lot.seq, who.slots.findIndex((s) => !s));
    }
    await sleep(10);
  }
  while (!(room.tourney && room.tourney.stage === 'game')) await sleep(10);
  const start = room.tourney.stageStart;
  const g = room.tourney.games[0];
  const match = room.tourney.rounds[g.r][g.m];
  const winner = room.players.findIndex((p) => p.id === match.result.winnerId);
  const loser = room.players.findIndex((p) => p.id === (match.result.winnerId === match.aId ? match.bId : match.aId));
  const outsider = pages.find((_, i) => i !== winner && i !== loser);
  const at = async (ms) => sleep(Math.max(0, start + ms - Date.now()));
  await at(3150);
  await outsider.screenshot({ path: path.join(dir, 'v-advance.png') });
  await at(3900);
  await pages[winner].screenshot({ path: path.join(dir, 'v-you-advance.png') });
  await pages[loser].screenshot({ path: path.join(dir, 'v-eliminated.png') });
  while (room.phase !== 'finale') await sleep(10);
  const fin = room.tourney.stageStart;
  for (const [ms, name] of [[2300, 'v-dunk'], [3000, 'v-slam'], [6500, 'v-champion']]) {
    await sleep(Math.max(0, fin + ms - Date.now()));
    await pages[0].screenshot({ path: path.join(dir, `${name}.png`) });
  }
  console.log(errors.length ? errors : 'no page errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
