'use strict';
// The device only displays server state and sends actions. No rules are decided here.
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const socket = io();

  let S = null; // latest server state
  let prev = null;
  let offset = 0; // server clock minus this device's clock
  let bestRtt = Infinity;
  let timers = [];
  let stageKey = '';
  let toastTimer = 0;

  const serverNow = () => Date.now() + offset;
  const me = () => S.players.find((p) => p.id === S.you);
  const byId = (id) => S.players.find((p) => p.id === id);
  const filled = (p) => p.slots.filter(Boolean).length;
  const initials = (name) => name.split(/[\s-]+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  const lastName = (name) => {
    const parts = name.split(' ');
    return parts.length > 1 ? parts.slice(1).join(' ') : name;
  };

  // Only touch the DOM when content changed, so taps aren't lost to re-renders.
  function setHTML(el, html) {
    if (el._html !== html) {
      el.innerHTML = html;
      el._html = html;
    }
  }
  function show(id) {
    $$('.screen').forEach((el) => { el.hidden = el.id !== id; });
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2400);
  }
  const send = (event, data, done) => socket.emit(event, data || {}, (res) => {
    if (res && res.error) toast(res.error);
    if (done) done(res || {});
  });

  // ---------- connection, saved seat, clock sync ----------

  const store = {
    save(v) {
      sessionStorage.setItem('bbd', JSON.stringify(v));
      localStorage.setItem('bbd', JSON.stringify(v));
    },
    load() {
      const read = (s) => { try { return JSON.parse(s.getItem('bbd')); } catch { return null; } };
      const tab = read(sessionStorage);
      if (tab) return { ...tab, strong: true };
      const device = read(localStorage);
      return device ? { ...device, strong: false } : null;
    },
    clear() {
      sessionStorage.removeItem('bbd');
      localStorage.removeItem('bbd');
    },
  };
  const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);

  function syncClock() {
    const sent = Date.now();
    socket.emit('time', {}, (res) => {
      const rtt = Date.now() - sent;
      if (rtt <= bestRtt + 40) {
        bestRtt = Math.min(bestRtt, rtt);
        offset = res.now + rtt / 2 - Date.now();
      }
    });
  }

  function goHome(msg) {
    S = null;
    prev = null;
    clearStage();
    closeOverlays();
    show('home');
    if (msg) toast(msg);
  }

  socket.on('connect', () => {
    $('#offline').hidden = true;
    bestRtt = Infinity;
    for (let i = 0; i < 4; i++) setTimeout(syncClock, i * 250);
    const seat = store.load();
    if (seat && (!urlRoom || urlRoom === seat.code)) {
      socket.emit('rejoin', seat, (res) => {
        if (!res.error) return store.save({ code: res.code, token: res.token });
        if (!/already in use/.test(res.error)) store.clear();
        $('#code').value = seat.code;
        goHome(res.error);
      });
    } else if (S) goHome();
  });
  socket.on('disconnect', () => { $('#offline').hidden = false; });
  socket.on('kicked', (msg) => { sessionStorage.removeItem('bbd'); goHome(msg); });
  setInterval(syncClock, 15000);

  // ---------- home + lobby ----------

  $('#name').value = localStorage.getItem('bbd-name') || '';
  $('#code').value = urlRoom;
  if (urlRoom) $('#create-btn').classList.add('ghost');

  function enter(event, data) {
    const name = $('#name').value.trim();
    if (!name) { $('#name').focus(); return toast('Enter your name first.'); }
    localStorage.setItem('bbd-name', name);
    send(event, { ...data, name }, (res) => {
      if (!res.error) {
        store.save({ code: res.code, token: res.token });
        history.replaceState(null, '', `?room=${res.code}`);
      }
    });
  }
  $('#home-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#code').value.trim().toUpperCase();
    if (code.length !== 4) return toast('Enter the 4-letter code, or create a room.');
    enter('join', { code });
  });
  $('#create-btn').addEventListener('click', () => enter('create', {}));
  $('#start-btn').addEventListener('click', () => send('start'));

  function leave() {
    send('leave', {}, () => {
      store.clear();
      history.replaceState(null, '', location.pathname);
      $('#code').value = '';
      goHome();
    });
  }
  $('#leave-btn').addEventListener('click', leave);
  $('#quit-btn').addEventListener('click', leave);

  const shareUrl = () => `${location.origin}/?room=${S.code}`;
  $('#share-btn').addEventListener('click', async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Draft Night', text: `Join my draft: ${S.code}`, url: shareUrl() });
      await navigator.clipboard.writeText(shareUrl());
      toast('Link copied');
    } catch (err) {
      if (err.name !== 'AbortError') toast('Copy the link shown below.');
    }
  });

  function renderLobby() {
    show('lobby');
    $('#lobby-code').textContent = S.code;
    $('#share-link').textContent = shareUrl();
    setHTML($('#lobby-list'), S.players.map((p) => `
      <li style="--c:${p.color}">
        <span class="dot"></span><span class="who">${esc(p.name)}</span>
        ${p.id === S.you ? '<em>You</em>' : ''}${p.id === S.hostId ? '<em class="host">Host</em>' : ''}
        ${p.connected ? '' : '<em>Reconnecting</em>'}
      </li>`).join(''));
    const host = S.you === S.hostId;
    $('#start-btn').hidden = !host;
    $('#start-btn').disabled = S.players.length < 2;
    $('#lobby-status').textContent = S.players.length < 2
      ? `Waiting for players… (${S.players.length}/8, need 2)`
      : host ? `${S.players.length}/8 in. Start when ready.` : `${S.players.length}/8 in. Waiting for the host.`;
  }

  // ---------- auction ----------

  function slotsHTML(p, pickable) {
    return S.categories.map((cat, i) => {
      const s = p.slots[i];
      const tag = pickable && !s ? 'button' : 'div';
      return `<${tag} class="slot ${s ? 'full' : ''} ${pickable && !s ? 'pick' : ''}" data-cat="${i}">
        <small>${cat}</small><span>${s ? esc(lastName(s.name)) : pickable ? 'Tap' : '—'}</span></${tag}>`;
    }).join('');
  }

  function renderAuction() {
    show('auction');
    const lot = S.lot;
    const my = me();
    const holder = byId(lot.bidderId);
    const mineHigh = lot.bidderId === S.you;
    $('#a-code').textContent = `Room ${S.code}`;
    const total = S.players.length * 12;
    $('#a-progress').textContent = `Pick ${Math.min(total, S.players.reduce((n, p) => n + filled(p), 0) + 1)} of ${total}`;

    setHTML($('#rivals'), S.players.filter((p) => p.id !== S.you).map((p) => `
      <button class="rival ${p.id === lot.bidderId ? 'lead' : ''} ${p.connected ? '' : 'away'}" data-id="${p.id}" style="--c:${p.color}">
        <span class="who">${p.bot ? '🤖 ' : p.connected ? '' : '⏳ '}${esc(p.name)}</span>
        <span class="num"><b>$${p.money}</b> ${filled(p)}/12${lot.passed.includes(p.id) ? ' · pass' : ''}</span>
      </button>`).join(''));

    $('#p-meta').textContent = `${lot.player.pos} · ${lot.player.era}`;
    $('#p-name').textContent = lot.player.name;
    $('#jersey').textContent = initials(lot.player.name);
    $('#price').textContent = lot.bid ? `$${lot.bid}` : '$0';
    $('#price').classList.toggle('none', !lot.bid);
    $('#holder').innerHTML = holder
      ? `<span style="color:${holder.color}">${mineHigh ? 'YOU' : esc(holder.name)}</span> ${lot.stage === 'bidding' ? (mineHigh ? 'have the high bid' : 'has the high bid') : ''}`
      : 'No bids yet. Opens at $1';

    const newLot = !prev || !prev.lot || prev.lot.seq !== lot.seq;
    if (newLot) {
      restart($('#card'), 'deal');
      Sound.play('whoosh');
    } else if (prev.lot.bid !== lot.bid) {
      restart($('#price'), 'pop');
      Sound.play('bid');
    }
    if (prev && prev.lot && prev.lot.stage !== lot.stage) {
      if (lot.stage === 'assign') Sound.play('sold');
      if (lot.stage === 'sold') Sound.play('pick');
      if (lot.stage === 'unsold') Sound.play('buzzer');
    }

    const who = holder ? (mineHigh ? 'You' : holder.name) : '';
    const stamp = {
      bidding: '',
      solo: `${who} ${mineHigh ? 'get' : 'gets'} this player for $1`,
      assign: mineHigh ? 'SOLD to you!' : `SOLD! ${who} is choosing…`,
      sold: lot.category === null ? '' : `${who}: ${S.categories[lot.category]}${lot.auto ? ' (time ran out)' : ''}`,
      unsold: 'No bids. Back of the line',
    }[lot.stage];
    $('#stamp').textContent = stamp;
    $('#stamp').className = stamp ? `on ${lot.stage}` : '';
    $('#card').style.setProperty('--hold', holder ? holder.color : 'transparent');

    const bidding = lot.stage === 'bidding';
    $$('.bid').forEach((btn) => {
      const amount = lot.bid + Number(btn.dataset.inc);
      btn.disabled = !bidding || mineHigh || !my.maxBid || amount > my.maxBid;
      btn.querySelector('small').textContent = my.maxBid ? `bid $${amount}` : '';
    });
    const passed = lot.passed.includes(S.you);
    $('#pass-btn').disabled = !bidding || mineHigh || passed || my.maxBid <= lot.bid;
    $('#pass-btn').textContent = passed ? 'Passed' : 'Pass';

    const picking = lot.stage === 'assign' && mineHigh;
    const notice = $('#notice');
    notice.className = picking ? 'urgent' : '';
    notice.textContent = picking ? `Tap a glowing category for ${lot.player.name}. It’s final!`
      : filled(my) === 12 ? 'Your build is complete. Sit back and watch.'
        : bidding && mineHigh ? 'You’re winning this one.'
          : bidding && my.maxBid <= lot.bid ? 'Price is past your max bid.' : '';
    const startedPicking = picking && !$('#auction').classList.contains('picking');
    $('#auction').classList.toggle('picking', picking);
    if (picking && navigator.vibrate && prev && prev.lot && prev.lot.stage !== 'assign') navigator.vibrate(80);

    $('#my-money').textContent = `$${my.money}`;
    $('#my-max').textContent = `$${my.maxBid}`;
    $('#my-filled').textContent = `${filled(my)}/12`;
    setHTML($('#my-slots'), slotsHTML(my, picking));
    if (startedPicking) $('#my-slots').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function restart(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth; // restart the CSS animation
    el.classList.add(cls);
  }

  $$('.bid').forEach((btn) => btn.addEventListener('click', () => {
    send('bid', { seq: S.lot.seq, amount: S.lot.bid + Number(btn.dataset.inc) });
  }));
  $('#pass-btn').addEventListener('click', () => send('pass', { seq: S.lot.seq }));
  $('#my-slots').addEventListener('click', (e) => {
    const slot = e.target.closest('.pick');
    if (slot) send('assign', { seq: S.lot.seq, category: Number(slot.dataset.cat) });
  });
  $('#rivals').addEventListener('click', (e) => {
    const b = e.target.closest('.rival');
    if (b) openBuild(b.dataset.id);
  });

  // Countdown display, driven by the server's deadline.
  let lastSecond = 0;
  function frame() {
    requestAnimationFrame(frame);
    if (!S) return;
    if (S.phase === 'auction' && S.lot) {
      const lot = S.lot;
      const left = Math.max(0, lot.deadline - serverNow());
      const timed = lot.stage === 'bidding' || lot.stage === 'assign';
      const sec = Math.ceil(left / 1000);
      $('#clock-bar').style.transform = `scaleX(${timed ? Math.min(1, left / lot.duration) : 0})`;
      const num = $('#clock-num');
      const text = timed ? String(sec) : '';
      if (num.textContent !== text) num.textContent = text;
      const hot = lot.stage === 'bidding' ? sec <= 3 : lot.bidderId === S.you && sec <= 5;
      $('#card').classList.toggle('hot', timed && hot);
      if (timed && hot && sec !== lastSecond && sec > 0) Sound.play('tick');
      lastSecond = sec;
    } else if (S.phase === 'reveal' && S.tourney === null && revealEnds) {
      $('#reveal-count').textContent = `Tournament tips off in ${Math.max(0, Math.ceil((revealEnds - serverNow()) / 1000))}…`;
    }
  }
  requestAnimationFrame(frame);

  // ---------- builds ----------

  function buildHTML(p, title) {
    const rated = p.slots.filter((s) => s && s.rating !== undefined);
    const avg = rated.length === 12 ? Math.round(rated.reduce((n, s) => n + s.rating, 0) / 12) : null;
    return `<div class="build" style="--c:${p.color}">
      <h3>${esc(title || p.name)}${avg === null ? ` <em>$${p.money} left</em>` : ` <em>OVR ${avg}</em>`}</h3>
      <table>${S.categories.map((cat, i) => {
        const s = p.slots[i];
        const tier = s && s.rating !== undefined ? (s.rating >= 90 ? 'elite' : s.rating >= 75 ? 'good' : s.rating >= 50 ? 'mid' : 'bad') : '';
        return `<tr><th>${cat}</th><td>${s ? esc(s.name) : '<span class="muted">empty</span>'}</td>
          <td class="rt ${tier}">${s ? (s.rating !== undefined ? s.rating : `$${s.price}`) : ''}</td></tr>`;
      }).join('')}</table></div>`;
  }

  let modalId = null;
  function openBuild(id) {
    const p = byId(id);
    if (!p) return;
    modalId = id;
    setHTML($('#modal-body'), buildHTML(p));
    $('#modal').hidden = false;
  }
  $('#modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal' || e.target.closest('.close')) {
      $('#modal').hidden = true;
      modalId = null;
    }
  });

  // ---------- reveal ----------

  let revealEnds = 0;
  function renderReveal() {
    show('reveal');
    if (!prev || prev.phase !== 'reveal') {
      Sound.play('cheer');
    }
    revealEnds = S.revealEnds;
    $('#reveal .skip-btn').hidden = S.you !== S.hostId;
    const order = [...S.players].sort((a, b) => (b.id === S.you) - (a.id === S.you));
    setHTML($('#reveal-grid'), order.map((p) => buildHTML(p)).join(''));
  }

  // ---------- tournament ----------

  const roundName = (r, total) => ['Final', 'Semifinals', 'Quarterfinals'][total - 1 - r];
  const shortName = (r, total) => ['Final', 'Semis', 'Quarters'][total - 1 - r]; // fits phone columns

  function clearStage() {
    timers.forEach(clearTimeout);
    timers = [];
    stageKey = '';
  }
  // Run fn at `at` ms into the current stage. A device that arrives late catches up at once.
  function cue(elapsed, at, fn, scale = 1) {
    const wait = (at - elapsed) * scale;
    if (wait >= 0) timers.push(setTimeout(() => fn(false), wait));
    else fn(true);
  }
  const sfx = (name) => (late) => { if (!late) Sound.play(name); };

  function cardHTML(id, extra, match, side) {
    const p = id && byId(id);
    const score = match && match.result ? (side ? match.result.scoreB : match.result.scoreA) : '';
    if (!p) return `<div class="bcard empty ${extra}"><span class="who">${extra.includes('bye') ? 'BYE' : '?'}</span></div>`;
    return `<div class="bcard ${extra}" style="--c:${p.color}" data-id="${p.id}"><span class="who">${esc(p.name)}</span><b>${score}</b></div>`;
  }

  function bracketHTML(t) {
    const total = t.rounds.length;
    const cur = t.current;
    const cols = t.rounds.map((matches, r) => `<div class="round"><h4>${shortName(r, total)}</h4><div class="matches">
      ${matches.map((m, i) => {
        const live = cur && cur.r === r && cur.m === i;
        const card = (id, side) => {
          let cls = m.bye && !id ? 'bye' : '';
          if (m.result && !live) cls += id === m.result.winnerId ? ' won' : ' out';
          return cardHTML(id, cls, live ? null : m, side);
        };
        return `<div class="match ${live ? 'live' : ''}" data-m="${r}-${i}">${card(m.aId, 0)}${card(m.bId, 1)}</div>`;
      }).join('')}</div></div>`).join('');
    const champ = t.championId;
    return `${cols}<div class="round champ-col"><h4>Champ</h4><div class="matches"><div class="match" data-m="${total}-0">
      ${champ ? cardHTML(champ, 'won') : '<div class="bcard empty"><span class="who">🏆</span></div>'}</div></div></div>`;
  }

  function playGameStage(t) {
    const { r, m } = t.current;
    const match = t.rounds[r][m];
    const res = match.result;
    const total = t.rounds.length;
    const a = byId(match.aId);
    const b = byId(match.bId);
    const scale = t.duration / 4800; // keeps animation in step if the server runs fast
    const elapsed = (serverNow() - t.stageStart) / scale;
    const at = (ms, fn) => cue(elapsed, ms, fn, scale);
    const title = total - 1 - r === 0 ? 'Championship game' : `${roundName(r, total).replace(/s$/, '')} ${m + 1}`;
    $('#round-title').textContent = title;
    $('#bracket').innerHTML = bracketHTML(t);
    const side = (p, k) => `<div class="side" id="side-${k}" style="--c:${p.color}">
      <span class="who">${esc(p.name)}</span><b class="score">0</b></div>`;
    $('#matchup').innerHTML = `${side(a, 'a')}<div class="vs">VS</div>${side(b, 'b')}<p id="line" class="line"></p>`;
    restart($('#matchup'), 'enter');
    at(0, sfx('whoosh'));

    const paint = (k) => {
      $('#side-a .score').textContent = Math.round(res.scoreA * k);
      $('#side-b .score').textContent = Math.round(res.scoreB * k);
    };
    const COUNT_FROM = 350;
    const COUNT_TO = 2400;
    for (let i = 1; i <= 18; i++) {
      at(COUNT_FROM + ((COUNT_TO - COUNT_FROM) * i) / 18, (late) => {
        paint(i / 18);
        if (!late && i % 3 === 0) Sound.play('tick');
      });
    }
    at(COUNT_TO, (late) => {
      const winnerSide = res.winnerId === match.aId ? 'a' : 'b';
      $(`#side-${winnerSide}`).classList.add('winner');
      $(`#side-${winnerSide === 'a' ? 'b' : 'a'}`).classList.add('loser');
      $('#line').textContent = res.line;
      if (!late) Sound.play('buzzer');
    });
    at(2750, (late) => advance(t, late));
    if (S.you === match.aId || S.you === match.bId) {
      const won = S.you === res.winnerId;
      at(3500, (late) => {
        if (elapsed > 4600) return;
        const el = $('#personal');
        el.className = won ? 'win' : 'lose';
        el.innerHTML = `<h2>${won ? (r === total - 1 ? 'CHAMPION!' : 'YOU ADVANCE') : 'ELIMINATED'}</h2>
          <p>${res.scoreA} – ${res.scoreB}</p><p class="line">${esc(res.line)}</p>`;
        el.hidden = false;
        if (!late) Sound.play(won ? 'fanfare' : 'dim');
      });
      at(4700, () => { $('#personal').hidden = true; });
    }
  }

  // Winner's card flies up the bracket; loser's card cracks, grays out and drops.
  function advance(t, late) {
    const { r, m } = t.current;
    const match = t.rounds[r][m];
    const winnerId = match.result.winnerId;
    const cards = $$(`#bracket [data-m="${r}-${m}"] .bcard`);
    const winner = cards.find((c) => c.dataset.id === winnerId);
    const loser = cards.find((c) => c !== winner);
    const spot = document.querySelector(`#bracket [data-m="${r + 1}-${r + 1 === t.rounds.length ? 0 : Math.floor(m / 2)}"]`);
    if (!winner || !loser || !spot) return;
    const target = spot.children[r + 1 === t.rounds.length ? 0 : m % 2];
    const arrived = winner.cloneNode(true);
    arrived.classList.add('won');
    arrived.querySelector('b').textContent = '';
    winner.classList.add('won');
    if (late || !winner.animate) {
      loser.classList.add('out');
      target.replaceWith(arrived);
      return;
    }
    Sound.play('cheer');
    Sound.play('crack');
    winner.classList.add('glow');

    const lr = loser.getBoundingClientRect();
    const falling = loser.cloneNode(true);
    falling.classList.add('cracked', 'flyer');
    Object.assign(falling.style, { left: `${lr.left}px`, top: `${lr.top}px`, width: `${lr.width}px`, height: `${lr.height}px` });
    document.body.appendChild(falling);
    loser.classList.add('out');
    falling.animate([
      { transform: 'none', opacity: 1, filter: 'grayscale(0)' },
      { transform: 'translateY(0) rotate(-3deg)', opacity: 1, filter: 'grayscale(1)', offset: 0.4 },
      { transform: 'translateY(160px) rotate(24deg)', opacity: 0, filter: 'grayscale(1)' },
    ], { duration: 1100, easing: 'ease-in', fill: 'forwards' }).onfinish = () => falling.remove();
    timers.push(setTimeout(() => falling.remove(), 1500));

    const from = winner.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const flyer = arrived.cloneNode(true);
    flyer.classList.add('flyer', 'glow');
    Object.assign(flyer.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    document.body.appendChild(flyer);
    const move = `translate(${to.left - from.left}px, ${to.top - from.top}px)`;
    flyer.animate([{ transform: 'none' }, { transform: `${move} scale(1.15)`, offset: 0.8 }, { transform: move }],
      { duration: 750, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    timers.push(setTimeout(() => {
      flyer.remove();
      arrived.classList.add('glow');
      if (target.isConnected) target.replaceWith(arrived);
    }, 760));
  }

  function playFinale(t) {
    const champ = byId(t.championId);
    const el = $('#finale');
    const scale = t.duration / 8500;
    const elapsed = (serverNow() - t.stageStart) / scale;
    el.innerHTML = `
      <div class="dim"></div><div class="spot"></div>
      <div class="kick">THE CHAMPIONSHIP BELONGS TO</div>
      <svg class="dunk" viewBox="0 0 320 260" aria-hidden="true">
        <g class="hoop">
          <rect x="262" y="30" width="10" height="110" fill="#dfe6f5"/>
          <g class="rim"><path d="M205 112H264" stroke="#ff6a2a" stroke-width="7"/>
          <path d="M208 115l10 36h34l10-36M222 115l6 36M244 115l-4 36M212 132h46" stroke="#fff" stroke-width="2" fill="none"/></g>
        </g>
        <g class="dunker" stroke="${champ.color}" stroke-width="13" stroke-linecap="round" fill="none">
          <circle cx="136" cy="112" r="17" fill="${champ.color}" stroke="none"/>
          <path d="M140 136L128 188"/>
          <path d="M128 188L160 214L150 248"/><path d="M128 188L100 216L66 222"/>
          <path d="M142 142L178 122L204 92"/><path d="M138 144L104 158L86 138"/>
        </g>
        <circle class="ball" cx="212" cy="86" r="17" fill="#ff8a2a" stroke="#5a2500" stroke-width="3"/>
      </svg>
      <div class="flash"></div>
      <svg class="trophy" viewBox="0 0 120 150" aria-hidden="true">
        <defs><linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#a86b12"/><stop offset=".45" stop-color="#ffe58a"/><stop offset="1" stop-color="#c88a1c"/></linearGradient></defs>
        <g fill="url(#gold)"><path d="M30 10h60v35c0 22-14 36-30 36S30 67 30 45z"/>
        <path d="M30 20H10c0 26 10 38 28 40l-2-10c-10-3-15-10-16-20h10zM90 20h20c0 26-10 38-28 40l2-10c10-3 15-10 16-20H90z"/>
        <path d="M52 80h16l4 32H48zM34 112h52v12H34zM26 124h68v18H26z"/></g>
        <circle cx="60" cy="40" r="16" fill="none" stroke="#8a5200" stroke-width="3"/><path d="M44 40h32M60 24v32" stroke="#8a5200" stroke-width="2"/>
      </svg>
      <div class="name" style="--c:${champ.color};--len:${Math.max(5, champ.name.length)}">${esc(champ.name)}</div>
      <div class="title">CHAMPION</div>
      <canvas></canvas>
      ${S.you === S.hostId ? '<button class="btn ghost skip-btn">Skip ▸▸</button>' : ''}`;
    // Negative delays line every CSS animation up with the server's clock.
    el.style.setProperty('--t0', `${-elapsed * scale}ms`);
    el.style.setProperty('--k', scale);
    el.hidden = false;
    $('#personal').hidden = true;
    const at = (ms, fn) => cue(elapsed, ms, fn, scale);
    at(0, sfx('dim'));
    at(1400, sfx('whoosh'));
    at(2900, (late) => { if (!late) { Sound.play('slam'); if (navigator.vibrate) navigator.vibrate(150); } });
    at(3900, sfx('fanfare'));
    at(5000, sfx('cheer'));
    at(4200, () => confetti(el.querySelector('canvas')));
  }

  function confetti(canvas) {
    if (!canvas) return;
    const g = canvas.getContext('2d');
    const w = (canvas.width = window.innerWidth);
    const h = (canvas.height = window.innerHeight);
    const colors = ['#ffc93c', '#ff5a36', '#2fb4ff', '#38d97a', '#ffffff', '#ff5fa8'];
    const bits = Array.from({ length: Math.min(160, Math.round(w / 4)) }, () => ({
      x: Math.random() * w, y: -Math.random() * h, vx: (Math.random() - 0.5) * 70, vy: 160 + Math.random() * 220,
      s: 5 + Math.random() * 7, a: Math.random() * 6, va: (Math.random() - 0.5) * 12,
      c: colors[Math.floor(Math.random() * colors.length)],
    }));
    let last = performance.now();
    const draw = (now) => {
      if (!canvas.isConnected || $('#finale').hidden) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, w, h);
      for (const p of bits) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.a += p.va * dt;
        if (p.y > h + 20) p.y = -20;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.a);
        g.fillStyle = p.c;
        g.fillRect(-p.s / 2, -p.s / 4, p.s, (p.s / 2) * Math.abs(Math.cos(p.a * 2)) + 1);
        g.restore();
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }

  function renderTourney() {
    const t = S.tourney;
    if (t.stage === 'finale') {
      const key = `finale:${S.gameNo}`;
      if (stageKey !== key) {
        clearStage();
        stageKey = key;
        $$('.flyer').forEach((f) => f.remove());
        show('tourney');
        playFinale(t);
      } else if (S.you === S.hostId && !$('#finale .skip-btn')) {
        $('#finale').insertAdjacentHTML('beforeend', '<button class="btn ghost skip-btn">Skip ▸▸</button>');
      }
      return;
    }
    show('tourney');
    $('#finale').hidden = true;
    const done = t.stage === 'done';
    $('#results').hidden = !done;
    $('#matchup').hidden = done;
    $('#tourney .skip-btn').hidden = done || S.you !== S.hostId;
    const key = `${t.stage}:${S.gameNo}:${t.current ? `${t.current.r}-${t.current.m}` : ''}`;
    const fresh = stageKey !== key;
    if (fresh) {
      clearStage();
      stageKey = key;
      $$('.flyer').forEach((f) => f.remove());
      $('#personal').hidden = true;
    }
    if (t.stage === 'game') {
      if (fresh) playGameStage(t);
    } else if (t.stage === 'intro') {
      $('#round-title').textContent = 'Tournament time';
      $('#matchup').innerHTML = '<p class="line">Random seeding. Single elimination. No subs.</p>';
      $('#bracket').innerHTML = bracketHTML(t);
      if (fresh) Sound.play('buzzer');
    } else {
      const champ = byId(t.championId);
      $('#round-title').textContent = `${champ.name} wins it all`;
      $('#bracket').innerHTML = bracketHTML(t);
      setHTML($('#champ-build'), buildHTML(champ, `🏆 ${champ.name}`));
      $('#again-btn').hidden = S.you !== S.hostId;
      $('#again-wait').hidden = S.you === S.hostId;
      setHTML($('#all-builds'), S.players.map((p) => `<button class="rival" data-id="${p.id}" style="--c:${p.color}"><span class="who">${esc(p.name)}</span></button>`).join(''));
    }
  }

  $('#again-btn').addEventListener('click', () => send('again'));
  document.addEventListener('click', (e) => {
    if (e.target.closest('.skip-btn')) send('skip');
    const card = e.target.closest('#bracket .bcard[data-id], #all-builds .rival');
    if (card) openBuild(card.dataset.id);
  });

  // ---------- state ----------

  function closeOverlays() {
    $('#modal').hidden = true;
    $('#personal').hidden = true;
    $('#finale').hidden = true;
    $$('.flyer').forEach((f) => f.remove());
    modalId = null;
  }

  socket.on('state', (state) => {
    // Never let a slow network push the clock estimate behind the server.
    if (bestRtt === Infinity) offset = state.now - Date.now();
    prev = S;
    S = state;
    window.__state = state; // handy for debugging; contains only what the server sent
    if (prev && prev.phase !== S.phase) window.scrollTo(0, 0);
    if (S.phase === 'lobby' || S.phase === 'auction') {
      if (!prev || prev.phase !== S.phase) { clearStage(); closeOverlays(); }
    }
    if (S.phase === 'lobby') renderLobby();
    else if (S.phase === 'auction') renderAuction();
    else if (S.phase === 'reveal') renderReveal();
    else renderTourney();
    if (modalId && byId(modalId)) setHTML($('#modal-body'), buildHTML(byId(modalId)));
  });

  // ---------- sound ----------

  const muteBtn = $('#mute');
  const paintMute = () => {
    muteBtn.textContent = Sound.muted ? '🔇' : '🔊';
    muteBtn.setAttribute('aria-label', Sound.muted ? 'Turn sound on' : 'Mute sound');
  };
  muteBtn.addEventListener('click', () => { Sound.toggle(); paintMute(); });
  paintMute();
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => Sound.unlock(), { passive: true }));
})();
