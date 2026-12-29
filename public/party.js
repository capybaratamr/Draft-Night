'use strict';
// The extras: settings, persona, steals and scouting, heckles, predictions, hype,
// taunts, awards, history, pause and the champion card. app.js calls render().
window.Party = (() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const HECKLES = ['OVERPAY!', 'ROBBERY!', 'AIRHORN', 'crickets…', 'WASHED!', 'Take my money!'];
  const TAUNTS = [
    'Start the car.', 'You drafted THAT?', 'This one’s for the group chat.', 'Easy money.',
    'I’ve seen your bench.', 'Hope you saved your receipt.', 'Lights out.', 'Be gentle with me.',
  ];
  let A = null; // helpers from app.js
  let S = null;
  let chosen = null; // snake draft: the card tapped, before choosing its category
  let chosenSeq = 0;
  let lastGoing = '';
  let tickTimer = 0;

  const team = (id) => S.players.find((p) => p.id === id);
  const mine = () => team(S.you);
  const short = (p) => { const first = p.name.split(' ')[0]; return A.esc(first.slice(0, 7)); };
  const teamTag = (p) => `<b style="color:${p.color}">${A.esc(p.name)}</b>`;

  // ---------- modal sheets ----------
  function sheet(html) {
    $('#modal-body').innerHTML = html;
    $('#modal-body')._html = html;
    $('#modal').hidden = false;
  }
  const closeSheet = () => { $('#modal').hidden = true; };

  // ---------- lobby ----------
  const LABELS = {
    mode: ['Game mode', { classic: 'Classic', party: 'Party (twists and settings)' }],
    rule: ['Rule card', {
      none: 'No twist', oldschool: 'Old school (before 2000)', modern: 'Modern era', bigs: 'Bigs only', guards: 'Guards only',
      short: 'Short money ($20)', rich: 'High rollers ($60)', mystery: 'All mystery players', random: 'Surprise me',
    }],
    length: ['Categories', { 12: '12 (full)', 6: '6 (quick)' }],
    speed: ['Timer', { relaxed: 'Relaxed', normal: 'Normal', fast: 'Fast' }],
    draft: ['Draft type', { auction: 'Auction', snake: 'Snake (no money)' }],
    teams: ['Teams', { solo: 'Every player for themselves', duo: '2v2 partners (4, 6 or 8)' }],
  };
  function renderSettings() {
    const host = S.host;
    const keys = S.settings.mode === 'party' ? Object.keys(LABELS) : ['mode'];
    A.setHTML($('#settings'), keys.map((key) => {
      const [label, options] = LABELS[key];
      return `<div class="setting"><span class="label">${label}</span><div class="seg">${Object.entries(options)
        .sort((x, y) => (key === 'length' ? y[0] - x[0] : 0))
        .map(([v, text]) => `<button type="button" class="btn ${String(S.settings[key]) === v ? 'on' : ''}" data-set="${key}" data-value="${v}" ${host ? '' : 'disabled'}>${text}</button>`).join('')}</div></div>`;
    }).join(''));
  }

  const jingleNames = ['G', 'A', 'C', 'D', 'E', 'G↑'];
  function renderPersona(prev) {
    if (prev && prev.phase === 'lobby') return;
    const saved = S.mine.persona || JSON.parse(localStorage.getItem('bbd-persona') || 'null') || { name: '', phrase: '', jingle: [0, 2, 4, 5] };
    $('#pn').value = saved.name;
    $('#pp').value = saved.phrase;
    $('#notes').innerHTML = [0, 1, 2, 3].map((i) => `<button type="button" class="btn" data-note="${saved.jingle[i] ?? 0}" aria-label="Note ${i + 1}">${jingleNames[saved.jingle[i] ?? 0]}</button>`).join('');
    // send what this device remembered so it does not have to be typed again
    if (!S.mine.persona && (saved.name || saved.phrase)) A.send('persona', saved);
  }
  const personaForm = () => ({ name: $('#pn').value, phrase: $('#pp').value, jingle: $$('#notes [data-note]').map((b) => Number(b.dataset.note)) });

  const HOWTO = [
    ['The auction', 'Everyone has money and builds one custom player. Real players come up one at a time. Outbid your friends, then choose which category they fill.'],
    ['Hidden ratings', 'Only the category you choose counts, and ratings stay secret until the draft ends. Spend it all if you like: broke players pick free leftovers at the end.'],
    ['The tournament', 'Custom players fight it out in a bracket. While you wait: guess winners, cheer from the stands and heckle. Tricks to try: All in, one steal and one scout per game.'],
  ];
  function howTo(page = 0) {
    const [title, text] = HOWTO[page];
    sheet(`<h3>${title}</h3><p>${text}</p><p class="muted">${page + 1} of ${HOWTO.length}</p>
      <button class="btn wood" data-howto="${page + 1}">${page + 1 < HOWTO.length ? 'Next' : 'Got it'}</button>
      <button class="btn" data-howto="${HOWTO.length}">Skip</button>`);
    localStorage.setItem('bbd-howto', '1');
  }

  // ---------- auction ----------
  function renderAuction(prev) {
    const lot = S.lot;
    const me = mine();
    const watching = !me;
    const bidding = lot.stage === 'bidding' && !S.paused;
    const money = me ? me.money : 0;
    const isFull = !me || S.cats.every((i) => me.slots[i]);
    const high = lot.bidderId === S.you;
    const snake = S.settings.mode === 'party' && S.settings.draft === 'snake';
    if (lot.seq !== chosenSeq) { chosen = null; chosenSeq = lot.seq; }

    $('#pause-btn').hidden = !S.host;
    A.setHTML($('#pause-btn'), Art.ui(S.paused ? 'play' : 'pause'));
    $('#actions').hidden = snake;

    const allin = $('#allin-btn');
    allin.textContent = money ? `All in $${money}` : 'All in';
    allin.disabled = !bidding || high || isFull || money <= lot.bid;
    const scout = $('#scout-btn');
    scout.textContent = S.mine && S.mine.scoutUsed ? 'Scouted' : 'Scout $3';
    scout.disabled = !bidding || !S.mine || S.mine.scoutUsed || isFull || money - (high ? lot.bid : 0) < 3;

    const stealing = lot.stage === 'steal';
    const canSteal = stealing && lot.stealers.includes(S.you) && !lot.declined.includes(S.you);
    $('#steal').hidden = !canSteal;
    const done = !watching && isFull;
    $('#done').hidden = !done;
    $('.bids').hidden = snake || canSteal || done;
    $('#allin-btn').hidden = done;
    $('#scout-btn').hidden = done;
    if (canSteal) $('#steal-btn').textContent = `Steal for $${lot.bid + 3}`;

    // once you are out of the running for this one, call who gets him
    const out = !watching && lot.stage === 'bidding' && (lot.passed.includes(S.you) || (!high && (isFull || money <= lot.bid)));
    // the guess button takes the Pass button's place
    $('#guess-btn').hidden = !out;
    $('#pass-btn').hidden = out;
    if (out) {
      const pick = S.mine.guess && team(S.mine.guess);
      A.setHTML($('#guess-btn'), pick ? `${Art.seat(pick.seat)}${A.esc(pick.name.split(' ')[0].slice(0, 7))}?` : 'Guess who');
    }
    if ($('#guess-list') && (!out || Number($('#guess-list').dataset.seq) !== lot.seq)) closeSheet();
    if (done) {
      $('#pass-btn').hidden = true;
      $('#notice').textContent = '';
    }
    const scouted = S.mine && S.mine.scout;
    $('#scouted').hidden = !scouted;
    if (scouted) A.setHTML($('#scouted'), `${Art.ui('search')}Scout report: ${S.categories[scouted.category]} is ${scouted.tier}`);

    const war = lot.war && lot.stage === 'bidding' ? lot.war.map(team) : null;
    $('#war').hidden = !war;
    $('#card').classList.toggle('warred', !!war);
    if (war && war[0] && war[1]) A.setHTML($('#war'), `${teamTag(war[0])}<i>VS</i>${teamTag(war[1])}<small>BIDDING WAR</small>`);
    if (war && (!prev || !prev.lot || !prev.lot.war)) Sound.play('boom');

    // snake draft: the board of players still available
    const board = $('#board');
    board.hidden = lot.stage !== 'snake';
    $('#card').classList.toggle('snaking', lot.stage === 'snake');
    if (lot.board) {
      A.setHTML(board, `<h3>${high ? 'Your pick' : `${A.esc(team(lot.bidderId).name)} is picking`}</h3>${lot.board.map((p, i) => `
        <button type="button" data-choice="${i}" class="${chosen === i ? 'on' : ''}" ${high ? '' : 'disabled'}>
          <img src="${p.photo ? A.esc(p.photo.url) : Art.art(p)}" class="${p.photo ? 'photo' : ''}" alt="" referrerpolicy="no-referrer">
          <b>${A.esc(p.name)}</b><small>${p.pos} · ${p.era}</small></button>`).join('')}`);
    }
    if (lot.stage === 'steal' && prev && prev.lot && prev.lot.stage !== 'steal') Sound.play('tick');
  }

  // Called every frame while the auction clock runs.
  function countdown(lot, left) {
    const el = $('#going');
    let text = '';
    if (lot.stage === 'bidding' && lot.bid > 0 && left < 3000 && left > 0) text = left > 1500 ? 'Going once…' : 'Going twice…';
    if (text !== lastGoing) {
      el.textContent = text;
      el.classList.toggle('on', !!text);
      if (text) Sound.play('heartbeat');
      lastGoing = text;
    }
  }

  // ---------- reveal, results ----------
  function renderAwards() {
    const html = S.awards.length ? `<h3>Draft night awards</h3>${S.awards.map((a) => `
      <div><small>${a.title}</small><b>${A.esc(a.who)}</b><span>${A.esc(a.detail)}</span></div>`).join('')}` : '';
    $$('.awards').forEach((el) => A.setHTML(el, html));
  }

  const chips = (label, list, on, attr, name = (p) => A.esc(p.name)) => `<span>${label}</span>${list.map((p) => `
    <button type="button" ${attr}="${p.id}" class="${on === p.id ? 'on' : ''}" style="--c:${p.color}" aria-label="${A.esc(p.name)}">${Art.seat(p.seat)}<span>${name(p)}</span></button>`).join('')}`;
  const tauntButton = () => `<button type="button" class="btn" id="taunt-btn">${mine() && mine().taunt ? `Taunt: ${A.esc(mine().taunt)}` : 'Pick your pre-game taunt'}</button>`;
  const tauntSheet = () => sheet(`<h3>Your pre-game taunt</h3>${TAUNTS.map((t, i) => `
    <button type="button" class="btn ${mine() && mine().taunt === t ? 'on' : ''}" data-taunt="${i}">${t}</button>`).join('')}`);

  function renderReveal() {
    $('#pregame').hidden = !S.mine;
    if (S.mine) A.setHTML($('#pregame'), `<div class="chips">${chips('Who wins it all?', S.players, S.mine.champPick, 'data-champ')}</div>${tauntButton()}`);
    renderAwards();
  }

  // ---------- the stands: what people not playing can do during the tournament ----------
  function renderStands() {
    const box = $('#stands');
    const t = S.tourney;
    clearTimeout(tickTimer);
    if (!t || !S.mine || !['intro', 'walkout', 'beat'].includes(t.stage)) return A.setHTML(box, '');
    const games = t.beat || t.next || [];
    const elapsed = A.serverNow() - t.stageStart;
    const open = t.stage !== 'beat' || elapsed < 2400;
    const deciding = t.stage === 'beat' && elapsed >= 4400; // clear the screen for the winning play
    let html = '';
    if (t.stage === 'intro' && !S.mine.champPick) html += `<div class="chips">${chips('Champion?', S.players, S.mine.champPick, 'data-champ', short)}</div>`;
    for (const g of deciding ? [] : games) {
      const match = t.rounds[g.r][g.m];
      const sides = [match.aId, match.bId].map(team);
      if (!sides[0] || !sides[1] || sides.some((p) => p.id === S.you)) continue;
      const pick = S.mine.picks[`${g.r}:${g.m}`];
      if (open) {
        html += `<div class="chips">${chips('Winner?', sides, pick, `data-pick-${g.r}-${g.m}`, short)}</div>`;
      } else if (t.stage === 'beat') {
        html += `<div class="chips hype">${sides.map((p) => `<button type="button" data-hype="${p.id}" style="--c:${p.color}">${Art.cat(8)}${short(p)}</button>`).join('')}</div>`;
      }
    }
    html += `<button type="button" class="tool heckle-open" aria-label="Heckle">${Art.ui('horn')}</button>`;
    A.setHTML(box, html);
    // swap predictions for cheer buttons, then put them away
    if (t.stage === 'beat' && !deciding) tickTimer = setTimeout(renderStands, (open ? 2500 : 4450) - elapsed);
  }

  // ---------- champion card ----------
  function championCard() {
    const champ = team(S.tourney.championId);
    const W = 1080;
    const H = 1600;
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = canvas.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#04060d');
    bg.addColorStop(0.45, '#17245a');
    bg.addColorStop(1, '#04060d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    FX.glow(g, champ.color, W / 2, 560, 520, 0.6);
    FX.silhouette(g, FX.POSES.catch, W / 2, 830, 520, champ.color);
    const write = (text, y, size, color, max = W - 80) => {
      g.font = `italic 900 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      g.fillStyle = color;
      g.textAlign = 'center';
      g.fillText(text, W / 2, y, max);
    };
    const persona = champ.persona || {};
    write('DRAFT NIGHT CHAMPION', 80, 56, '#ffcc3d');
    write((persona.name || champ.name).toUpperCase(), 940, 104, '#fff');
    write(persona.name ? `drafted by ${champ.name}` : '', 990, 36, '#aab2d0');
    write(persona.phrase ? `“${persona.phrase}”` : '', 1040, 40, champ.color);
    const picks = S.cats.filter((i) => champ.slots[i]).map((i) => ({ cat: S.categories[i], ...champ.slots[i] }));
    picks.forEach((p, n) => {
      const x = n % 2 ? 560 : 40;
      const y = 1090 + Math.floor(n / 2) * 76;
      g.fillStyle = 'rgba(255,255,255,.08)';
      g.fillRect(x, y, 480, 66);
      g.textAlign = 'left';
      g.fillStyle = p.rating >= 90 ? '#ffcc3d' : p.rating >= 75 ? '#ffa446' : '#fff';
      g.font = 'italic 900 44px "Barlow Condensed", "Arial Narrow", sans-serif';
      g.fillText(String(p.rating), x + 14, y + 48);
      g.fillStyle = '#aab2d0';
      g.font = '700 20px Barlow, system-ui, sans-serif';
      g.fillText(`${p.cat.toUpperCase()} · $${p.price}`, x + 92, y + 27);
      g.fillStyle = '#fff';
      g.font = '800 27px Barlow, system-ui, sans-serif';
      g.fillText(p.name, x + 92, y + 56, 374);
    });
    const beaten = S.tourney.rounds.flat().filter((m) => m.result && m.result.winnerId === champ.id).map((m) => {
      const won = m.aId === champ.id;
      return `${team(won ? m.bId : m.aId).name} ${Math.max(m.result.scoreA, m.result.scoreB)}-${Math.min(m.result.scoreA, m.result.scoreB)}`;
    });
    write(`Beat ${beaten.join(', ')}`, H - 40, 36, '#aab2d0');
    canvas.toBlob(async (blob) => {
      const file = new File([blob], 'draft-night-champion.png', { type: 'image/png' });
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] });
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
  }

  // ---------- heckles and cheers from the room ----------
  function onFx(event) {
    if (event.type === 'hype') {
      Show.hype(event.id);
      if (Math.random() < 0.12) Sound.play('cheer');
      return;
    }
    const el = document.createElement('div');
    el.className = 'bubble';
    el.style.setProperty('--c', event.color);
    el.style.left = `${8 + Math.random() * 46}%`;
    el.innerHTML = `<b>${HECKLES[event.i]}</b><small>${A.esc(event.name)}</small>`;
    $('#bubbles').append(el);
    setTimeout(() => el.remove(), 2200);
    Sound.play(event.i === 2 ? 'airhorn' : event.i === 3 ? 'crickets' : 'pick');
  }

  function openHistory() {
    sheet(`<h3>Pick history</h3>${S.history.length ? `<ol class="history">${[...S.history].reverse().map((h) => {
      const p = team(h.team);
      return `<li><span>${h.n}</span> <b>${A.esc(h.name)}</b> to ${p ? teamTag(p) : '?'}${h.price ? ` for $${h.price}` : ''}
        <small>${S.categories[h.category]}${h.stolen ? ' · stolen' : ''}</small></li>`;
    }).join('')}</ol>` : '<p class="muted">Nobody has been bought yet.</p>'}`);
  }

  // ---------- taps ----------
  function onClick(e) {
    const hit = (sel) => e.target.closest(sel);
    if (hit('.heckle-open')) {
      const tray = $('#tray');
      tray.hidden = !tray.hidden;
      tray.innerHTML = HECKLES.map((h, i) => `<button type="button" data-heckle="${i}">${h}</button>`).join('');
      return;
    }
    const heckle = hit('[data-heckle]');
    if (heckle) A.send('heckle', { i: Number(heckle.dataset.heckle) });
    if (!hit('#tray') || heckle) $('#tray').hidden = true;

    if (hit('#tv-btn')) {
      const code = $('#code').value.trim().toUpperCase();
      if (code.length !== 4) return A.toast('Enter the room code first.');
      location.href = `?tv=${code}`;
    }
    if (hit('#howto-btn')) howTo();
    const page = hit('[data-howto]');
    if (page) {
      if (Number(page.dataset.howto) < HOWTO.length) howTo(Number(page.dataset.howto));
      else closeSheet();
    }
    const set = hit('[data-set]');
    if (set) A.send('settings', { [set.dataset.set]: set.dataset.set === 'length' ? Number(set.dataset.value) : set.dataset.value });
    const note = hit('[data-note]');
    if (note) {
      const next = (Number(note.dataset.note) + 1) % jingleNames.length;
      note.dataset.note = next;
      note.textContent = jingleNames[next];
      Sound.jingle([next]);
    }
    const taunt = hit('[data-taunt]');
    if (taunt) {
      A.send('taunt', { i: Number(taunt.dataset.taunt) });
      closeSheet();
    }
    if (hit('#taunt-btn')) tauntSheet();
    if (hit('#persona-save')) {
      const data = personaForm();
      localStorage.setItem('bbd-persona', JSON.stringify(data));
      A.send('persona', data, (res) => { if (!res.error) A.toast('Saved'); });
      Sound.jingle(data.jingle);
    }
    if (!S) return;
    if (hit('#history-btn')) openHistory();
    if (hit('#pause-btn')) A.send('pause', { on: !S.paused });
    if (hit('#resume-btn')) A.send('pause', { on: false });
    if (hit('#allin-btn')) {
      sheet(`<h3>Are you sure?</h3><p>All <b>$${mine().money}</b> on <b>${A.esc(S.lot.player.name)}</b>. The clock is still running.</p>
        <button class="btn allin" data-allin="${S.lot.seq}">Yes, all in</button><button class="btn" data-close>Cancel</button>`);
    }
    const allin = hit('[data-allin]');
    if (allin) {
      A.send('bid', { seq: Number(allin.dataset.allin), amount: mine().money });
      closeSheet();
    }
    if (hit('[data-close]')) closeSheet();
    if (hit('#scout-btn')) {
      const me = mine();
      sheet(`<h3>Scout which category?</h3><p class="muted">Costs $3, once a game. Only you see the answer.</p><div class="scout-list">${S.cats.filter((i) => !me.slots[i])
        .map((i) => `<button class="btn" data-scout="${i}" data-seq="${S.lot.seq}">${Art.cat(i)}${S.categories[i]}</button>`).join('')}</div>`);
    }
    const scout = hit('[data-scout]');
    if (scout) {
      A.send('scout', { seq: Number(scout.dataset.seq), category: Number(scout.dataset.scout) });
      closeSheet();
    }
    if (hit('#guess-btn')) {
      sheet(`<h3>Who gets them?</h3><div class="scout-list" id="guess-list" data-seq="${S.lot.seq}">${S.players.filter((p) => p.id !== S.you).map((p) => `
        <button type="button" class="btn ${S.mine.guess === p.id ? 'on' : ''}" data-guess="${p.id}" style="color:${p.color}">${Art.seat(p.seat)}${A.esc(p.name)}</button>`).join('')}</div>`);
    }
    if (hit('#steal-btn')) A.send('steal', { seq: S.lot.seq });
    if (hit('#keep-btn')) A.send('keep', { seq: S.lot.seq });
    const guess = hit('[data-guess]');
    if (guess) {
      A.send('predict', { seq: S.lot.seq, id: guess.dataset.guess });
      closeSheet();
    }
    const champ = hit('[data-champ]');
    if (champ) A.send('predict', { champion: true, id: champ.dataset.champ });
    const choice = hit('[data-choice]');
    if (choice) {
      chosen = Number(choice.dataset.choice);
      A.rerender();
      renderAuction(S);
    }
    const button = e.target.closest('#stands button');
    if (button) {
      const pick = [...button.attributes].find((a) => a.name.startsWith('data-pick-'));
      if (pick) {
        const [r, m] = pick.name.slice('data-pick-'.length).split('-').map(Number);
        A.send('predict', { r, m, id: pick.value });
      }
      if (button.dataset.hype) A.send('hype', { id: button.dataset.hype });
    }
    if (hit('#card-btn')) championCard();
  }

  return {
    choice: () => { const now = A.state(); return now.lot && now.lot.seq === chosenSeq ? chosen : null; },
    countdown,
    init(app) {
      A = app;
      A.socket.on('fx', onFx);
      document.addEventListener('click', onClick);
    },
    render(state, prev) {
      S = state;
      $('#paused').hidden = !(S.phase === 'auction' && S.paused);
      $('#resume-btn').hidden = !S.host;
      if (prev && prev.phase !== S.phase) {
        $('#tray').hidden = true;
        if (S.phase !== 'lobby') closeSheet();
      }
      if (S.phase === 'lobby') {
        renderSettings();
        renderPersona(prev);
        $('#persona').hidden = !S.mine;
        if (!localStorage.getItem('bbd-howto') && S.mine) howTo();
      }
      if (S.phase === 'auction' && S.lot) renderAuction(prev);
      if (S.phase === 'reveal') renderReveal();
      if (['tournament', 'finale', 'done'].includes(S.phase)) {
        renderStands();
        renderAwards();
        $('#card-btn').hidden = S.phase !== 'done';
      }
    },
  };
})();
