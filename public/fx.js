'use strict';
// Drawing toolkit for the tournament show: silhouettes, auras, particles and hits. All original art.
window.FX = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const span = (t, a, b) => clamp((t - a) / (b - a)); // 0..1 progress of t through [a, b]
  const ease = {
    in: (k) => k * k * k,
    out: (k) => 1 - (1 - k) ** 3,
    inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
    back: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- speed governor: fewer particles on slower devices ----------
  const perf = {
    q: 1,
    avg: 16.7,
    tick(ms) {
      if (ms > 250) return; // tab was hidden
      this.avg = this.avg * 0.92 + ms * 0.08;
      if (this.avg > 21) this.q = Math.max(0.25, this.q - 0.012);
      else if (this.avg < 17.8) this.q = Math.min(1, this.q + 0.004);
    },
  };

  // ---------- glow sprites (much faster than shadows or gradients per particle) ----------
  const sprites = new Map();
  function sprite(color) {
    let c = sprites.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, color);
      grad.addColorStop(0.35, `${color}99`);
      grad.addColorStop(1, `${color}00`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      sprites.set(color, c);
    }
    return c;
  }
  function glow(g, color, x, y, r, alpha = 1) {
    if (alpha <= 0 || r <= 0) return;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * Math.min(1, alpha);
    g.drawImage(sprite(color), x - r, y - r, r * 2, r * 2);
    g.globalAlpha = prev;
  }

  // ---------- the silhouette rig. Units: 1 = body height, feet at y = 0, up is negative ----------
  // head, neck, chest, hip, then [shoulder, elbow, hand] x2 and [knee, foot] x2
  const P = (head, neck, hip, sl, el, hl, sr, er, hr, kl, fl, kr, fr) => ({ head, neck, hip, sl, el, hl, sr, er, hr, kl, fl, kr, fr });
  const POSES = {
    stance: P([0, -0.9], [0, -0.8], [0, -0.47], [-0.15, -0.76], [-0.25, -0.6], [-0.24, -0.43], [0.15, -0.76], [0.25, -0.6], [0.24, -0.43], [-0.13, -0.25], [-0.2, 0], [0.13, -0.25], [0.2, 0]),
    ready: P([0.05, -0.85], [0.03, -0.75], [-0.01, -0.43], [-0.13, -0.73], [-0.27, -0.62], [-0.18, -0.5], [0.18, -0.7], [0.3, -0.57], [0.33, -0.7], [-0.17, -0.23], [-0.26, 0], [0.18, -0.24], [0.24, 0]),
    walkA: P([0.02, -0.9], [0.01, -0.8], [0, -0.48], [-0.14, -0.76], [-0.19, -0.6], [-0.12, -0.45], [0.14, -0.76], [0.2, -0.61], [0.22, -0.45], [-0.1, -0.26], [-0.2, -0.02], [0.14, -0.26], [0.17, 0]),
    walkB: P([0.02, -0.89], [0.01, -0.79], [0, -0.47], [-0.14, -0.75], [-0.2, -0.6], [-0.22, -0.44], [0.14, -0.75], [0.19, -0.59], [0.12, -0.45], [0.12, -0.26], [0.15, 0], [-0.08, -0.25], [-0.18, -0.02]),
    crouch: P([0.1, -0.62], [0.06, -0.54], [-0.08, -0.27], [-0.09, -0.52], [-0.25, -0.42], [-0.33, -0.26], [0.19, -0.49], [0.27, -0.32], [0.2, -0.08], [-0.26, -0.2], [-0.2, 0], [0.18, -0.24], [0.12, 0]),
    fly: P([0.06, -0.9], [0.03, -0.8], [-0.05, -0.49], [-0.12, -0.77], [-0.28, -0.73], [-0.38, -0.86], [0.17, -0.77], [0.2, -0.95], [0.02, -1.06], [-0.24, -0.33], [-0.42, -0.24], [0.16, -0.38], [0.03, -0.2]),
    slam: P([0.12, -0.82], [0.08, -0.73], [-0.07, -0.45], [-0.07, -0.72], [-0.24, -0.63], [-0.36, -0.73], [0.21, -0.69], [0.38, -0.78], [0.52, -0.68], [-0.14, -0.22], [-0.34, -0.14], [0.12, -0.25], [0.02, -0.04]),
    catch: P([0, -0.9], [0, -0.8], [0, -0.47], [-0.15, -0.76], [-0.23, -0.59], [-0.19, -0.43], [0.15, -0.77], [0.2, -0.96], [0.19, -1.14], [-0.11, -0.25], [-0.17, 0], [0.11, -0.25], [0.17, 0]),
  };
  const JOINTS = Object.keys(POSES.stance);
  for (const [n, pose] of Object.entries(POSES)) pose.n = n; // which model render a pose uses
  function mix(a, b, k) {
    const out = { n: (k < 0.5 ? a : b).n };
    for (const j of JOINTS) out[j] = [lerp(a[j][0], b[j][0], k), lerp(a[j][1], b[j][1], k)];
    return out;
  }
  const LIMBS = [ // from, to, width at each end: heavy thighs and shoulders, narrow wrists and ankles
    ['hip', 'kl', 0.125, 0.07], ['kl', 'fl', 0.085, 0.045], ['hip', 'kr', 0.125, 0.07], ['kr', 'fr', 0.085, 0.045],
    ['sl', 'el', 0.11, 0.062], ['el', 'hl', 0.078, 0.043], ['sr', 'er', 0.11, 0.062], ['er', 'hr', 0.078, 0.043],
    ['neck', 'head', 0.07, 0.055],
  ];

  function blob(g, x, y, rx, ry, rot = 0) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot, 0, TAU);
    g.fill();
  }

  // grow > 0 draws a slightly fatter body, used for the glowing outline
  function bodyPath(g, p, grow) {
    const e = grow / 2;
    for (const [a, b, wa, wb] of LIMBS) {
      const [x1, y1] = p[a];
      const [x2, y2] = p[b];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const nx = -(y2 - y1) / len;
      const ny = (x2 - x1) / len;
      const r1 = wa / 2 + e;
      const r2 = wb / 2 + e;
      // muscle bulge a third of the way along
      const mx = lerp(x1, x2, 0.35);
      const my = lerp(y1, y2, 0.35);
      const rm = Math.max(r1, r2) * 1.08;
      g.beginPath();
      g.moveTo(x1 + nx * r1, y1 + ny * r1);
      g.quadraticCurveTo(mx + nx * rm, my + ny * rm, x2 + nx * r2, y2 + ny * r2);
      g.lineTo(x2 - nx * r2, y2 - ny * r2);
      g.quadraticCurveTo(mx - nx * rm, my - ny * rm, x1 - nx * r1, y1 - ny * r1);
      g.closePath();
      g.fill();
      blob(g, x1, y1, r1, r1);
      blob(g, x2, y2, r2, r2);
    }
    // torso: traps, wide chest, hard taper to the waist
    const [nx, ny] = p.neck;
    const [hx, hy] = p.hip;
    const out = (s, d) => [s[0] + d * (0.035 + e), s[1] - 0.012 - e];
    const L = out(p.sl, -1);
    const R = out(p.sr, 1);
    g.beginPath();
    g.moveTo(nx, ny - 0.045 - e);
    g.quadraticCurveTo(lerp(nx, R[0], 0.55), ny - 0.01 - e, R[0], R[1]);
    g.quadraticCurveTo(lerp(R[0], hx, 0.25) + 0.03, lerp(R[1], hy, 0.45), hx + 0.072 + e, hy);
    g.lineTo(hx + 0.06 + e, hy + 0.055 + e);
    g.lineTo(hx - 0.06 - e, hy + 0.055 + e);
    g.lineTo(hx - 0.072 - e, hy);
    g.quadraticCurveTo(lerp(L[0], hx, 0.25) - 0.03, lerp(L[1], hy, 0.45), L[0], L[1]);
    g.quadraticCurveTo(lerp(nx, L[0], 0.55), ny - 0.01 - e, nx, ny - 0.045 - e);
    g.fill();
    // head with a swept, spiked crest
    const [cx, cy] = [p.head[0], p.head[1] - 0.012];
    blob(g, cx, cy, 0.055 + e, 0.07 + e);
    g.beginPath();
    g.moveTo(cx - 0.058 - e, cy);
    for (const [dx, dy] of [[-0.098, -0.058], [-0.052, -0.052], [-0.07, -0.128], [-0.018, -0.08], [-0.004, -0.152], [0.022, -0.082], [0.064, -0.118], [0.048, -0.05]]) {
      g.lineTo(cx + dx * (1 + e * 6), cy + dy * (1 + e * 6));
    }
    g.lineTo(cx + 0.056 + e, cy);
    g.fill();
    // fists and sneakers
    for (const j of ['hl', 'hr']) blob(g, p[j][0], p[j][1], 0.035 + e, 0.035 + e);
    for (const [j, d] of [['fl', -1], ['fr', 1]]) blob(g, p[j][0] + d * 0.022, p[j][1] - 0.018, 0.058 + e, 0.028 + e);
  }

  // ---------- models rendered in Blender (tools/blender_models.py) ----------
  const YAWS = [-45, -22, 0, 25, 50];
  const images = {};
  function model(name) {
    let img = images[name];
    if (!img) {
      img = images[name] = new Image();
      img.src = `models/${name}.png?v=2`;
    }
    return img.complete && img.naturalWidth ? img : null;
  }
  const preload = () => {
    for (const n of Object.keys(POSES)) YAWS.forEach((_, i) => model(`${n}_${i}`));
    model('trophy');
    model('ball');
  };

  // The render with its edge lighting in the player's colour, plus a soft glow behind it.
  const tinted = new Map();
  function tint(name, color) {
    const key = `${name} ${color}`;
    let made = tinted.get(key);
    if (made) return made;
    const img = model(name);
    if (!img) return null;
    const { naturalWidth: w, naturalHeight: h } = img;
    const layer = () => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const body = layer();
    let c = body.getContext('2d');
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.45;
    c.drawImage(img, 0, 0); // a touch of white so the muscles still read
    c.globalCompositeOperation = 'destination-in';
    c.globalAlpha = 1;
    c.drawImage(img, 0, 0);
    const solid = layer();
    c = solid.getContext('2d');
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
    const halo = Object.assign(document.createElement('canvas'), { width: w / 2, height: h / 2 }); // blurry, so half size is plenty
    c = halo.getContext('2d');
    c.shadowColor = color;
    c.shadowBlur = 9;
    c.drawImage(solid, 0, 0, w / 2, h / 2);
    c.drawImage(solid, 0, 0, w / 2, h / 2);
    made = { body, halo };
    tinted.set(key, made);
    return made;
  }

  // Colour the figures a little at a time before they are needed, so no frame has to do it all.
  const warmQueue = [];
  const warmNext = () => {
    const [name, color] = warmQueue[0];
    if (tint(name, color)) warmQueue.shift();
    else warmQueue.push(warmQueue.shift()); // picture still loading
    if (warmQueue.length) setTimeout(warmNext, 40);
  };
  function warm(colors) {
    const idle = !warmQueue.length;
    for (const color of colors) {
      for (const n of Object.keys(POSES)) if (!tinted.has(`${n}_2 ${color}`)) warmQueue.push([`${n}_2`, color]);
    }
    if (idle && warmQueue.length) setTimeout(warmNext, 40);
  }

  // x, y = feet position on screen; h = body height in pixels.
  function silhouette(g, pose, x, y, h, color, { face = 1, alpha = 1, rim = true, body = '#05060d', eyes = 1, yaw = 0 } = {}) {
    if (alpha <= 0) return;
    const turn = (yaw * 180) / Math.PI * face;
    const at = YAWS.reduce((best, v, i) => (Math.abs(v - turn) < Math.abs(YAWS[best] - turn) ? i : best), 0);
    const art = tint(`${pose.n}_${at}`, color);
    if (art) {
      g.save();
      g.translate(x, y);
      g.scale(face, 1);
      g.globalAlpha *= alpha;
      const box = [-0.65 * h, -1.3 * h, 1.3 * h, 1.383 * h];
      if (rim) g.drawImage(art.halo, ...box);
      g.drawImage(art.body, ...box);
      g.restore();
      if (eyes > 0) {
        // the eyes sit on the rendered head, turned by the same angle
        const head = POSES[pose.n].head;
        const a = (YAWS[at] * Math.PI) / 180;
        const seen = { head: [head[0] * Math.cos(a) + 0.05 * Math.sin(a), head[1]] };
        drawEyes(g, seen, x, y, h, color, face, eyes * alpha, Math.cos(a));
      }
      return;
    }
    g.save();
    g.translate(x, y);
    g.scale(h * face, h);
    g.lineCap = g.lineJoin = 'round';
    g.globalAlpha *= alpha;
    if (rim) {
      const solid = g.globalAlpha;
      g.fillStyle = color;
      g.globalAlpha = solid * 0.28;
      bodyPath(g, pose, 0.055);
      g.globalAlpha = solid;
      bodyPath(g, pose, 0.018);
    }
    if (body) {
      g.fillStyle = body;
      bodyPath(g, pose, 0);
    }
    g.restore();
    if (eyes > 0) drawEyes(g, pose, x, y, h, color, face, eyes * alpha);
  }

  function drawEyes(g, pose, x, y, h, color, face, open = 1, narrow = 1) {
    if (!(open > 0.01)) return;
    const ex = x + (pose.head[0] + 0.012) * h * face;
    const ey = y + (pose.head[1] - 0.022) * h;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      const cx = ex + side * 0.024 * h * narrow;
      glow(g, color, cx, ey, h * 0.055 * open, 0.9);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(cx, ey, h * 0.016, h * 0.0062 * open, side * -0.28, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  // ---------- auras ----------
  // One style per category, in the same order as the game's categories.
  const STYLES = [
    { name: 'Mentality', accent: '#c9a6ff', fx: 'halo' },
    { name: 'Scoring', accent: '#ff8a3d', fx: 'sparks' },
    { name: 'Height', accent: '#9fd8ff', fx: 'pillars' },
    { name: 'Shooting', accent: '#ffd34d', fx: 'trails' },
    { name: 'Handles', accent: '#8f7bff', fx: 'ghosts' },
    { name: 'Passing', accent: '#5dffb0', fx: 'ribbons' },
    { name: 'Dunking', accent: '#ff4d14', fx: 'fire' },
    { name: 'Build', accent: '#e0a15c', fx: 'rocks' },
    { name: 'Athleticism', accent: '#6ff6ff', fx: 'wind' },
    { name: 'Clutchness', accent: '#fff36b', fx: 'lightning' },
    { name: 'Defense', accent: '#cdf3ff', fx: 'ice' },
    { name: 'Teammates', accent: '#ff9ed2', fx: 'wisps' },
  ];

  function bolt(g, x1, y1, x2, y2, jag, color, width) {
    const pts = [[x1, y1]];
    for (let i = 1; i < 7; i++) pts.push([lerp(x1, x2, i / 7) + rand(-jag, jag), lerp(y1, y2, i / 7) + rand(-jag, jag)]);
    pts.push([x2, y2]);
    for (const [w, c, a] of [[width * 4, color, 0.25], [width, '#ffffff', 0.9]]) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.globalAlpha = a;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  class Aura {
    constructor(color, style) {
      this.color = color;
      this.style = STYLES[style] || STYLES[6];
      this.parts = []; // positions in body units
      this.carry = 0;
      this.time = rand(0, 9);
      this.bolts = [];
      this.boltAge = 1;
    }

    update(dt, level, power = 1) {
      if (dt <= 0) return;
      const s = reduced() ? dt * 0.5 : dt;
      this.time += s;
      this.boltAge += s;
      const fire = this.style.fx === 'fire';
      this.carry += s * (26 + level * 48 + (fire ? 30 : 0)) * power * perf.q * (reduced() ? 0.4 : 1);
      const cap = (70 + level * 80) * perf.q * Math.max(0.5, power);
      while (this.carry >= 1) {
        this.carry -= 1;
        if (this.parts.length >= cap) continue;
        const ember = level > 0 && Math.random() < 0.16;
        const a = rand(-1, 1);
        this.parts.push({
          x: a * (ember ? 0.55 : 0.27), y: rand(-0.75, 0.02),
          vx: a * rand(0, 0.09), vy: -rand(0.22, 0.5 + level * 0.22) * (ember ? 1.5 : 1),
          age: 0, life: rand(0.5, 1.15) * (ember ? 1.5 : 1),
          r: ember ? rand(0.008, 0.018) : rand(0.055, 0.1 + level * 0.035),
          ember, alt: Math.random() < 0.45, phase: rand(0, TAU),
        });
      }
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.age += s;
        if (p.age >= p.life) { this.parts[i] = this.parts[this.parts.length - 1]; this.parts.pop(); continue; }
        p.x += (p.vx + Math.sin(this.time * 5 + p.phase) * 0.09) * s;
        p.y += (this.style.fx === 'ice' && p.ember ? -p.vy * 0.5 : p.vy) * s;
      }
    }

    // The roaring outline: jagged tongues of energy that lick upward.
    envelope(g, x, y, h, level, power) {
      const t = this.time;
      const size = [0.82, 1.02, 1.2][level];
      const alpha = [0.3, 0.7, 0.95][level] * Math.min(1, power);
      const tongues = 15;
      for (const [scale, color, a, speed] of [[1.12, this.color, 0.5, 7], [0.9, this.style.accent, 0.55, 10], [0.66, this.color, 0.7, 13]]) {
        const cy = y - h * 0.5;
        const rx = h * 0.34 * size * scale;
        const ry = h * 0.56 * size * scale;
        const pt = (i) => {
          const ang = (i / (tongues * 2)) * TAU + Math.PI / 2;
          const up = Math.max(0, -Math.sin(ang));
          const tip = i % 2 ? 1 + (0.12 + up * 0.55 + level * 0.08) * Math.abs(Math.sin(i * 2.17 + t * speed)) : 0.9;
          const lift = i % 2 ? up * h * 0.16 * size * Math.abs(Math.sin(i * 1.3 - t * speed * 0.8)) : 0;
          return [x + Math.cos(ang) * rx * tip + Math.sin(t * 8 + i) * h * 0.012, Math.min(y + h * 0.04, cy + Math.sin(ang) * ry * tip - lift)];
        };
        const grad = g.createRadialGradient(x, cy, h * 0.08, x, cy, ry * 1.35);
        grad.addColorStop(0, `${color}00`);
        grad.addColorStop(0.45, `${color}55`);
        grad.addColorStop(0.75, `${color}aa`);
        grad.addColorStop(1, `${color}00`);
        g.fillStyle = grad;
        g.globalAlpha = alpha * a;
        g.beginPath();
        g.moveTo(...pt(0));
        for (let i = 1; i <= tongues * 2; i += 2) {
          const tipPt = pt(i);
          const base = pt(i + 1);
          g.quadraticCurveTo(lerp(tipPt[0], x, 0.14), tipPt[1] + h * 0.07, tipPt[0], tipPt[1]);
          g.quadraticCurveTo(lerp(tipPt[0], base[0], 0.3), lerp(tipPt[1], base[1], 0.75), base[0], base[1]);
        }
        g.fill();
      }
      g.globalAlpha = 1;
    }

    // Behind the body.
    back(g, x, y, h, level, power = 1) {
      const { accent, fx } = this.style;
      const t = this.time;
      const strong = (0.4 + level * 0.3) * power;
      if (power <= 0.01) return;
      g.save();
      g.globalCompositeOperation = 'lighter';
      glow(g, this.color, x, y - h * 0.55, h * (0.45 + level * 0.14) * (1 + 0.05 * Math.sin(t * 7)), 0.55 * strong);
      glow(g, accent, x, y - h * 0.02, h * (0.34 + level * 0.1), 0.5 * strong);
      this.envelope(g, x, y, h, level, power);
      g.lineCap = 'round';
      if (fx === 'pillars') {
        for (let i = -2; i <= 2; i++) {
          const w = h * (0.045 + 0.02 * Math.sin(t * 3 + i));
          const tall = h * (1.2 + level * 0.35 + 0.2 * Math.sin(t * 2.3 + i * 2));
          const c = i % 2 ? accent : this.color;
          const fade = g.createLinearGradient(0, y, 0, y - tall);
          fade.addColorStop(0, `${c}cc`);
          fade.addColorStop(1, `${c}00`);
          g.globalAlpha = 0.3 * power + level * 0.06;
          g.fillStyle = fade;
          g.fillRect(x + i * h * 0.15 - w / 2, y - tall, w, tall);
        }
        g.globalAlpha = 1;
      }
      if (fx === 'halo') {
        for (let i = 0; i < 2 + level; i++) {
          g.strokeStyle = i % 2 ? accent : this.color;
          g.lineWidth = h * 0.008;
          g.globalAlpha = 0.65 * power;
          g.beginPath();
          g.ellipse(x, y - h * 0.9, h * (0.17 + i * 0.085), h * (0.05 + i * 0.025), Math.sin(t * 1.5 + i) * 0.4, 0, TAU);
          g.stroke();
          glow(g, accent, x + Math.cos(t * 2 + i * 2) * h * (0.17 + i * 0.085), y - h * 0.9 + Math.sin(t * 2 + i * 2) * h * 0.06, h * 0.045, power);
        }
        g.globalAlpha = 1;
      }
      // flame body
      for (const p of this.parts) {
        const k = p.age / p.life;
        const a = Math.sin(Math.PI * Math.min(1, k * 1.1)) * (p.ember ? 1 : 0.34 + level * 0.07) * power;
        const c = p.alt ? accent : this.color;
        const px = x + p.x * h;
        const py = y + p.y * h;
        const r = p.r * h * (p.ember ? 2 : 1 - k * 0.55);
        if (fx === 'fire' && !p.ember) {
          g.globalAlpha = clamp(a);
          g.drawImage(sprite(c), px - r * 0.8, py - r * 1.8, r * 1.6, r * 3.2);
          g.globalAlpha = 1;
        } else glow(g, c, px, py, r, a);
        if (fx === 'sparks' && p.ember) {
          g.strokeStyle = accent;
          g.lineWidth = h * 0.006;
          g.globalAlpha = clamp(a);
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px - p.vx * h * 0.18, py - p.vy * h * 0.18);
          g.stroke();
          g.globalAlpha = 1;
        }
      }
      g.restore();
    }

    // In front of the body.
    front(g, x, y, h, level, power = 1, pose = POSES.stance, face = 1) {
      const { accent, fx } = this.style;
      const t = this.time;
      if (power <= 0.01) return;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.lineCap = g.lineJoin = 'round';
      const n = Math.max(2, Math.round((3 + level * 2) * Math.max(0.5, perf.q)));
      if (fx === 'ghosts') {
        for (let i = 1; i <= 3; i++) {
          const off = Math.sin(t * 4 - i * 0.9) * h * (0.1 + 0.06 * i);
          silhouette(g, pose, x + off, y, h, i % 2 ? accent : this.color, { face, alpha: (0.2 - i * 0.04) * power, rim: false, body: i % 2 ? accent : this.color, eyes: 0 });
        }
      } else if (fx === 'trails' || fx === 'wisps') {
        const count = fx === 'wisps' ? 5 : n;
        for (let i = 0; i < count; i++) {
          for (let j = 0; j < 9; j++) {
            const a = t * (fx === 'wisps' ? 1.7 : 3.1) + (i * TAU) / count - j * 0.11;
            const ry = -h * (fx === 'wisps' ? 0.55 : 0.2 + (i / count) * 0.75);
            glow(g, i % 2 ? accent : '#ffd34d', x + Math.cos(a) * h * 0.42, y + ry + Math.sin(a) * h * 0.13, h * 0.045 * (1 - j / 11), (1 - j / 9) * power);
          }
        }
      } else if (fx === 'ribbons' || fx === 'wind') {
        for (let i = 0; i < (fx === 'wind' ? n + 1 : 3); i++) {
          g.strokeStyle = i % 2 ? accent : this.color;
          g.lineWidth = h * (fx === 'wind' ? 0.007 : 0.012);
          g.globalAlpha = 0.7 * power;
          g.beginPath();
          if (fx === 'wind') {
            const cy = y - h * ((t * 0.7 + i / (n + 1)) % 1);
            g.ellipse(x, cy, h * 0.38, h * 0.085, 0, t * 6 + i, t * 6 + i + 2.3);
          } else {
            for (let k = 0; k <= 24; k++) {
              const u = k / 24;
              const px = x + Math.sin(u * 7 + t * 3 + i * 2.1) * h * (0.22 + 0.12 * u);
              if (k) g.lineTo(px, y - u * h * 1.05); else g.moveTo(px, y);
            }
          }
          g.stroke();
        }
        g.globalAlpha = 1;
      } else if (fx === 'rocks' || fx === 'ice') {
        for (let i = 0; i < n + 3; i++) {
          const side = i % 2 ? 1 : -1;
          const u = (i * 0.618) % 1;
          const px = x + side * h * (0.26 + u * 0.24);
          const ice = fx === 'ice';
          const py = ice ? y - h * 0.01 : y - h * (0.08 + ((i * 0.37) % 0.7)) + Math.sin(t * 2 + i) * h * 0.03;
          const s = h * (0.025 + u * 0.03) * (1 + level * 0.2);
          g.save();
          g.translate(px, py);
          g.rotate(ice ? side * (0.15 + u * 0.4) : t * side * 0.7 + i);
          g.globalCompositeOperation = 'source-over';
          g.globalAlpha = power * (ice ? 0.75 : 0.95);
          g.fillStyle = ice ? '#8fd8ff' : '#2a1c14';
          g.strokeStyle = accent;
          g.lineWidth = h * 0.006;
          g.beginPath();
          if (ice) { g.moveTo(-s * 0.55, 0); g.lineTo(0, -s * (3 + level)); g.lineTo(s * 0.55, 0); }
          else { g.moveTo(-s, -s * 0.3); g.lineTo(-s * 0.2, -s); g.lineTo(s, -s * 0.4); g.lineTo(s * 0.6, s * 0.8); g.lineTo(-s * 0.6, s * 0.7); }
          g.closePath();
          g.fill();
          g.stroke();
          g.restore();
        }
      }
      // lightning: the Clutchness style always, everyone at the highest level
      if (fx === 'lightning' || level >= 2) {
        if (this.boltAge > 0.34) { // under 3 changes a second
          this.boltAge = 0;
          const count = fx === 'lightning' ? 1 + level : 1;
          this.bolts = Array.from({ length: count }, () => [rand(-0.55, 0.55), rand(-1.25, -0.7), rand(-0.2, 0.2), rand(-0.5, 0)]);
        }
        const fade = 1 - clamp(this.boltAge / 0.34) * 0.6;
        g.globalAlpha = fade;
        for (const [x1, y1, x2, y2] of this.bolts) bolt(g, x + x1 * h, y + y1 * h, x + x2 * h, y + y2 * h, h * 0.05, accent, h * 0.006 * fade * power);
      }
      g.restore();
    }
  }

  // Cracked floor under the strongest auras. Same shape every frame (no Math.random).
  function floorCracks(g, x, y, r, color, k) {
    if (k <= 0) return;
    g.save();
    g.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU + 0.3;
      let px = x;
      let py = y;
      g.beginPath();
      g.moveTo(px, py);
      for (let j = 1; j <= 4; j++) {
        const d = (r * k * j) / 4;
        const wob = Math.sin(i * 12.9 + j * 4.7) * 0.28;
        px = x + Math.cos(a + wob) * d;
        py = y + Math.sin(a + wob) * d * 0.24;
        g.lineTo(px, py);
      }
      g.strokeStyle = color;
      g.lineWidth = 3.5;
      g.globalAlpha = 0.45;
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.globalAlpha = 0.8;
      g.stroke();
    }
    g.restore();
  }

  function shockwave(g, x, y, radius, color, k, flat = 1) {
    if (k <= 0 || k >= 1) return;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const r = radius * ease.out(k);
    for (const [w, c, a] of [[radius * 0.09, color, 0.55], [radius * 0.02, '#ffffff', 0.9]]) {
      g.strokeStyle = c;
      g.lineWidth = w * (1 - k) + 1;
      g.globalAlpha = a * (1 - k);
      g.beginPath();
      g.ellipse(x, y, r, r * flat, 0, 0, TAU);
      g.stroke();
    }
    g.restore();
  }

  // Loose debris: glass, dust, confetti, fireworks. Positions are in screen pixels.
  class Debris {
    constructor() { this.list = []; }
    add(o) { if (this.list.length < 900 * perf.q + 100) this.list.push({ age: 0, rot: rand(0, TAU), spin: rand(-8, 8), g: 0, drag: 0, ...o }); }
    update(dt) {
      for (let i = this.list.length - 1; i >= 0; i--) {
        const p = this.list[i];
        p.age += dt;
        if (p.age >= p.life) { this.list[i] = this.list[this.list.length - 1]; this.list.pop(); continue; }
        p.vy += p.g * dt;
        p.vx *= 1 - p.drag * dt;
        p.vy *= 1 - p.drag * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
      }
    }
    draw(g) {
      for (const p of this.list) {
        const a = clamp(1.4 - (p.age / p.life) * 1.4);
        if (p.kind === 'glow') {
          g.globalCompositeOperation = 'lighter';
          glow(g, p.color, p.x, p.y, p.size, a);
          g.globalCompositeOperation = 'source-over';
          continue;
        }
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.globalAlpha = a;
        g.fillStyle = p.color;
        if (p.kind === 'glass') {
          g.beginPath();
          g.moveTo(-p.size, p.size * 0.4);
          g.lineTo(p.size * 0.2, -p.size);
          g.lineTo(p.size * 0.9, p.size * 0.6);
          g.closePath();
          g.globalAlpha = a * 0.6;
          g.fill();
          g.strokeStyle = '#eaffff';
          g.lineWidth = 1;
          g.stroke();
        } else g.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * Math.abs(Math.cos(p.rot * 2)) + 1);
        g.restore();
      }
    }
  }

  // Heavy broadcast lettering, shrunk to fit maxWidth.
  const FONT = "'Avenir Next Condensed', 'Roboto Condensed', 'Bahnschrift', Impact, sans-serif-condensed, sans-serif";
  function text(g, str, x, y, size, { color = '#fff', max = 1e4, scale = 1, alpha = 1, align = 'center', glowColor = null, italic = true } = {}) {
    if (alpha <= 0) return;
    g.save();
    g.font = `${italic ? 'italic ' : ''}900 ${Math.round(size)}px ${FONT}`;
    const width = g.measureText(str).width;
    const fit = Math.min(1, max / width);
    g.translate(x, y);
    g.scale(fit * scale, fit * scale);
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.globalAlpha *= clamp(alpha);
    g.lineJoin = 'round';
    if (glowColor) {
      g.strokeStyle = glowColor;
      for (const [w, a] of [[size * 0.22, 0.18], [size * 0.12, 0.35]]) {
        const prev = g.globalAlpha;
        g.globalAlpha = prev * a;
        g.lineWidth = w;
        g.strokeText(str, 0, 0);
        g.globalAlpha = prev;
      }
    }
    g.fillStyle = '#000';
    g.fillText(str, size * 0.035, size * 0.07);
    g.fillStyle = color;
    g.fillText(str, 0, 0);
    g.restore();
  }

  return { TAU, clamp, lerp, span, ease, rand, reduced, perf, glow, POSES, mix, silhouette, model, preload, warm, drawEyes, STYLES, Aura, bolt, floorCracks, shockwave, Debris, text };
})();
