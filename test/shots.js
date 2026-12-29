'use strict';
// Plays the whole tournament show in hidden test mode and screenshots each big moment.
// Usage: node test/shots.js <dir> [phone|desktop]
const path = require('path');
const { chromium } = require('playwright-core');
const { createServer } = require('../server');

const [dir, device = 'phone'] = process.argv.slice(2);
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const VIEW = { phone: { width: 390, height: 780 }, desktop: { width: 1366, height: 768 } }[device];

(async () => {
  const { server, rooms } = createServer();
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', args: ['--enable-gpu', '--use-angle=d3d11'] });
  const page = await (await browser.newContext({ viewport: VIEW })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const t0 = Date.now();
  await page.goto(`http://localhost:${server.address().port}/?test=1`);
  await page.waitForFunction(() => window.__state && window.__state.tourney);
  const room = [...rooms.values()][0];
  const shot = (name) => page.screenshot({ path: path.join(dir, `${device}-${name}.png`) });
  const at = async (start, ms) => sleep(Math.max(0, start + ms - Date.now()));
  const fps = () => page.evaluate(() => new Promise((res) => {
    let n = 0; let worst = 0; let prev = performance.now(); const from = prev;
    const tick = (s) => { n++; worst = Math.max(worst, s - prev); prev = s; if (s - from < 1500) requestAnimationFrame(tick); else res({ fps: Math.round((n * 1000) / (s - from)), worst: Math.round(worst), q: +FX.perf.q.toFixed(2) }); };
    requestAnimationFrame(tick);
  }));
  const rates = [];
  let seen = '';
  let beat = 0;
  for (;;) {
    const t = room.tourney;
    const key = `${t.stage}:${t.started}`;
    if (key === seen) { await sleep(15); continue; }
    seen = key;
    const start = t.stageStart;
    if (t.stage === 'intro') { await at(start, 1100); await shot('00-intro'); }
    if (t.stage === 'walkout') { await at(start, 1000); await shot('20-walkout-a'); await at(start, 3600); await shot('21-walkout-b'); }
    if (t.stage === 'beat') {
      beat++;
      const games = t.beats[t.started - 1].map((g) => t.rounds[g.r][g.m]);
      const you = room.players[0].id;
      const game = games.find((m) => m.aId === you || m.bId === you) || games[0];
      const gap = Math.abs(game.result.scoreA - game.result.scoreB);
      const freeze = gap <= 5 ? 5300 : 4200;
      const hit = freeze + 350;
      await at(start, 1150); await shot(`${beat}0-faceoff`);
      if (beat === 1) rates.push(['split screen', await fps()]); else await at(start, 3300);
      await at(start, 3300); await shot(`${beat}1-race`);
      await at(start, freeze + 120); await shot(`${beat}2-freeze`);
      await at(start, hit + 180); await shot(`${beat}3-hit`);
      await at(start, hit + 700); await shot(`${beat}4-crack`);
      await at(start, hit + 1150); await shot(`${beat}5-dust`);
      await at(start, hit + 2150); await shot(`${beat}6-comet`);
    }
    if (t.stage === 'finale') {
      for (const [ms, name] of [[700, '30-dark'], [2900, '31-eyes'], [3700, '32-ignite'], [5700, '33-crouch'], [7100, '34-flight'], [8600, '35-peak'], [9300, '36-dunk'], [9850, '37-land'], [11000, '38-stand'], [12150, '39-trophy'], [12950, '40-name']]) {
        await at(start, ms); await shot(name);
        if (ms === 3700) rates.push(['finale ignite', await fps()]);
      }
      await at(start, 15400); await shot('41-cards');
    }
    if (t.stage === 'done') {
      await sleep(2500); await shot('42-victory'); rates.push(['victory', await fps()]);
      break;
    }
  }
  await page.click('#view-btn'); await shot('43-bracket');
  await page.click('#back-btn');
  await page.click('#again-btn');
  await page.waitForFunction(() => window.__state.tourney && window.__state.tourney.stage === 'intro');
  console.log('show length (s):', Math.round((Date.now() - t0) / 1000), JSON.stringify(rates), errors.length ? errors.slice(0, 5) : 'no errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
