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
  let viewingBracket = false;
  let toastTimer = 0;

  const serverNow = () => Date.now() + offset;
  // A TV screen has no seat, so it gets an empty one.
  const NOBODY = { id: null, money: 0, slots: Array(12).fill(null), chem: { bonus: 0, notes: [] } };
  const me = () => S.players.find((p) => p.id === S.you) || NOBODY;
  const full = (p) => S.cats.every((i) => p.slots[i]);
  const marks = (p) => `${p.crown ? Art.ui('crown') : ''}${p.plunger ? Art.ui('plunger') : ''}${p.bot ? Art.ui('bot') : p.connected ? '' : Art.ui('wait')}`;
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
  let onScreen = 'home';
  function show(id) {
    if (id !== onScreen) restart($('#wipe'), 'go');
    onScreen = id;
    document.body.dataset.screen = id || 'show';
    $$('.screen').forEach((el) => { el.hidden = el.id !== id; });
  }
  function toast(msg, bad) {
    // on the title screen a problem is explained right above the buttons
    if (onScreen === 'home') {
      $('#home-error').textContent = msg;
      $('#home-error').hidden = false;
      return restart($('#home-error'), 'nope');
    }
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2400);
  }
  const send = (event, data, done) => socket.emit(event, data || {}, (res) => {
    if (res && res.error) toast(res.error, true);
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
    closeOverlays();
    show('home');
    $('#home-error').hidden = true;
    if (msg) toast(msg);
  }

  socket.on('connect', () => {
    $('#offline').hidden = true;
    bestRtt = Infinity;
    for (let i = 0; i < 4; i++) setTimeout(syncClock, i * 250);
    // TV mode: ?tv=CODE watches a room without taking a seat.
    const tv = new URLSearchParams(location.search).get('tv');
    document.body.classList.toggle('tv', !!tv);
    if (tv) return send('watch', { code: tv });
    // Hidden test mode: ?test=1 (or ?test=final, ?test=champion)
    const testFrom = new URLSearchParams(location.search).get('test');
    if (testFrom) return send('test', { from: testFrom });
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
  // Phones drop the connection in the background: reconnect the moment the game is back on screen.
  const wake = () => { if (!document.hidden && !socket.connected) socket.disconnect().connect(); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  socket.on('kicked', (msg) => { sessionStorage.removeItem('bbd'); goHome(msg); });
  setInterval(syncClock, 15000);

  // ---------- home + lobby ----------

  $('#name').value = localStorage.getItem('bbd-name') || '';
  $('#code').value = urlRoom;
  // The code box appears once someone says they are joining.
  if (urlRoom) $('#join-field').hidden = false;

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
    if ($('#join-field').hidden) {
      $('#join-field').hidden = false;
      return $('#code').focus();
    }
    const code = $('#code').value.trim().toUpperCase();
    if (code.length !== 4) return toast('Enter the 4-letter room code.');
    enter('join', { code });
  });
  $('#home-form').addEventListener('input', () => { $('#home-error').hidden = true; });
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

  $('#copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(S.code);
      toast('Code copied');
    } catch {
      toast(`The code is ${S.code}`);
    }
  });

  function renderLobby() {
    show('lobby');
    setHTML($('#lobby-code'), [...S.code].map((c) => `<span>${esc(c)}</span>`).join(''));
    $('#share-link').textContent = shareUrl();
    setHTML($('#lobby-list'), Array.from({ length: 8 }, (_, i) => {
      const p = S.players[i];
      const figure = `<img src="${Art.figure(i)}" alt="">`;
      if (!p) return `<li class="pedestal">${figure}<div class="base"><span class="who">Open</span><span class="tags"></span></div></li>`;
      return `<li class="pedestal on ${p.connected ? '' : 'away'}" style="--c:${p.color}">${figure}
        <div class="base"><span class="who">${esc(p.name)}</span>
        <span class="tags">${Art.seat(p.seat)}${p.id === S.you ? 'You' : ''}${p.id === S.hostId ? ' (host)' : ''}${marks(p)}${p.titles ? ` ×${p.titles}` : ''}</span></div></li>`;
    }).join(''));
    fitAll('#lobby-list .who', 9);
    const host = S.you === S.hostId;
    $('#start-btn').hidden = !host;
    $('#start-btn').disabled = S.players.length < 2;
    $('#start-btn').classList.toggle('ready', S.players.length > 1);
    $('#lobby-status').textContent = S.players.length < 2
      ? 'Share the code. You need one more player.'
      : host ? `${S.players.length} of 8 are here. Start when you’re ready.` : `${S.players.length} of 8 are here. The host starts the draft.`;
  }

  // ---------- auction ----------

  function slotsHTML(p, pickable) {
    return S.cats.map((i) => {
      const cat = S.categories[i];
      const s = p.slots[i];
      const tag = pickable && !s ? 'button' : 'div';
      return `<${tag} class="slot ${s ? 'full' : ''} ${pickable && !s ? 'pick' : ''}" data-cat="${i}" aria-label="${cat}: ${s ? esc(s.name) : 'empty'}">
        ${Art.cat(i)}<small>${cat}</small>${s ? `<span>${esc(lastName(s.name))}</span><i>${Art.ui('lock')}</i>` : ''}</${tag}>`;
    }).join('');
  }
  const fitAll = (selector, min) => $$(selector).forEach((el) => Art.fit(el, min));
  const fitAuction = () => {
    Art.fit($('#p-name'), 15);
    fitAll('#stamp span', 10);
    Art.fit($('#holder'), 9);
    fitAll('#rivals .who', 8);
    fitAll('#my-slots .slot span', 7);
  };
  window.addEventListener('resize', () => { if (S && S.phase === 'auction') fitAuction(); });
  if (document.fonts) document.fonts.ready.then(() => { if (S && S.phase === 'auction') fitAuction(); });

  // The winner's card shrinks away to whoever bought it. Looks only; nothing waits for it.
  function flyCard(player, holder, to) {
    if (!to || matchMedia('(prefers-reduced-motion: reduce)').matches || !document.body.animate) return;
    const from = $('#card').getBoundingClientRect();
    const end = to.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'ghost-card';
    ghost.style.cssText = `--c:${holder.color};left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
    ghost.innerHTML = `<img src="${esc($('#p-art').src)}" alt="" referrerpolicy="no-referrer"><span>${esc(player.name)}</span>`;
    document.body.append(ghost);
    const dx = end.left + end.width / 2 - (from.left + from.width / 2);
    const dy = end.top + end.height / 2 - (from.top + from.height / 2);
    ghost.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx * 0.3}px, ${dy * 0.3 - 30}px) scale(.55) rotate(-6deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${dx}px, ${dy}px) scale(${end.width / from.width}, ${end.height / from.height})`, opacity: 0.2 },
    ], { duration: 520, easing: 'cubic-bezier(.5,0,.3,1)' }).onfinish = () => ghost.remove();
  }

  // The player's photo, with the credit its license asks for. A drawn pose stands in
  // for mystery players, anyone without a free photo, or a photo that fails to load.
  const portrait = $('#p-art');
  const artBox = $('#card .art');
  portrait.addEventListener('error', () => {
    if (!artBox.classList.contains('photo')) return;
    artBox.classList.remove('photo');
    portrait.src = portrait.dataset.pose;
  });
  function showPortrait(player) {
    const photo = player.photo;
    portrait.dataset.pose = Art.art(player);
    const src = photo ? photo.url : portrait.dataset.pose;
    if (portrait.dataset.src === src && portrait.alt === player.name) return;
    portrait.dataset.src = src;
    portrait.alt = player.name;
    artBox.classList.toggle('photo', !!photo);
    portrait.src = src;
    const credit = $('#p-credit');
    credit.textContent = photo ? `Photo: ${photo.artist} · ${photo.license}` : player.mystery ? 'Revealed when sold' : 'No free photo';
    if (photo) credit.href = photo.page;
    else credit.removeAttribute('href');
  }

  let pickingSince = 0;
  function renderAuction() {
    show('auction');
    const lot = S.lot;
    const my = me();
    const holder = byId(lot.bidderId);
    const mineHigh = lot.bidderId === S.you;
    const size = S.cats.length;
    $('#auction').style.setProperty('--c', my.color || 'var(--wood)');
    setHTML($('#a-code'), `<small>Room</small>${S.code}`);
    const total = S.players.length * size;
    setHTML($('#a-progress'), `<small>${S.twist ? esc(S.rule) : 'Pick'}</small>${Math.min(total, S.players.reduce((n, p) => n + filled(p), 0) + 1)} / ${total}`);

    setHTML($('#rivals'), S.players.map((p) => `
      <button class="rival ${p.id === lot.bidderId ? 'lead' : ''} ${p.id === S.you ? 'me' : ''} ${p.connected ? '' : 'away'}" data-id="${p.id}" style="--c:${p.color}">
        <span class="who">${esc(p.name)}</span>${Art.seat(p.seat)}
        <span class="pips">${S.cats.map((i) => `<i class="${p.slots[i] ? 'on' : ''}"></i>`).join('')}</span>
        <span class="num"><b>$${p.money}</b> ${lot.passed.includes(p.id) ? 'pass' : `${filled(p)}/${size}`}${marks(p)}</span>
      </button>`).join(''));
    setHTML($('#feed'), `<h4>Latest picks</h4>${[...S.history].reverse().slice(0, 9).map((h) => {
      const p = byId(h.team);
      return p ? `<div style="--c:${p.color}">${Art.seat(p.seat)}<span>${esc(h.name)}</span>${Art.cat(h.category)}<b>${h.price ? `$${h.price}` : 'free'}</b></div>` : '';
    }).join('') || '<div><span>No picks yet.</span></div>'}`);

    $('#p-meta').textContent = `${lot.player.pos}, ${lot.player.era}`;
    $('#p-name').textContent = lot.player.name;
    showPortrait(lot.player);
    $('#price').textContent = lot.free ? 'FREE' : lot.stage === 'snake' ? 'PICK' : lot.bid ? `$${lot.bid}` : '$0';
    $('#price').classList.toggle('none', !lot.bid && !lot.free);
    $('#price-label').textContent = lot.stage === 'snake' ? 'Picking' : holder ? 'High bid' : 'Current bid';
    setHTML($('#holder'), holder
      ? `<span style="color:${holder.color}">${Art.seat(holder.seat)}${mineHigh ? 'YOU' : esc(holder.name)}</span>`
      : 'Opens at $1');

    const newLot = !prev || !prev.lot || prev.lot.seq !== lot.seq;
    if (newLot) {
      restart($('#card'), 'deal');
      Sound.play('whoosh');
    } else if (prev.lot.bid !== lot.bid) {
      restart($('#price'), 'pop');
      Sound.play(lot.allIn ? 'boom' : 'bid');
      if (lot.allIn) restart($('#auction'), 'shake');
    }
    const changed = prev && prev.lot && prev.lot.stage !== lot.stage;
    if (changed) {
      if (lot.stage === 'assign') {
        const jingle = holder && holder.persona && holder.persona.jingle;
        Sound.play('stamp');
        if (jingle && jingle.length) Sound.jingle(jingle);
        else Sound.play('sold');
      }
      if (lot.stage === 'sold') Sound.play('pick');
      if (lot.stage === 'unsold') Sound.play('buzzer');
    }

    const who = holder ? (mineHigh ? 'You' : holder.name) : '';
    // a verdict on the price; it never looks at hidden ratings
    const verdict = lot.free ? 'FREEBIE' : !holder || lot.stage === 'solo' ? ''
      : holder.money === 0 ? 'NOTHING LEFT' : lot.bid >= 15 ? 'WALLET DAMAGE' : lot.bid >= 8 ? 'BIG SPENDER' : lot.bid <= 1 ? 'BARGAIN' : '';
    const stamp = {
      bidding: '',
      snake: '',
      solo: `${who} ${mineHigh ? 'get' : 'gets'} this player for $1`,
      assign: `${verdict ? `${verdict}! ` : ''}${mineHigh ? (lot.free ? 'Pick a spot' : 'To you!') : `${who} is choosing…`}`,
      sold: lot.category === null ? '' : `${lot.free || S.settings.draft === 'snake' ? '' : verdict ? `${verdict} · ` : ''}${who}: ${S.categories[lot.category]}${lot.auto ? ' (time ran out)' : ''}`,
      unsold: 'Back of the line',
    }[lot.stage];
    const headline = { solo: lot.free ? 'Free' : 'Sold', assign: lot.free ? 'Free' : 'Sold', unsold: 'No bids' }[lot.stage] || '';
    const stampEl = $('#stamp');
    setHTML(stampEl, stamp ? `<b>${headline}</b><span>${esc(stamp)}</span>` : '');
    // the big stamp lands once and clears off; the strip at the top of the card stays
    if (changed && headline && prev.lot.stage === 'bidding') {
      $('#slam').textContent = headline;
      restart($('#slam'), 'on');
    } else if (newLot) $('#slam').classList.remove('on');
    stampEl.style.setProperty('--c', holder ? holder.color : '');
    stampEl.className = stamp ? `on ${lot.stage}` : '';
    $('#stage').style.setProperty('--hold', holder ? holder.color : 'transparent');
    $('#stage').classList.toggle('held', !!holder && lot.stage !== 'snake');

    const bidding = lot.stage === 'bidding';
    $$('.bid').forEach((btn) => {
      const amount = lot.bid + Number(btn.dataset.inc);
      const canBuy = !full(my) && my.money > 0;
      btn.disabled = !bidding || S.paused || mineHigh || !canBuy || amount > my.money;
      btn.querySelector('small').textContent = canBuy ? `bid $${amount}` : '';
    });
    const passed = lot.passed.includes(S.you);
    $('#pass-btn').disabled = !bidding || S.paused || mineHigh || passed || full(my) || my.money <= lot.bid;
    $('#pass-btn').textContent = passed ? 'Passed' : 'Pass';

    const snaking = lot.stage === 'snake' && mineHigh;
    const picking = (lot.stage === 'assign' && mineHigh) || (snaking && Party.choice() !== null);
    const notice = $('#notice');
    notice.className = picking ? 'urgent' : '';
    const chosen = snaking && picking ? lot.board[Party.choice()].name : lot.player.name;
    notice.textContent = picking ? `${lot.free ? 'Free pick! ' : ''}Tap a lit locker for ${chosen}. It’s final!`
      : snaking ? 'Your turn: tap a player above.'
        : full(my) ? 'Your build is complete. Sit back and watch.'
          : bidding && mineHigh ? 'You’re winning this one.'
            : lot.stage === 'snake' ? ''
              : my.money === 0 ? 'Out of money. Free leftovers come at the end.'
                : bidding && my.money <= lot.bid ? 'Price is more than you have.' : '';
    if (picking && !$('#auction').classList.contains('picking')) pickingSince = Date.now();
    $('#auction').classList.toggle('picking', picking);
    if (picking && navigator.vibrate && prev && prev.lot && prev.lot.stage !== 'assign') navigator.vibrate(80);

    const money = $('#my-money');
    if (money.textContent && money.textContent !== `$${my.money}`) restart(money, 'tick');
    money.textContent = `$${my.money}`;
    $('#my-max').textContent = `$${full(my) ? 0 : my.money}`;
    $('#my-filled').textContent = `${filled(my)}/${size}`;
    $('#my-chem').textContent = `+${my.chem.bonus}`;
    $('#my-chem').title = my.chem.notes.join(', ');
    setHTML($('#my-slots'), slotsHTML(my, picking));
    fitAuction();

    // someone's pick just landed: fly the card there and snap it into the locker
    if (changed && lot.stage === 'sold' && holder && lot.category !== null) {
      const slot = mineHigh ? $(`#my-slots [data-cat="${lot.category}"]`) : null;
      flyCard(lot.player, holder, slot || $(`#rivals [data-id="${holder.id}"]`));
      if (slot) restart(slot, 'snap');
    }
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
    // the lockers just moved under your thumb: ignore a tap meant for something else
    if (!slot || Date.now() - pickingSince < 350) return;
    const category = Number(slot.dataset.cat);
    if (S.lot.stage === 'snake') send('snake', { seq: S.lot.seq, choice: Party.choice(), category });
    else send('assign', { seq: S.lot.seq, category });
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
    if (S.phase === 'auction' && S.lot && !S.paused) {
      const lot = S.lot;
      const left = Math.max(0, lot.deadline - serverNow());
      const timed = ['bidding', 'assign', 'snake'].includes(lot.stage);
      Party.countdown(lot, left);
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
    const rated = S.cats.map((i) => p.slots[i]).filter((s) => s && s.rating !== undefined);
    const avg = rated.length === S.cats.length ? Math.round(rated.reduce((n, s) => n + s.rating, 0) / rated.length) + p.chem.bonus : null;
    return `<div class="build" style="--c:${p.color}">
      <div class="build-head">${Art.seat(p.seat)}<h3>${esc(title || p.name)}</h3><em>${avg === null ? `$${p.money}<small> left</small>` : `<small>OVR</small>${avg}`}</em></div>
      ${p.chem.bonus ? `<p class="chem">Chemistry +${p.chem.bonus}: ${esc(p.chem.notes.join(', '))}</p>` : ''}
      <div class="lockers">${S.cats.map((i) => {
        const cat = S.categories[i];
        const s = p.slots[i];
        const r = s && s.rating;
        const tier = r === undefined || !s ? '' : r >= 95 ? 'elite shown' : r >= 75 ? 'good' : r >= 50 ? '' : 'bad';
        return `<div class="locker-tile ${s ? tier : 'empty'}"><small>${Art.cat(i)}${cat}</small>
          <b>${s ? (r !== undefined ? r : `$${s.price}`) : '–'}</b>${r === undefined || !s ? '' : `<i style="--r:${r / 100}"></i>`}<span>${s ? esc(s.name) : 'Empty'}</span></div>`;
      }).join('')}</div></div>`;
  }

  // At the reveal the numbers count up, one category at a time.
  function countUp(root) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelectorAll('.lockers').forEach((grid) => [...grid.children].forEach((tile, n) => {
      const num = tile.querySelector('b');
      const target = Number(num.textContent);
      if (!Number.isFinite(target)) return;
      const elite = tile.classList.contains('elite');
      tile.classList.add('waiting');
      tile.classList.remove('shown');
      num.textContent = '0';
      setTimeout(() => {
        tile.classList.remove('waiting');
        const start = performance.now();
        (function step(now) {
          const t = Math.min(1, Math.max(0, (now - start) / 280));
          num.textContent = String(Math.round(target * t));
          if (t < 1) requestAnimationFrame(step);
          else if (elite) { tile.classList.add('shown'); Sound.play('shine'); }
        })(start);
      }, 500 + n * 300);
    }));
  }

  let modalId = null;
  // During the draft a build is shown as their locker room; afterwards as the ratings table.
  function paintModal(p) {
    setHTML($('#modal-body'), S.phase === 'auction'
      ? `<div class="locker" style="--c:${p.color}"><div class="locker-head">${Art.seat(p.seat)}<h3>${esc(p.name)}</h3><b>$${p.money}</b></div>
          <div class="slots">${slotsHTML(p, false)}</div></div>`
      : buildHTML(p));
    fitAll('#modal .slot span', 9);
    fitAll('#modal .build-head h3', 15);
    fitAll('#modal .locker-head h3', 15);
  }
  function openBuild(id) {
    const p = byId(id);
    if (!p) return;
    modalId = id;
    $('#modal').hidden = false; // shown first, so names can be measured and fitted
    paintModal(p);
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
    if (!prev || prev.phase !== 'reveal') closeOverlays();
    FX.preload();
    FX.warm(S.players.map((p) => p.color)); // get the fighters ready during the reveal
    revealEnds = S.revealEnds;
    $('#reveal .skip-btn').hidden = S.you !== S.hostId;
    const order = [...S.players].sort((a, b) => (b.id === S.you) - (a.id === S.you));
    setHTML($('#reveal-grid'), order.map((p) => buildHTML(p)).join(''));
    fitAll('#reveal-grid .build-head h3', 15);
    requestAnimationFrame(() => fitAll('#pregame .chips button span', 9));
    if (!prev || prev.phase !== 'reveal') countUp($('#reveal-grid'));
  }

  // ---------- tournament ----------

  const roundName = (r, total) => ['Final', 'Semis', 'Quarters'][total - 1 - r];

  function cardHTML(id, cls, score) {
    const p = id && byId(id);
    if (!p) return `<div class="bcard empty ${cls}"><span class="who">${cls.includes('bye') ? 'BYE' : '?'}</span></div>`;
    return `<div class="bcard ${cls}" style="--c:${p.color}" data-id="${p.id}">${Art.seat(p.seat)}<span class="who">${esc(p.name)}</span><b>${score === undefined ? '' : score}</b></div>`;
  }

  function bracketHTML(t) {
    const total = t.rounds.length;
    const cols = t.rounds.map((matches, r) => `<div class="round"><h4>${roundName(r, total)}</h4><div class="matches">
      ${matches.map((m) => `<div class="match">${[m.aId, m.bId].map((id, side) => {
        let cls = m.bye && !id ? 'bye' : '';
        if (m.result) cls += id === m.result.winnerId ? ' won' : ' out';
        return cardHTML(id, cls, m.result ? (side ? m.result.scoreB : m.result.scoreA) : undefined);
      }).join('')}</div>`).join('')}</div></div>`).join('');
    return `${cols}<div class="round"><h4>Champ</h4><div class="matches"><div class="match">${cardHTML(t.championId, 'won champ')}</div></div></div>`;
  }

  function renderTourney() {
    const t = S.tourney;
    const done = t.stage === 'done';
    if (!done) viewingBracket = false;
    const champ = byId(t.championId);
    if (done && viewingBracket) {
      Show.hide();
      show('tourney');
      $('#round-title').textContent = `${champ.name} wins it all`;
      setHTML($('#bracket'), bracketHTML(t));
      setHTML($('#champ-build'), buildHTML(champ));
      setHTML($('#all-builds'), S.players.map((p) => `<button class="rival" data-id="${p.id}" style="--c:${p.color}">${Art.seat(p.seat)}<span class="who">${esc(p.name)}</span></button>`).join(''));
      fitAll('#bracket .who', 8);
      fitAll('#champ-build .build-head h3', 15);
      return;
    }
    show('');
    Show.render(S, serverNow);
    const host = S.you === S.hostId;
    $('#show-skip').hidden = done || !host;
    $('#show-bar').hidden = !done;
    $('#again-btn').hidden = !host;
    $('#again-wait').hidden = host;
    // Words for screen readers, since the show itself is drawn on a canvas.
    if (champ) $('#show-live').textContent = `${champ.name} is the champion.`;
  }

  $('#again-btn').addEventListener('click', () => { viewingBracket = false; send('again'); });
  $('#view-btn').addEventListener('click', () => { viewingBracket = true; renderTourney(); window.scrollTo(0, 0); });
  $('#back-btn').addEventListener('click', () => { viewingBracket = false; renderTourney(); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('.skip-btn')) send('skip');
    const card = e.target.closest('#bracket .bcard[data-id], #all-builds .rival');
    if (card) openBuild(card.dataset.id);
  });

  // ---------- state ----------

  function closeOverlays() {
    $('#modal').hidden = true;
    Show.stop();
    viewingBracket = false;
    modalId = null;
  }

  socket.on('state', (state) => {
    // Never let a slow network push the clock estimate behind the server.
    if (bestRtt === Infinity) offset = state.now - Date.now();
    prev = S;
    S = state;
    // Seat colours and icons come from the theme.
    S.players.forEach((p) => {
      p.seat = Math.max(0, Art.seatOf(p.color));
      p.color = Art.colorOf(p.seat);
    });

    window.__state = state; // handy for debugging; contains only what the server sent
    if (prev && prev.phase !== S.phase) window.scrollTo(0, 0);
    if (S.phase === 'lobby' || S.phase === 'auction') {
      if (!prev || prev.phase !== S.phase) closeOverlays();
    }
    if (S.phase === 'lobby') renderLobby();
    else if (S.phase === 'auction') renderAuction();
    else if (S.phase === 'reveal') renderReveal();
    else renderTourney();
    Party.render(S, prev);
    if (modalId && byId(modalId)) paintModal(byId(modalId));
  });

  Party.init({ socket, send, serverNow, esc, toast, setHTML, buildHTML, initials, marks, state: () => S, rerender: () => renderAuction() });

  // ---------- sound ----------

  const muteBtn = $('#mute');
  const paintMute = () => {
    muteBtn.innerHTML = Art.ui(Sound.muted ? 'muted' : 'sound');
    muteBtn.setAttribute('aria-label', Sound.muted ? 'Turn sound on' : 'Mute sound');
  };
  muteBtn.addEventListener('click', () => { Sound.toggle(); paintMute(); });
  paintMute();
  $('.heckle-open').innerHTML = Art.ui('horn');
  $('#history-btn').innerHTML = Art.ui('list');
  document.addEventListener('click', (e) => {
    const b = e.target.closest('body.hud button');
    if (b && !b.disabled && !b.classList.contains('bid')) Sound.play('press');
  });
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => Sound.unlock(), { passive: true }));
})();
