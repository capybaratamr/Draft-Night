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
    closeOverlays();
    show('home');
    if (msg) toast(msg);
  }

  socket.on('connect', () => {
    $('#offline').hidden = true;
    bestRtt = Infinity;
    for (let i = 0; i < 4; i++) setTimeout(syncClock, i * 250);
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

  // The player's picture, with the photographer credit the license asks for.
  // Initials show while it loads, or when there is no free photo.
  const photoImg = $('#photo-img');
  photoImg.addEventListener('load', () => photoImg.classList.add('ready'));
  function showPhoto(player) {
    const photo = player.photo;
    const url = photo ? photo.url : '';
    $('#photo-initials').textContent = initials(player.name);
    if (photoImg.dataset.url === url && photoImg.alt === player.name) return;
    photoImg.dataset.url = url;
    photoImg.alt = player.name;
    photoImg.classList.remove('ready');
    if (url) photoImg.src = url;
    else photoImg.removeAttribute('src');
    const credit = $('#photo-credit');
    credit.textContent = photo ? `Photo: ${photo.artist} · ${photo.license}` : 'No free photo';
    if (photo) credit.href = photo.page;
    else credit.removeAttribute('href');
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
    showPhoto(lot.player);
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
      const canBuy = filled(my) < 12 && my.money > 0;
      btn.disabled = !bidding || mineHigh || !canBuy || amount > my.money;
      btn.querySelector('small').textContent = canBuy ? `bid $${amount}` : '';
    });
    const passed = lot.passed.includes(S.you);
    $('#pass-btn').disabled = !bidding || mineHigh || passed || filled(my) === 12 || my.money <= lot.bid;
    $('#pass-btn').textContent = passed ? 'Passed' : 'Pass';

    const picking = lot.stage === 'assign' && mineHigh;
    const notice = $('#notice');
    notice.className = picking ? 'urgent' : '';
    notice.textContent = picking ? `Tap a glowing category for ${lot.player.name}. It’s final!`
      : filled(my) === 12 ? 'Your build is complete. Sit back and watch.'
        : bidding && mineHigh ? 'You’re winning this one.'
          : my.money === 0 ? 'Out of money. You’ll get free leftover players at the end.'
            : bidding && my.money <= lot.bid ? 'Price is more than you have.' : '';
    const startedPicking = picking && !$('#auction').classList.contains('picking');
    $('#auction').classList.toggle('picking', picking);
    if (picking && navigator.vibrate && prev && prev.lot && prev.lot.stage !== 'assign') navigator.vibrate(80);

    $('#my-money').textContent = `$${my.money}`;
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
    if (!prev || prev.phase !== 'reveal') closeOverlays();
    revealEnds = S.revealEnds;
    $('#reveal .skip-btn').hidden = S.you !== S.hostId;
    const order = [...S.players].sort((a, b) => (b.id === S.you) - (a.id === S.you));
    setHTML($('#reveal-grid'), order.map((p) => buildHTML(p)).join(''));
  }

  // ---------- tournament ----------

  const roundName = (r, total) => ['Final', 'Semis', 'Quarters'][total - 1 - r];

  function cardHTML(id, cls, score) {
    const p = id && byId(id);
    if (!p) return `<div class="bcard empty ${cls}"><span class="who">${cls.includes('bye') ? 'BYE' : '?'}</span></div>`;
    return `<div class="bcard ${cls}" style="--c:${p.color}" data-id="${p.id}"><span class="who">${esc(p.name)}</span><b>${score === undefined ? '' : score}</b></div>`;
  }

  function bracketHTML(t) {
    const total = t.rounds.length;
    const cols = t.rounds.map((matches, r) => `<div class="round"><h4>${roundName(r, total)}</h4><div class="matches">
      ${matches.map((m) => `<div class="match">${[m.aId, m.bId].map((id, side) => {
        let cls = m.bye && !id ? 'bye' : '';
        if (m.result) cls += id === m.result.winnerId ? ' won' : ' out';
        return cardHTML(id, cls, m.result ? (side ? m.result.scoreB : m.result.scoreA) : undefined);
      }).join('')}</div>`).join('')}</div></div>`).join('');
    return `${cols}<div class="round"><h4>Champ</h4><div class="matches"><div class="match">${cardHTML(t.championId, 'won')}</div></div></div>`;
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
      setHTML($('#champ-build'), buildHTML(champ, `🏆 ${champ.name}`));
      setHTML($('#all-builds'), S.players.map((p) => `<button class="rival" data-id="${p.id}" style="--c:${p.color}"><span class="who">${esc(p.name)}</span></button>`).join(''));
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
    window.__state = state; // handy for debugging; contains only what the server sent
    if (prev && prev.phase !== S.phase) window.scrollTo(0, 0);
    if (S.phase === 'lobby' || S.phase === 'auction') {
      if (!prev || prev.phase !== S.phase) closeOverlays();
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
