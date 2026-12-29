'use strict';
// The tournament show. Every scene is a timeline measured from the server's clock, so all
// devices see the same moment. Nothing here decides a result; it only presents them.
window.Show = (() => {
  const { TAU, clamp, lerp, span, ease, rand, reduced, perf, glow, POSES, mix, silhouette, model, preload, STYLES, Aura, floorCracks, shockwave, Debris, text } = FX;
  const root = document.getElementById('show');
  const canvas = document.getElementById('show-canvas');
  const cardsEl = document.getElementById('show-cards');
  const g = canvas.getContext('2d');
  const muteBtn = document.getElementById('mute');

  let scene = null;
  let now = () => Date.now();
  let W = 0;
  let H = 0;
  let dpr = 1;
  let last = 0;
  let raf = 0;

  // ---------- helpers ----------
  const top3 = (p) => p.slots.map((s, i) => ({ cat: STYLES[i].name, rating: s ? s.rating : 0, name: s ? s.name : '' }))
    .sort((a, b) => b.rating - a.rating).slice(0, 3);
  const bestStyle = (p) => p.slots.reduce((best, s, i) => (s && s.rating > (p.slots[best] ? p.slots[best].rating : -1) ? i : best), 0);
  const shown = (p) => ((p.persona && p.persona.name) || p.name).toUpperCase(); // their custom player’s name
  const fighter = (p) => ({ p, color: p.color, name: shown(p), aura: new Aura(p.color, bestStyle(p)) });
  const levelFor = (round, total) => Math.max(0, 2 - (total - 1 - round));
  const roundTitle = (r, m, total) => (total - 1 - r === 0 ? 'THE FINAL' : `${total - 1 - r === 1 ? 'SEMIFINAL' : 'QUARTERFINAL'} ${m + 1}`);

  function shake(t, hits) {
    if (reduced()) return [0, 0];
    let a = 0;
    for (const [at, amp] of hits) if (t >= at && t < at + 700) a += amp * Math.exp(-(t - at) / 140);
    return [Math.sin(t * 0.093) * a, Math.cos(t * 0.117) * a];
  }
  function flash(w, h, t, at, strength) {
    const k = span(t, at, at + 320);
    if (t < at || k >= 1) return;
    g.fillStyle = `rgba(255,255,255,${(reduced() ? 0.08 : strength) * (1 - k)})`;
    g.fillRect(0, 0, w, h);
  }
  function desaturate(w, h, amount) {
    if (amount <= 0) return;
    g.save();
    g.globalCompositeOperation = 'saturation';
    g.globalAlpha = amount;
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  // A heavy word that lands from far in front of the screen.
  function slam(str, x, y, size, t, at, opts) {
    if (t < at) return;
    const k = ease.out(span(t, at, at + 230));
    text(g, str, x, y, size, { ...opts, scale: lerp(3.2, 1, k), alpha: k * (opts && opts.alpha !== undefined ? opts.alpha : 1) });
  }
  function wrapped(str, x, y, size, max) {
    g.font = `700 ${size}px Barlow, system-ui, sans-serif`;
    const lines = [''];
    for (const word of str.split(' ')) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (g.measureText(next).width > max && lines[lines.length - 1]) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0,0,0,.66)';
    g.fillRect(x - max / 2 - 8, y - size, max + 16, size * (lines.length * 1.25 + 0.75));
    g.fillStyle = '#fff';
    lines.forEach((l, i) => g.fillText(l, x, y + i * size * 1.25));
    g.restore();
  }

  // Arena backdrop for matchups: rafters, spot beams, crowd, court in perspective.
  function backdrop(w, h, time, level, tint) {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#05060d');
    grad.addColorStop(0.55, '#111833');
    grad.addColorStop(0.62, '#1b1108');
    grad.addColorStop(1, '#070503');
    g.fillStyle = grad;
    g.fillRect(-40, -40, w + 80, h + 80);
    const horizon = h * 0.6;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const x = w * (0.1 + 0.27 * i);
      const sway = Math.sin(time * 0.6 + i * 2) * w * 0.14;
      g.fillStyle = 'rgba(150,170,255,.045)';
      g.beginPath();
      g.moveTo(x - 4, -10);
      g.lineTo(x + 4, -10);
      g.lineTo(x + sway + w * 0.11, h * 0.85);
      g.lineTo(x + sway - w * 0.11, h * 0.85);
      g.fill();
    }
    for (let i = 0; i < 90 * perf.q; i++) {
      const x = ((i * 137.5) % 100) / 100 * w;
      const y = horizon - 6 - ((i * 61.8) % 100) / 100 * h * 0.17;
      glow(g, i % 9 ? '#8894c8' : '#ffd9a0', x, y, 2.6, 0.2 + 0.35 * Math.max(0, Math.sin(time * 2.4 + i * 1.7)));
    }
    // court lines; at the top level the air itself warps
    const warp = level >= 2 && !reduced() ? 1 : 0;
    const bend = (x, y) => [x + warp * Math.sin(y * 0.045 + time * 4) * 7, y + warp * Math.sin(x * 0.028 + time * 3) * 6];
    g.strokeStyle = 'rgba(255,170,80,.22)';
    g.lineWidth = 2;
    const line = (x1, y1, x2, y2) => {
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const [x, y] = bend(lerp(x1, x2, i / 16), lerp(y1, y2, i / 16));
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    };
    for (let i = -5; i <= 5; i++) line(w / 2 + i * w * 0.07, horizon, w / 2 + i * w * 0.34, h + 20);
    for (let i = 0; i < 6; i++) line(0, horizon + (h - horizon) * (i / 5) ** 1.7, w, horizon + (h - horizon) * (i / 5) ** 1.7);
    glow(g, tint, w / 2, horizon, w * 0.7, 0.14 + level * 0.05);
    g.restore();
  }

  // ---------- bracket with a comet ----------
  function drawBracket(w, h, rounds, move, k, color, alpha) {
    const total = rounds.length;
    const x = (r) => lerp(w * 0.13, w * 0.87, r / total);
    const y = (r, m) => h * (0.34 + (0.52 * (m + 0.5)) / (2 ** (total - r) / 2 || 1));
    const bw = Math.min(w * 0.19, 150);
    const bh = clamp(h * 0.046, 18, 34);
    const name = (id) => { const p = scene.players.get(id); return p ? p.name : '?'; };
    const path = (r, m) => {
      const x1 = x(r);
      const x2 = x(r + 1);
      const mid = (x1 + x2) / 2;
      return [[x1, y(r, m)], [mid, y(r, m)], [mid, y(r + 1, Math.floor(m / 2))], [x2, y(r + 1, Math.floor(m / 2))]];
    };
    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = 'rgba(160,175,230,.45)';
    g.lineWidth = 2;
    for (let r = 0; r < total; r++) {
      rounds[r].forEach((_, m) => {
        const pts = path(r, m);
        g.beginPath();
        pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.stroke();
      });
    }
    const box = (r, m, label, c, dim) => {
      g.fillStyle = dim ? '#0c0e18' : '#1a2140';
      g.fillRect(x(r) - bw / 2, y(r, m) - bh / 2, bw, bh);
      g.fillStyle = c;
      g.fillRect(x(r) - bw / 2, y(r, m) - bh / 2, 4, bh);
      text(g, label, x(r) + 2, y(r, m), bh * 0.62, { max: bw - 12, color: dim ? '#666e8c' : '#fff', italic: false });
    };
    rounds.forEach((matches, r) => matches.forEach((match, m) => {
      // each match is drawn as one box holding the winner so far, or the pairing
      const res = match.result;
      const moving = move && move.r === r && move.m === m;
      if (res && !moving) {
        const loser = res.winnerId === match.aId ? match.bId : match.aId;
        box(r, m, `${name(res.winnerId)} › ${name(loser)}`, scene.players.get(res.winnerId).color, false);
      } else if (moving) box(r, m, name(res.winnerId), color, false);
      else {
        const known = [match.aId, match.bId].filter(Boolean).map(name);
        box(r, m, known.join(' v ') || '?', '#39436a', true);
      }
    }));
    box(total, 0, 'CHAMP', '#ffcc3d', false);
    if (move) {
      const pts = path(move.r, move.m);
      const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
      let left = lens.reduce((a, b) => a + b, 0) * ease.inOut(k);
      let head = pts[0];
      const done = [pts[0]];
      for (let i = 0; i < lens.length && left > 0; i++) {
        const f = Math.min(1, left / (lens[i] || 1));
        head = [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)];
        done.push(head);
        left -= lens[i];
      }
      g.globalCompositeOperation = 'lighter';
      g.lineCap = g.lineJoin = 'round';
      for (const [width, c] of [[11, color], [3, '#fff3c4']]) {
        g.strokeStyle = c;
        g.lineWidth = width;
        g.globalAlpha = alpha * (width > 5 ? 0.45 : 0.9);
        g.beginPath();
        done.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.stroke();
      }
      g.globalAlpha = alpha;
      glow(g, color, head[0], head[1], 34, 1);
      glow(g, '#ffffff', head[0], head[1], 12, 1);
      if (k > 0 && k < 1) scene.sparks = head;
    }
    g.restore();
  }

  // ---------- one matchup (used full screen or as half of a split screen) ----------
  function makeGame(S, ref) {
    const rounds = S.tourney.rounds;
    const match = rounds[ref.r][ref.m];
    const res = match.result;
    const sides = [fighter(scene.players.get(match.aId)), fighter(scene.players.get(match.bId))];
    const win = res.winnerId === match.aId ? 0 : 1;
    const finals = [res.scoreA, res.scoreB];
    const freeze = res.close ? 5300 : 4200;
    return {
      note: S.tourney.rounds[ref.r][ref.m].note,
      ref, res, sides, win, finals, freeze, hit: freeze + 350,
      pre: finals.map((s, i) => (i === win ? Math.min(s, res.blowout ? s - 3 : finals[1 - win] - 1) : s)),
      level: levelFor(ref.r, rounds.length),
      title: roundTitle(ref.r, ref.m, rounds.length),
      rounds,
      fx: new Debris(),
      shattered: false,
      clashBolt: 0,
    };
  }

  function scoreAt(game, i, t) {
    if (t >= game.hit) return game.finals[i];
    const p = span(t, 2000, game.freeze - 100);
    const wobble = 0.075 * Math.sin(p * 11) * (1 - p) * (i ? -1 : 1);
    return Math.round(game.pre[i] * clamp(p + wobble));
  }

  function drawGame(game, w, h, t, dt) {
    const { sides, win, res, level, freeze, hit, fx } = game;
    const lose = 1 - win;
    const u = t - hit; // time since the winning play
    const frozen = t >= freeze && t < hit;
    let speed = frozen ? 0 : 1;
    if (res.close && t > 3400 && t < freeze && !reduced()) speed = 0.35; // slow motion
    if (u >= 0 && u < 220) speed = 0.12; // hit-stop
    const sdt = dt * speed;
    const time = now() / 1000;

    const fh = Math.min(h * 0.47, w * 0.66);
    const feet = h * 0.855;
    const home = [w * 0.25, w * 0.75];
    const scores = [scoreAt(game, 0, t), scoreAt(game, 1, t)];

    // who has the momentum: -1 (right side) .. +1 (left side)
    let lead = clamp((scores[0] - scores[1]) / 7, -1, 1) * span(t, 2000, 2600);
    if (t > 2100 && t < freeze && !res.blowout) lead = clamp(lead + Math.sin(t / 230) * 0.5 * (1 - span(t, freeze - 500, freeze)), -1, 1);
    if (u >= 0) lead = win ? -1 : 1;
    const seam = t < 2000 ? w / 2 + Math.sin(t / 110) * w * 0.012 : w / 2 + lead * w * (u >= 0 ? 0.5 : 0.2);

    g.save();
    const [sx, sy] = shake(t, [[380, w * 0.03], [500, w * 0.012], [750, w * 0.012], [hit, w * (res.blowout ? 0.085 : 0.05)]]);
    let zoom = 1 + (reduced() ? 0 : 0.07 * ease.inOut(span(t, 2000, freeze)));
    if (u >= 0 && !reduced()) zoom = lerp(1.17, 1.02, ease.out(span(u, 0, 700)));
    g.translate(w / 2 + sx, h * 0.6 + sy);
    g.scale(zoom, zoom);
    g.translate(-w / 2, -h * 0.6);

    backdrop(w, h, time, level, sides[u >= 0 ? win : lead >= 0 ? 0 : 1].color);

    // each aura's territory
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (t > 380) {
      for (const i of [0, 1]) {
        const grad = g.createLinearGradient(i ? w : 0, 0, seam, 0);
        grad.addColorStop(0, `${sides[i].color}44`);
        grad.addColorStop(1, `${sides[i].color}12`);
        g.fillStyle = grad;
        g.fillRect(i ? seam : -40, -40, i ? w - seam + 40 : seam + 40, h + 80);
      }
    }
    g.restore();

    const poses = [];
    const pos = [];
    for (const i of [0, 1]) {
      const s = sides[i];
      const dir = i ? -1 : 1;
      const k = ease.back(span(t, 0, 380));
      let x = lerp(i ? w * 1.3 : -w * 0.3, home[i], k);
      let y = feet;
      const breathe = 0.5 + 0.5 * Math.sin(time * 3 + i * 2);
      let pose = mix(POSES.fly, mix(POSES.ready, POSES.stance, breathe * 0.35), ease.out(span(t, 250, 520)));
      let power = 1 + (i ? -lead : lead) * 0.45;
      const cheer = hypes.get(s.p.id) || 0; // the stands, purely for show
      let lvl = level;
      let visible = true;
      if (u >= 0) {
        if (i === lose) {
          x -= dir * w * (res.blowout ? 0.12 : 0.04) * ease.out(span(u, 0, 300));
          pose = mix(pose, POSES.crouch, ease.out(span(u, 0, 400)) * 0.55);
          power = u < 750 ? (Math.floor(u / 190) % 2 ? 0.15 : 0.7) * (1 - span(u, 0, 750)) : 0;
          visible = u < 850;
        } else {
          const up = ease.out(span(u, 250, 900));
          pose = mix(mix(POSES.slam, POSES.stance, ease.out(span(u, 150, 600))), POSES.catch, up);
          power = 1.05 + up * 0.25;
          if (u > 700) lvl = Math.min(2, level + 1);
          const crouch = span(u, 1250, 1400);
          const launch = ease.in(span(u, 1400, 1700));
          pose = mix(mix(pose, POSES.crouch, crouch), POSES.fly, launch);
          y -= launch * h * 1.25;
          visible = u < 1720;
        }
      }
      power *= 1 + cheer * 0.7;
      s.aura.update(sdt, lvl, power);
      poses[i] = pose;
      pos[i] = [x, y];
      if (level >= 2 || lvl >= 2) floorCracks(g, x, feet, fh * 0.75, s.color, span(t, 380, 900) * (visible ? 1 : 0.5));
      if (visible) {
        s.aura.back(g, x, y, fh, lvl, power);
        silhouette(g, pose, x, y, fh, s.color, { face: dir, eyes: i === lose && u > 0 ? 1 - span(u, 100, 700) : 1 });
        s.aura.front(g, x, y, fh, lvl, power, pose, dir);
      }
    }

    // the loser cracks like glass, then turns to dust
    if (u >= 200 && u < 850) {
      const [x, y] = pos[lose];
      g.save();
      g.strokeStyle = '#fff';
      g.lineWidth = 1.6;
      g.beginPath();
      const n = Math.ceil(11 * span(u, 200, 800));
      for (let c = 0; c < n; c++) {
        let px = x + Math.sin(c * 7.3) * fh * 0.06;
        let py = y - fh * (0.15 + ((c * 0.37) % 0.75));
        g.moveTo(px, py);
        for (let j = 1; j < 4; j++) {
          px += Math.sin(c * 3.1 + j * 5.7) * fh * 0.07;
          py += Math.cos(c * 1.9 + j * 2.3) * fh * 0.06;
          g.lineTo(px, py);
        }
      }
      g.stroke();
      g.restore();
    }
    if (u >= 850 && !game.shattered) {
      game.shattered = true;
      if (u < 1500) {
        const [x, y] = pos[lose];
        const wind = lose ? 1 : -1;
        for (let i = 0; i < 260 * perf.q; i++) {
          const joint = Object.values(poses[lose])[i % 13];
          const glass = i % 5 === 0;
          fx.add({
            kind: glass ? 'glass' : 'dot', x: x + joint[0] * fh * (lose ? -1 : 1) + rand(-0.06, 0.06) * fh, y: y + joint[1] * fh + rand(-0.06, 0.06) * fh,
            vx: rand(-60, 60) + wind * rand(20, 220), vy: rand(-140, 60), g: glass ? 420 : 30, drag: 0.6,
            size: glass ? rand(4, 11) : rand(2, 5), life: rand(0.8, 1.8), color: i % 3 ? '#8b90a5' : sides[lose].color,
          });
        }
      }
    }

    // the winner drinks in the loser's aura
    if (u > 80 && u < 1300) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const from = [pos[lose][0], feet - fh * 0.55];
      const to = [pos[win][0], feet - fh * 0.55];
      for (let i = 0; i < 46 * perf.q; i++) {
        const k = ease.in(span(u, 80 + i * 14, 600 + i * 14));
        if (k <= 0 || k >= 1) continue;
        const arc = Math.sin(i * 2.4) * fh * 0.55;
        glow(g, sides[lose].color, lerp(from[0], to[0], k), lerp(from[1], to[1], k) + Math.sin(Math.PI * k) * arc, fh * 0.055, 0.95);
      }
      g.restore();
    }

    // where the two auras collide
    if (t > 380 && u < 0) {
      const strength = 1 - span(t, hit - 100, hit);
      g.save();
      g.globalCompositeOperation = 'lighter';
      const yy = feet - fh * 0.55;
      for (let i = -3; i <= 3; i++) glow(g, sides[i % 2 ? 0 : 1].color, seam, yy + i * fh * 0.17, fh * (0.14 + 0.05 * Math.sin(time * 9 + i)), 0.7 * strength);
      glow(g, '#ffffff', seam, yy, fh * 0.2, 0.8 * strength);
      if (!frozen) {
        game.clashBolt += dt;
        if (game.clashBolt > 0.4 || !game.boltY) { game.clashBolt = 0; game.boltY = [rand(-0.15, 0.15), rand(-0.15, 0.15)]; }
        FX.bolt(g, seam + game.boltY[0] * fh, yy - fh * 0.65, seam + game.boltY[1] * fh, yy + fh * 0.55, fh * 0.09, '#ffffff', 2);
      }
      g.restore();
      if (speed > 0 && Math.random() < 0.9 * perf.q) {
        for (let i = 0; i < 2; i++) {
          fx.add({ kind: 'glow', x: seam, y: yy + rand(-0.4, 0.4) * fh, vx: rand(-260, 260), vy: rand(-200, 120), g: 300, size: rand(3, 8), life: rand(0.25, 0.6), color: sides[i].color });
        }
      }
    }
    fx.update(sdt);
    fx.draw(g);

    if (u >= 0) {
      const wx = home[win];
      const wy = feet - fh * 0.5;
      shockwave(g, wx, wy, Math.max(w, h) * (res.blowout ? 1.15 : 0.85), sides[win].color, span(u, 0, 650));
      shockwave(g, wx, feet, w * 0.8, '#ffffff', span(u, 60, 700), 0.25);
      if (res.blowout && u < 500 && !reduced()) {
        g.strokeStyle = `rgba(255,255,255,${1 - u / 500})`;
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * TAU;
          g.lineWidth = 1 + (i % 4);
          g.beginPath();
          g.moveTo(wx + Math.cos(a) * fh * 0.7, wy + Math.sin(a) * fh * 0.7);
          g.lineTo(wx + Math.cos(a) * w * 1.3, wy + Math.sin(a) * w * 1.3);
          g.stroke();
        }
      }
    }
    g.restore(); // camera

    // ---- lettering (does not move with the camera) ----
    const nameSize = Math.min(h * 0.085, w * 0.085);
    const titleY = h * (h < 500 ? 0.08 : 0.075);
    text(g, game.title, w / 2, titleY, clamp(nameSize * 0.55, 12, 26), { color: '#ffa446', alpha: span(t, 0, 250) });
    const fade = u < 0 ? 1 : 1 - span(u, 1400, 1650);
    for (const i of [0, 1]) {
      const x = w * (i ? 0.75 : 0.25);
      slam(sides[i].name, x, h * 0.17 + sy, nameSize, t, 500 + i * 250, { max: w * 0.44, color: '#fff', glowColor: sides[i].color, alpha: fade });
      if (t >= 2000) {
        const winner = u >= 0 && i === win;
        const pop = winner ? lerp(1.9, 1.15, ease.out(span(u, 0, 350))) : 1;
        text(g, String(scores[i]), x, h * 0.29, Math.min(h * 0.14, w * 0.17) * (lead * (i ? -1 : 1) > 0.2 ? 1.12 : 0.95), {
          color: u >= 0 && i === lose ? '#7b8096' : '#fff', glowColor: sides[i].color, scale: pop, alpha: fade * span(t, 2000, 2150), max: w * 0.4,
        });
      }
    }
    if (t < 2000) slam('VS', w / 2, h * 0.34, nameSize * 0.9, t, 950, { color: '#ffa446', alpha: 1 - span(t, 1800, 2000) });
    // which aura style each side is using
    if (t > 900 && t < 2600) {
      for (const i of [0, 1]) {
        text(g, `${sides[i].aura.style.name.toUpperCase()} AURA`, w * (i ? 0.75 : 0.25), h * 0.805, clamp(nameSize * 0.45, 10, 20), {
          color: sides[i].aura.style.accent, alpha: span(t, 900, 1100) * (1 - span(t, 2300, 2600)), max: w * 0.44,
        });
      }
    }

    // rivalry banner, then each side's trash talk; the loser's ages badly
    const note = game.note;
    if (note && t > 700 && t < 2900) {
      slam(note, w / 2, h * 0.41, nameSize * 0.55, t, 800, { max: w * 0.9, color: '#ff5a36', alpha: 1 - span(t, 2600, 2900) });
    }
    for (const i of [0, 1]) {
      const line = scene.taunts.get(sides[i].p.id);
      const early = t > 1100 && t < 3300;
      const late = u > 700 && i === lose;
      if (!line || !(early || late)) continue;
      const x = w * (i ? 0.74 : 0.26);
      const y = h * (i ? 0.47 : 0.455);
      const size = clamp(nameSize * 0.34, 10, 19);
      g.save();
      g.font = `800 ${size}px Barlow, system-ui, sans-serif`;
      const wide = Math.min(w * 0.46, g.measureText(line).width + size * 1.4);
      g.globalAlpha = early ? span(t, 1100, 1300) * (1 - span(t, 3050, 3300)) : 0.9;
      g.fillStyle = '#fff';
      g.beginPath();
      g.roundRect(x - wide / 2, y - size, wide, size * 2, size * 0.7);
      g.fill();
      g.fillStyle = '#10121c';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(line, x, y, wide - size);
      g.restore();
      if (late) slam('AGED POORLY', x, y, size * 1.5, u, 800, { max: w * 0.46, color: '#ff3b3b' });
    }

    if (frozen) {
      desaturate(w, h, 1);
      g.fillStyle = 'rgba(0,0,0,.25)';
      g.fillRect(0, 0, w, h);
    }
    flash(w, h, t, 380, 0.3);
    flash(w, h, t, hit, 0.55);

    if (res.upset && u >= 0 && u < 1100) {
      if (u < 600 && !reduced()) glitch(h);
      const size = Math.min(w * 0.3, h * 0.22);
      const jit = reduced() ? 0 : (1 - span(u, 0, 700)) * size * 0.08;
      const y = h * 0.47;
      const s = lerp(2.6, 1, ease.out(span(u, 0, 250)));
      const a = 1 - span(u, 850, 1100);
      text(g, 'UPSET', w / 2 - jit, y, size, { color: '#ff2b55', scale: s, alpha: 0.85 * a, max: w * 0.9 });
      text(g, 'UPSET', w / 2 + jit, y, size, { color: '#2bf0ff', scale: s, alpha: 0.6 * a, max: w * 0.9 });
      text(g, 'UPSET', w / 2, y, size, { color: '#fff', scale: s, alpha: a, max: w * 0.9 });
    }

    // the comet burns its way up the bracket
    if (u > 1450) {
      const a = span(u, 1450, 1650);
      g.fillStyle = `rgba(3,4,12,${0.82 * a})`;
      g.fillRect(0, h * 0.22, w, h * 0.68);
      scene.sparks = null;
      drawBracket(w, h, game.rounds, game.ref, span(u, 1600, 2250), sides[win].color, a);
      if (scene.sparks && Math.random() < perf.q) {
        fx.add({ kind: 'glow', x: scene.sparks[0], y: scene.sparks[1], vx: rand(-70, 70), vy: rand(-90, 40), g: 160, size: rand(3, 8), life: 0.6, color: sides[win].color });
      }
      text(g, `${scores[0]}  –  ${scores[1]}`, w / 2, h * 0.27, Math.min(h * 0.065, w * 0.08), { alpha: a });
    }
    if (u > 250) wrapped(res.line, w / 2, h * 0.925, clamp(w * 0.028, 11, 19), Math.min(w * 0.9, 620));
  }

  function glitch(h) {
    const m = g.getTransform();
    const pw = canvas.width;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 7; i++) {
      const sh = rand(0.015, 0.06) * h * dpr;
      const y = m.f + rand(0, h * dpr - sh);
      g.drawImage(canvas, 0, y, pw, sh, rand(-0.05, 0.05) * pw, y, pw, sh);
    }
    g.restore();
  }

  function band(y, height, k) {
    g.fillStyle = `rgba(2,3,9,${0.88 * k})`;
    g.fillRect(0, y - height / 2, W, height);
  }

  // YOU ADVANCE / ELIMINATED, only on the screens of the people who played.
  function personal(game, t) {
    const mine = game.sides.findIndex((s) => s.p.id === scene.you);
    if (mine < 0) return;
    const won = mine === game.win;
    const u = t - game.hit - (won ? 950 : 800);
    if (u < 0) return;
    const color = game.sides[mine].color;
    const size = Math.min(W * 0.17, H * 0.13);
    if (won) {
      // jagged flames of your color bursting in from all four edges, leaving the middle clear
      g.save();
      const burst = ease.back(span(u, 0, 350));
      const time = now() / 1000;
      for (const [deep, alpha, speed] of [[0.17, 0.4, 7], [0.11, 0.6, 11], [0.055, 0.95, 15]]) {
        g.fillStyle = color;
        g.globalAlpha = alpha;
        for (const [x0, y0, ax, ay, len, nx, ny] of [[0, 0, 1, 0, W, 0, 1], [0, H, 1, 0, W, 0, -1], [0, 0, 0, 1, H, 1, 0], [W, 0, 0, 1, H, -1, 0]]) {
          const n = Math.max(6, Math.round(len / 46));
          g.beginPath();
          g.moveTo(x0, y0);
          for (let i = 0; i < n; i++) {
            const d = Math.min(W, H) * deep * burst * (0.35 + 0.65 * Math.abs(Math.sin(i * 2.7 + time * speed + deep * 40)));
            const tip = ((i + 0.5 + 0.3 * Math.sin(time * 9 + i)) / n) * len;
            const end = ((i + 1) / n) * len;
            g.lineTo(x0 + ax * tip + nx * d, y0 + ay * tip + ny * d);
            g.lineTo(x0 + ax * end + nx * d * 0.18, y0 + ay * end + ny * d * 0.18);
          }
          g.lineTo(x0 + ax * len, y0 + ay * len);
          g.fill();
        }
      }
      g.restore();
      band(H * 0.5, size * 1.5, ease.out(span(u, 0, 250)));
      slam('YOU ADVANCE', W / 2, H * 0.5, size, u, 0, { max: W * 0.86, glowColor: color });
    } else {
      desaturate(W, H, ease.out(span(u, 0, 900)));
      g.fillStyle = `rgba(0,0,0,${0.5 * span(u, 0, 900)})`;
      g.fillRect(0, 0, W, H);
      band(H * 0.5, size * 1.6, ease.out(span(u, 200, 500)));
      slam('ELIMINATED', W / 2, H * 0.5, size * 1.15, u, 250, { max: W * 0.92, color: '#d9dbe4' });
    }
  }

  // ---------- scenes ----------
  function beatScene(S) {
    const t = S.tourney;
    const games = [];
    const close = t.beat.some((ref) => t.rounds[ref.r][ref.m].result.close);
    const sc = { nominal: close ? 8200 : 7200, games };
    sc.init = () => {
      t.beat.forEach((ref) => games.push(makeGame(S, ref)));
      // one soundtrack per screen: your own game if you are in it, otherwise the tightest
      const lead = games.find((x) => x.sides.some((s) => s.p.id === S.you)) || games.find((x) => x.res.close) || games[0];
      const { hit, freeze, res } = lead;
      const mine = lead.sides.findIndex((s) => s.p.id === S.you);
      sc.cues = [
        [0, 'whoosh'], [380, 'boom'], [500, 'boom'], [750, 'boom'],
        [2000, () => Sound.hype(lead.level)], [freeze - 1500, 'riser'],
        ...(res.close ? [[3500, 'heartbeat'], [4200, 'heartbeat'], [4800, 'heartbeat']] : []),
        [freeze, () => Sound.silence(350)],
        [hit, 'hit'], [hit + 60, 'roar'], ...(res.upset ? [[hit + 40, 'glitch']] : []),
        [hit + 850, 'shatter'], [hit + 1400, 'whoosh'], [hit + 2250, 'boom'],
        ...(mine >= 0 ? [[hit + 960, mine === lead.win ? 'fanfare' : 'lose']] : []),
      ];
    };
    sc.draw = (time, dt) => {
      const n = games.length;
      const side = W > H * 1.05;
      const pw = n === 2 && side ? W / 2 : W;
      const ph = n === 2 && !side ? H / 2 : H;
      games.forEach((game, i) => {
        g.save();
        g.translate(side ? i * pw : 0, side ? 0 : i * ph);
        g.beginPath();
        g.rect(0, 0, pw, ph);
        g.clip();
        drawGame(game, pw, ph, time, dt);
        g.restore();
      });
      if (n === 2) {
        g.fillStyle = '#ffcc3d';
        if (side) g.fillRect(W / 2 - 2, 0, 4, H); else g.fillRect(0, H / 2 - 2, W, 4);
      }
      games.forEach((game) => personal(game, time));
    };
    return sc;
  }

  function introScene(S) {
    const rounds = S.tourney.rounds;
    return {
      nominal: 1500,
      cues: [[0, 'whoosh'], [200, 'boom'], [600, 'riser']],
      draw(t) {
        const [sx, sy] = shake(t, [[230, W * 0.035]]);
        g.save();
        g.translate(sx, sy);
        backdrop(W, H, now() / 1000, 1, '#ff7a1a');
        drawBracket(W, H, rounds, null, 0, '#fff', ease.out(span(t, 350, 800)));
        slam('TOURNAMENT', W / 2, H * 0.14, Math.min(W * 0.15, H * 0.11), t, 0, { max: W * 0.9, glowColor: '#ff7a1a' });
        slam('TIME', W / 2, H * 0.25, Math.min(W * 0.15, H * 0.11), t, 180, { color: '#ffa446' });
        g.restore();
        flash(W, H, t, 230, 0.4);
      },
    };
  }

  function smoke(x, y, r, n, time, alpha) {
    for (let i = 0; i < n * perf.q + 4; i++) {
      const drift = ((i * 0.618 + time * 0.035 * (i % 2 ? 1 : -1)) % 1 + 1) % 1;
      glow(g, '#8d94ad', x + (drift - 0.5) * r * 3, y - ((i * 0.37) % 1) * r * 0.55 + Math.sin(time + i) * 6, r * (0.45 + ((i * 0.29) % 0.4)), alpha);
    }
  }

  function walkoutScene(S) {
    const match = S.tourney.rounds[S.tourney.rounds.length - 1][0];
    let sides;
    return {
      nominal: 4000,
      cues: [[0, () => Sound.silence(350)], [400, 'lamp'], [1100, 'lamp'], [1500, 'step'], [1700, 'boom'], [2000, 'boom'],
        [2300, 'step'], [2600, 'lock'], [2850, 'lock'], [3100, 'lock'], [3000, 'riser']],
      init() { sides = [match.aId, match.bId].map((id) => fighter(scene.players.get(id))); },
      draw(t, dt) {
        const time = now() / 1000;
        g.fillStyle = '#010104';
        g.fillRect(0, 0, W, H);
        const fh = Math.min(H * 0.4, W * 0.55);
        const feet = H * 0.63;
        sides.forEach((s, i) => {
          const on = 400 + i * 700;
          if (t < on) return;
          const x = W * (i ? 0.74 : 0.26);
          const k = ease.out(span(t, on, on + 2300));
          // spotlight
          g.save();
          g.globalCompositeOperation = 'lighter';
          const beam = g.createLinearGradient(0, 0, 0, feet);
          beam.addColorStop(0, 'rgba(255,248,220,.38)');
          beam.addColorStop(1, 'rgba(255,248,220,.07)');
          g.fillStyle = beam;
          g.beginPath();
          g.moveTo(x - W * 0.03, -10);
          g.lineTo(x + W * 0.03, -10);
          g.lineTo(x + fh * 0.55, feet);
          g.lineTo(x - fh * 0.55, feet);
          g.fill();
          g.beginPath();
          g.ellipse(x, feet, fh * 0.55, fh * 0.09, 0, 0, TAU);
          g.fillStyle = 'rgba(255,248,220,.14)';
          g.fill();
          g.restore();
          // slow-motion walk toward the camera
          const h = fh * lerp(0.68, 1, k);
          const y = lerp(feet - fh * 0.08, feet, k);
          const step = 0.5 + 0.5 * Math.sin((t - on) / 260);
          const pose = mix(mix(POSES.walkA, POSES.walkB, ease.inOut(step)), POSES.stance, span(k, 0.85, 1));
          smoke(x, feet, fh * 0.45, 10, time + i * 3, 0.16);
          s.aura.update(dt * 0.45, 2, span(t, on + 900, on + 1800) * 0.85);
          const power = span(t, on + 900, on + 1800) * 0.85;
          s.aura.back(g, x, y, h, 1, power);
          silhouette(g, pose, x, y, h, s.color, { face: i ? -1 : 1, alpha: span(t, on, on + 700) });
          s.aura.front(g, x, y, h, 1, power, pose, i ? -1 : 1);
          smoke(x, feet + fh * 0.05, fh * 0.36, 9, time * 1.4 + i, 0.2 * (1 - 0.5 * k));
          slam(s.name, x, H * 0.7, Math.min(W * 0.085, H * 0.06), t, 1700 + i * 300, { max: W * 0.45, glowColor: s.color });
          top3(s.p).forEach((r, j) => {
            const at = 2500 + j * 270 + i * 90;
            const y2 = H * (0.765 + j * 0.062);
            slam(String(r.rating), x, y2, Math.min(W * 0.075, H * 0.042), t, at, { color: r.rating >= 90 ? '#ffcc3d' : '#fff' });
            slam(`${r.cat.toUpperCase()} · ${r.name}`, x, y2 + H * 0.027, Math.min(W * 0.032, H * 0.017), t, at, { max: W * 0.46, color: '#aab2d0', italic: false });
          });
        });
        slam('THE FINAL', W / 2, H * 0.09, Math.min(W * 0.13, H * 0.09), t, 1500, { color: '#ffa446' });
      },
    };
  }

  // ---------- the champion ----------
  const FINALE = 15500;

  function championScene(S) {
    const champ = scene.players.get(S.tourney.championId);
    const hero = fighter(champ);
    const fx = new Debris(); // glass, dust
    const party = new Debris(); // confetti, fireworks
    let cam = { yaw: 0, tx: -6, ty: 1, dist: 8 };
    let f = 500;
    let spawn = 0;
    let fire = 0;
    let cardsShown = 0;

    const project = (x, y, z) => {
      const dx = x - cam.tx;
      const rx = dx * Math.cos(cam.yaw) - z * Math.sin(cam.yaw);
      const depth = cam.dist + dx * Math.sin(cam.yaw) + z * Math.cos(cam.yaw);
      const s = f / Math.max(0.8, depth);
      return { x: W / 2 + rx * s, y: H * 0.55 + (cam.ty - y) * s, s, depth };
    };
    function line3(points, color, width) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      let pen = false;
      for (const [x, y, z] of points) {
        const p = project(x, y, z);
        if (p.depth < 1) { pen = false; continue; }
        if (pen) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
        pen = true;
      }
      g.stroke();
    }
    const run = (x1, z1, x2, z2) => Array.from({ length: 13 }, (_, i) => [lerp(x1, x2, i / 12), 0, lerp(z1, z2, i / 12)]);
    const circle = (cx, cz, r, a1 = 0, a2 = TAU) => Array.from({ length: 33 }, (_, i) => {
      const a = lerp(a1, a2, i / 32);
      return [cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r];
    });

    function arena(alpha, time, warp) {
      if (alpha <= 0) return;
      g.save();
      g.globalAlpha = alpha;
      const horizon = project(cam.tx, 0, 60).y;
      const grad = g.createLinearGradient(0, horizon - H * 0.5, 0, H);
      grad.addColorStop(0, '#04050c');
      grad.addColorStop(clamp((H * 0.5) / Math.max(1, H - horizon + H * 0.5), 0.1, 0.9), '#141c3c');
      grad.addColorStop(1, '#0d0804');
      g.fillStyle = grad;
      g.fillRect(-40, -40, W + 80, H + 80);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 240 * perf.q; i++) {
        const side = i % 2 ? 1 : -1;
        const p = project(((i * 7.31) % 20) - 11, 0.8 + ((i * 1.37) % 3.2), side * (6 + ((i * 0.53) % 2)));
        if (p.depth > 1.5) glow(g, i % 11 ? '#7f8cc4' : '#ffffff', p.x, p.y, clamp(p.s * 0.09, 1.5, 7), 0.25 + 0.4 * Math.max(0, Math.sin(time * 3 + i)));
      }
      for (let i = 0; i < 4; i++) {
        const top = project(-7 + i * 4.3, 7, 3);
        const bottom = project(-7 + i * 4.3 + Math.sin(time * 0.7 + i) * 2, 0, 0);
        g.fillStyle = 'rgba(170,190,255,.05)';
        g.beginPath();
        g.moveTo(top.x - 3, top.y);
        g.lineTo(top.x + 3, top.y);
        g.lineTo(bottom.x + bottom.s, bottom.y);
        g.lineTo(bottom.x - bottom.s, bottom.y);
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      const corners = [[-9, -4], [6, -4], [6, 4], [-9, 4]];
      for (let i = 0; i < 15; i++) {
        const strip = [[-9 + i, -4], [-8 + i, -4], [-8 + i, 4], [-9 + i, 4]].map(([x, z]) => project(x, 0, z));
        if (strip.some((p) => p.depth < 1)) continue;
        g.fillStyle = i % 2 ? 'rgba(150,88,34,.34)' : 'rgba(118,66,26,.34)';
        g.beginPath();
        strip.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.fill();
      }
      g.globalCompositeOperation = 'lighter';
      const gold = 'rgba(255,180,90,.8)';
      line3(run(-9, -4, 6, -4), gold, 2);
      line3(run(-9, 4, 6, 4), gold, 2);
      line3(run(6, -4, 6, 4), gold, 2);
      line3(run(-2, -4, -2, 4), gold, 2);
      line3(circle(-2, 0, 1.4), gold, 2);
      line3(run(2.4, -1.6, 6, -1.6), gold, 2);
      line3(run(2.4, 1.6, 6, 1.6), gold, 2);
      line3(run(2.4, -1.6, 2.4, 1.6), gold, 2);
      line3(circle(4.6, 0, 3.6, Math.PI * 0.5, Math.PI * 1.5), gold, 2);
      if (warp > 0) line3(circle(-6, 0, 1 + ((time * 2) % 2)), hero.color, 3);
      g.restore();
    }

    function hoop(t) {
      if (t < 3200) return;
      g.save();
      g.globalAlpha = ease.out(span(t, 3200, 3900));
      line3([[5.7, 0, 0], [5.7, 3.3, 0], [5.05, 3.5, 0]], '#9aa3bd', 7);
      if (t < 9050) {
        const pts = [[5, 2.85, -0.9], [5, 4.1, -0.9], [5, 4.1, 0.9], [5, 2.85, 0.9]].map((p) => project(...p));
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.fillStyle = 'rgba(200,230,255,.14)';
        g.fill();
        g.strokeStyle = '#eaf6ff';
        g.lineWidth = 3;
        g.stroke();
        line3([[5, 3.05, -0.3], [5, 3.5, -0.3], [5, 3.5, 0.3], [5, 3.05, 0.3]], '#eaf6ff', 2);
      }
      const bend = t >= 9050 && t < 9800 ? Math.sin((t - 9050) / 60) * 0.12 * (1 - span(t, 9050, 9800)) - 0.08 * (1 - span(t, 9050, 9800)) : 0;
      const rim = Array.from({ length: 25 }, (_, i) => [4.62 + Math.cos((i / 24) * TAU) * 0.36, 3.05 + bend * (1 - Math.cos((i / 24) * TAU)), Math.sin((i / 24) * TAU) * 0.36]);
      for (let i = 0; i < 24; i += 2) {
        line3([rim[i], [4.62 + Math.cos((i / 24) * TAU) * 0.2, 2.6, Math.sin((i / 24) * TAU) * 0.2]], 'rgba(255,255,255,.7)', 1.5);
      }
      line3(rim, '#ff6a2a', 5);
      g.restore();
    }

    // where the champion is, and how they are standing
    function actor(t) {
      let x = -6;
      let y = 0;
      let pose = mix(POSES.stance, POSES.ready, 0.15 + 0.15 * Math.sin(t / 400));
      if (t >= 4400 && t < 5500) {
        x = lerp(-6, -4.5, span(t, 4400, 5500));
        pose = mix(mix(POSES.walkA, POSES.walkB, ease.inOut(0.5 + 0.5 * Math.sin((t - 4400) / 190))), pose, 1 - span(t, 4400, 4700));
      } else if (t >= 5500 && t < 5950) {
        x = -4.5;
        pose = mix(POSES.walkA, POSES.crouch, ease.inOut(span(t, 5500, 5850)));
      } else if (t >= 5950 && t < 8900) {
        const k = span(t, 5950, 8200);
        const glide = lerp(k, ease.out(k), 0.7); // hangs in the air
        x = lerp(-4.5, 3.0, glide);
        y = 2.4 * ease.out(k);
        pose = mix(POSES.crouch, POSES.fly, ease.out(span(k, 0, 0.3)));
      } else if (t >= 8900 && t < 9200) {
        const k = ease.in(span(t, 8900, 9050));
        x = lerp(3.0, 3.75, k);
        y = lerp(2.4, 1.85, k);
        pose = mix(POSES.fly, POSES.slam, k);
      } else if (t >= 9200) {
        const k = ease.in(span(t, 9200, 9550));
        x = lerp(3.75, 2.9, k);
        y = lerp(1.85, 0, k);
        pose = mix(POSES.slam, POSES.crouch, k);
        if (t >= 10300) pose = mix(POSES.crouch, POSES.stance, ease.inOut(span(t, 10300, 11400)));
        if (t >= 11750) pose = mix(POSES.stance, POSES.catch, ease.out(span(t, 11750, 12080)));
      }
      return { x, y, pose };
    }

    function framing() {
      const tall = H > W * 1.05;
      return tall ? { feet: H * 0.575, h: Math.min(H * 0.27, W * 0.62) } : { feet: H * 0.86, h: H * 0.5 };
    }

    function direct(t, a) {
      f = Math.min(W * 1.25, H * 0.95);
      const sized = (px) => (2 * f) / px;
      const still = reduced();
      const intro = Math.min(H * 0.42, W * 0.7);
      const flight = Math.min(H * 0.34, W * 0.6);
      const c = { yaw: 0, tx: a.x, dist: sized(intro), ty: 0 };
      let feet = H * 0.72; // where floor level under the champion lands on screen
      if (t >= 4400) c.yaw = -0.45 * ease.inOut(span(t, 4400, 5950));
      if (t >= 5950) {
        const k = ease.inOut(span(t, 5950, 8200));
        c.yaw = lerp(-0.45, 0.7, k);
        c.dist = sized(lerp(intro, flight, ease.out(span(t, 5950, 6500))));
        feet = lerp(H * 0.72, H * 0.93, k);
      }
      if (t >= 8200) c.yaw = lerp(0.7, 1.0, ease.inOut(span(t, 8200, 8900))); // bullet time
      if (t >= 8900) {
        const k = ease.out(span(t, 8900, 9100));
        c.yaw = lerp(1.0, 0.3, k);
        c.dist = sized(flight * lerp(1, 1.2, k));
      }
      if (t >= 9200) {
        const k = ease.inOut(span(t, 9200, 10100));
        c.yaw = lerp(0.3, 0, k);
        c.dist = sized(lerp(flight * 1.2, intro, k));
        feet = lerp(H * 0.93, H * 0.74, k);
      }
      if (t >= 11300) {
        const k = ease.inOut(span(t, 11300, 12300));
        const end = framing();
        c.dist = sized(lerp(intro, end.h, k));
        feet = lerp(H * 0.74, end.feet, k);
      }
      if (still) c.yaw *= 0.2;
      c.ty = (feet - H * 0.55) / (f / c.dist);
      cam = c;
    }

    function backboardBurst() {
      for (let i = 0; i < 150 * perf.q + 30; i++) {
        const p = project(5, rand(2.85, 4.1), rand(-0.9, 0.9));
        fx.add({ kind: 'glass', x: p.x, y: p.y, vx: rand(-520, 420) * (W / 600), vy: rand(-480, 180), g: 700, drag: 0.5, size: rand(5, 18), life: rand(1.4, 2.8), color: '#bfe8ff' });
      }
    }

    function trophy(x, y, s) {
      const art = model('trophy'); // rendered in Blender; drawn by hand until it loads
      if (art) {
        g.save();
        glow(g, '#ffcc3d', x, y - s * 0.6, s * 1.2, 0.55);
        g.drawImage(art, x - s * 0.52, y - s * 1.27, s * 1.04, s * 1.3);
        g.restore();
        return;
      }
      const gold = g.createLinearGradient(-46, 0, 46, 0); // in the trophy's own coordinates
      gold.addColorStop(0, '#c88a14');
      gold.addColorStop(0.4, '#fff3a8');
      gold.addColorStop(0.55, '#ffd24a');
      gold.addColorStop(1, '#d4941c');
      g.save();
      glow(g, '#ffcc3d', x, y - s * 0.45, s, 0.55);
      g.translate(x, y);
      g.scale(s / 100, s / 100);
      g.fillStyle = gold;
      g.strokeStyle = gold;
      g.fillRect(-27, -12, 54, 12);
      g.fillRect(-19, -22, 38, 10);
      g.fillRect(-7, -46, 14, 24);
      g.beginPath();
      g.moveTo(-30, -100);
      g.lineTo(30, -100);
      g.bezierCurveTo(30, -62, 18, -46, 0, -44);
      g.bezierCurveTo(-18, -46, -30, -62, -30, -100);
      g.fill();
      g.lineWidth = 7;
      for (const d of [-1, 1]) {
        g.beginPath();
        g.moveTo(d * 29, -92);
        g.bezierCurveTo(d * 56, -92, d * 46, -60, d * 18, -55);
        g.stroke();
      }
      g.restore();
    }

    function buildCards() {
      cardsEl.style.setProperty('--c', champ.color);
      const picks = champ.slots.map((s, i) => s && { ...s, i }).filter(Boolean);
      cardsEl.innerHTML = picks.map((s, n) => `<div class="vcard ${n < picks.length / 2 ? 'left' : 'right'}" style="--i:${n % Math.ceil(picks.length / 2)}">
        <b class="${s.rating >= 90 ? 'elite' : s.rating >= 75 ? 'good' : s.rating >= 50 ? '' : 'bad'}">${s.rating}</b>
        <span><small>${STYLES[s.i].name}</small>${s.name.replace(/[&<>"]/g, '')}</span></div>`).join('');
    }

    return {
      nominal: FINALE,
      cues: [
        [0, () => Sound.silence(450)], [500, 'heartbeat'], [1400, 'heartbeat'], [2200, 'heartbeat'],
        [3200, 'ignite'], [3400, 'roar'], [4700, 'step'], [5200, 'step'], [5700, 'riser'], [5950, 'whoosh'], [6600, 'whoosh'],
        [8200, () => Sound.silence(700)],
        [9050, 'drop'], [9050, 'hit'], [9060, 'shatter'], [9300, 'roar'], [9520, 'boom'], [10500, 'shatter'],
        [11300, 'riser'], [12100, 'shine'], [12100, 'boom'],
        [12300, 'hit'], [12350, 'roar'], [12400, 'fanfare'], [12700, 'boom'], [12800, () => Sound.hype(2)],
        ...Array.from({ length: 12 }, (_, i) => [13200 + i * 150, 'lock']),
        [22000, () => Sound.stopHype()],
        [9050, (late) => { if (!late) { backboardBurst(); if (navigator.vibrate) navigator.vibrate([120, 60, 200]); } }],
      ],
      init: buildCards,
      draw(t, dt) {
        const time = now() / 1000;
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);

        // 13,200ms on: the twelve picks lock into place
        const due = clamp(Math.floor((t - 13200) / 150) + 1, 0, 12);
        while (cardsShown < due) {
          const card = cardsEl.children[cardsShown++];
          if (card) card.classList.add(t > FINALE - 100 ? 'now' : 'in');
        }

        if (t < 2200) {
          // silence and heartbeats in the dark
          for (const beat of [500, 1400]) {
            const k = span(t, beat, beat + 650);
            if (t >= beat && k < 1) glow(g, '#3a0712', W / 2, H / 2, Math.max(W, H) * (0.25 + 0.3 * ease.out(k)), 0.7 * (1 - k));
          }
          return;
        }

        if (t < 3150) {
          const open = clamp(ease.back(span(t, 2350, 2750)), 0, 1.15);
          const u = Math.min(W * 0.9, H * 0.9) * (1 + 0.09 * span(t, 2200, 3150));
          g.save();
          g.translate(W / 2, H * 0.46);
          g.globalCompositeOperation = 'lighter';
          for (const d of [-1, 1]) {
            g.save();
            g.translate(d * u * 0.22, 0);
            glow(g, champ.color, 0, 0, u * 0.3 * open, 0.75);
            g.rotate(-d * 0.17);
            g.fillStyle = champ.color;
            for (const [k, c] of [[1.18, champ.color], [0.72, '#ffffff']]) {
              g.fillStyle = c;
              g.beginPath();
              g.moveTo(-u * 0.15 * k, 0);
              g.quadraticCurveTo(d * u * 0.02, -u * 0.075 * open * k, u * 0.15 * k, -d * u * 0.008);
              g.quadraticCurveTo(0, u * 0.04 * open * k, -u * 0.15 * k, 0);
              g.fill();
            }
            g.restore();
          }
          g.restore();
          return;
        }

        const a = actor(t);
        direct(t, a);
        const frozen = t >= 8200 && t < 8900;
        const slow = reduced() ? 1 : t >= 4400 && t < 8200 ? 0.45 : t >= 9050 && t < 9400 ? 0.2 : t >= 10300 && t < 11300 ? 0.5 : 1;
        const sdt = frozen ? 0 : dt * slow;
        const [sx, sy] = shake(t, [[3300, 10], [9050, W * 0.06], [9520, W * 0.03], [12100, 8], [12300, W * 0.035]]);
        g.save();
        g.translate(sx, sy);

        const lit = ease.out(span(t, 3200, 3900));
        arena(lit * (1 - 0.35 * span(t, 12300, 12800)), time, t < 4400 ? 1 : 0);
        hoop(t);

        const p = project(a.x, a.y, 0);
        const floor = project(a.x, 0, 0);
        const h = 2 * p.s;
        const power = ease.out(span(t, 3200, 3800));
        const lvl = t < 3200 ? 0 : 2;
        hero.aura.update(sdt, lvl, power);
        if (t > 3200) {
          floorCracks(g, floor.x, floor.y, h * 0.9, champ.color, t < 4400 ? span(t, 3200, 3700) : t > 9520 ? span(t, 9520, 9900) : 0);
          g.fillStyle = 'rgba(0,0,0,.55)';
          g.beginPath();
          g.ellipse(floor.x, floor.y, h * 0.22 * (1 - a.y * 0.2), h * 0.035, 0, 0, TAU);
          g.fill();
        }
        hero.aura.back(g, p.x, p.y, h, 2, power * (t >= 12300 ? 0.75 : 1));
        silhouette(g, a.pose, p.x, p.y, h, champ.color, {
          alpha: span(t, 3150, 3450), face: 1, yaw: cam.yaw,
        });
        hero.aura.front(g, p.x, p.y, h, 2, power * (t >= 12300 ? 0.55 : 1), a.pose, 1);
        shockwave(g, floor.x, floor.y, Math.max(W, H), champ.color, span(t, 3200, 4100), 0.3);

        // flight trail
        if (t > 5950 && t < 9100) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          for (let i = 1; i < 14; i++) {
            const past = actor(t - i * 75);
            const q = project(past.x, past.y + 1, 0);
            glow(g, champ.color, q.x, q.y, h * 0.16 * (1 - i / 15), 0.5 * (1 - i / 14));
          }
          g.restore();
        }
        if (t > 6000 && t < 8200 && !reduced()) {
          g.strokeStyle = 'rgba(255,255,255,.28)';
          for (let i = 0; i < 22 * perf.q; i++) {
            const yy = ((i * 137) % 100) / 100 * H;
            const xx = W - (((time * (700 + (i % 5) * 180)) + i * 211) % (W * 1.6));
            g.lineWidth = 1 + (i % 3);
            g.beginPath();
            g.moveTo(xx, yy);
            g.lineTo(xx + W * 0.14, yy);
            g.stroke();
          }
        }
        // the dunk
        if (t >= 9050 && t < 10200) {
          const rim = project(4.62, 3.05, 0);
          shockwave(g, rim.x, rim.y, Math.max(W, H) * 1.1, champ.color, span(t, 9050, 9800));
          shockwave(g, rim.x, rim.y, Math.max(W, H) * 0.7, '#ffffff', span(t, 9120, 9700));
          shockwave(g, floor.x, floor.y, Math.max(W, H), champ.color, span(t, 9520, 10200), 0.25);
        }
        // landing smoke, then glass still raining down
        if (t > 9450 && t < 12000) smoke(floor.x, floor.y, h * 0.6, 16, time, 0.24 * span(t, 9450, 9650) * (1 - span(t, 10600, 12000)));
        if (t > 9400 && t < 11400 && !frozen) {
          spawn += sdt * 40 * perf.q;
          while (spawn >= 1) {
            spawn -= 1;
            fx.add({ kind: 'glass', x: floor.x + rand(-1.2, 1.2) * h, y: rand(-30, H * 0.15), vx: rand(-20, 20), vy: rand(60, 220), g: 220, size: rand(3, 9), life: 2.2, color: '#bfe8ff' });
          }
        }
        fx.update(sdt);
        fx.draw(g);
        g.restore(); // shake

        // trophy in a beam of light
        if (t > 11300) {
          const k = ease.in(span(t, 11300, 12100));
          const hand = [p.x + a.pose.hr[0] * h, p.y + a.pose.hr[1] * h + h * 0.03];
          const size = h * 0.42;
          const tx = lerp(p.x + 0.19 * h, hand[0], span(t, 11900, 12100));
          const ty = t >= 12100 ? hand[1] : lerp(-size, p.y - 1.11 * h, k);
          g.save();
          g.globalCompositeOperation = 'lighter';
          const beam = g.createLinearGradient(0, 0, 0, ty);
          beam.addColorStop(0, 'rgba(255,235,160,.45)');
          beam.addColorStop(1, 'rgba(255,235,160,.06)');
          g.fillStyle = beam;
          g.globalAlpha = 1 - 0.6 * span(t, 12400, 13000);
          g.beginPath();
          g.moveTo(tx - size * 0.3, 0);
          g.lineTo(tx + size * 0.3, 0);
          g.lineTo(tx + size * 0.75, ty);
          g.lineTo(tx - size * 0.75, ty);
          g.fill();
          g.restore();
          trophy(tx, ty, size);
          shockwave(g, tx, ty - size / 2, h, '#ffcc3d', span(t, 12100, 12600));
        }

        // fireworks and confetti
        if (t > 12500) {
          fire -= dt;
          if (fire <= 0 && !reduced()) {
            fire = rand(0.4, 0.7);
            const cx = rand(W * 0.1, W * 0.9);
            const cy = rand(H * 0.08, H * 0.42);
            const color = Math.random() < 0.65 ? '#ffcc3d' : champ.color;
            for (let i = 0; i < 46 * perf.q + 10; i++) {
              const angle = rand(0, TAU);
              const v = rand(60, 250);
              party.add({ kind: 'glow', x: cx, y: cy, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, g: 110, drag: 1.2, size: rand(3, 8), life: rand(0.8, 1.4), color });
            }
            if (t < 20000) Sound.play('firework');
          }
          if (party.list.length < 340 * perf.q) {
            for (let i = 0; i < 3; i++) {
              party.add({ kind: 'dot', x: rand(0, W), y: -10, vx: rand(-40, 40), vy: rand(90, 200), size: rand(6, 12), life: H / 100, color: [champ.color, champ.color, '#ffcc3d', '#ffffff'][Math.floor(rand(0, 4))] });
            }
          }
        }
        party.update(dt);
        party.draw(g);

        if (frozen) {
          desaturate(W, H, 0.75);
          const bar = H * 0.07 * ease.out(span(t, 8200, 8400));
          g.fillStyle = '#000';
          g.fillRect(0, 0, W, bar);
          g.fillRect(0, H - bar, W, bar);
        }
        flash(W, H, t, 9050, 0.55);
        flash(W, H, t, 12100, 0.2);

        const tall = H > W * 1.05;
        const nameY = H * (tall ? 0.105 : 0.12);
        const nameSize = Math.min(H * (tall ? 0.1 : 0.17), W * 0.24);
        slam(hero.name, W / 2, nameY, nameSize, t, 12300, { max: W * (tall ? 0.9 : 0.62), color: '#fff', glowColor: champ.color });
        slam('CHAMPION', W / 2, nameY + nameSize * 0.72, nameSize * 0.48, t, 12700, { max: W * 0.8, color: '#ffcc3d' });
        const phrase = champ.persona && champ.persona.phrase;
        if (phrase && t > 13100) {
          text(g, `“${phrase}”`, W / 2, nameY + nameSize * 1.14, clamp(nameSize * 0.2, 12, 24), { color: '#fff', alpha: span(t, 13100, 13500), max: W * 0.9 });
        }
      },
    };
  }

  // ---------- running the show ----------
  function resize() {
    const phone = Math.min(window.innerWidth, window.innerHeight) < 700;
    const want = Math.min(window.devicePixelRatio || 1, phone ? 1.6 : 1.5) * (perf.q < 0.5 ? 0.72 : 1);
    if (window.innerWidth !== W || window.innerHeight !== H || Math.abs(want - dpr) > 0.01) {
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = want;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
  }

  function frame(stamp) {
    raf = requestAnimationFrame(frame);
    const gap = stamp - last;
    last = stamp;
    if (!scene || root.hidden) return;
    perf.tick(gap);
    resize();
    for (const [id, v] of hypes) hypes.set(id, v > 0.01 ? v * 0.97 : 0);
    muteBtn.classList.toggle('nudge', Sound.locked && !scene.after); // browsers need one tap for sound
    const elapsed = now() - scene.start;
    // done: the finale is over and the victory screen lives on
    const t = scene.after ? FINALE + Math.max(0, elapsed) : Math.max(0, elapsed * (scene.nominal / scene.duration));
    for (const cue of scene.cues) {
      if (cue.done || t < cue[0]) continue;
      cue.done = true;
      const late = t - cue[0] > 600;
      if (typeof cue[1] === 'function') cue[1](late);
      else if (!late) Sound.play(cue[1]);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    scene.draw(t, Math.min(0.05, gap / 1000 || 0.016));
  }

  const makers = { intro: introScene, beat: beatScene, walkout: walkoutScene, champion: championScene };

  const hypes = new Map(); // player id -> how loud the stands are for them right now

  return {
    // A spectator cheered: their pick's aura swells. It never changes a result.
    hype(id) { hypes.set(id, Math.min(1, (hypes.get(id) || 0) + 0.18)); },
    render(S, serverNow) {
      now = serverNow;
      preload();
      FX.warm(S.players.map((p) => p.color));
      const t = S.tourney;
      const kind = t.stage === 'finale' || t.stage === 'done' ? 'champion' : t.stage;
      const key = `${kind}:${S.gameNo}:${t.beat ? t.beat.map((b) => `${b.r}-${b.m}`).join() : ''}`;
      root.hidden = false;
      const taunts = new Map(S.players.map((p) => [p.id, p.taunt]));
      if (scene) scene.taunts = taunts;
      if (!scene || scene.key !== key) {
        Sound.stopHype();
        cardsEl.innerHTML = '';
        const players = new Map(S.players.map((p) => [p.id, p]));
        scene = { key, you: S.you, players, taunts, cues: [] };
        const made = makers[kind](S);
        Object.assign(scene, made, { cues: (made.cues || []).map((c) => c.slice()) });
        if (made.init) {
          made.init();
          if (made.cues) scene.cues = made.cues.map((c) => c.slice());
        }
      }
      if (t.stage === 'done') {
        if (!scene.after) Object.assign(scene, { after: true, start: t.stageStart });
      } else Object.assign(scene, { after: false, start: t.stageStart, duration: t.duration });
      if (!raf) raf = requestAnimationFrame(frame);
    },
    hide() {
      root.hidden = true;
      Sound.stopHype();
    },
    stop() {
      muteBtn.classList.remove('nudge');
      root.hidden = true;
      scene = null;
      cardsEl.innerHTML = '';
      cancelAnimationFrame(raf);
      raf = 0;
      Sound.stopHype();
    },
  };
})();
