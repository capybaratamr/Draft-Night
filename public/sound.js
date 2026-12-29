'use strict';
// All sounds and music are synthesized with WebAudio. Nothing is sampled or copyrighted.
window.Sound = (() => {
  let ctx = null;
  let out = null; // master volume (mute)
  let gate = null; // cut to silence before big moments
  let noiseBuf = null;
  let muted = localStorage.getItem('bbd-muted') === '1';
  let beatTimer = 0;

  // Browsers only allow audio after a tap or key press.
  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      const limit = ctx.createDynamicsCompressor(); // keeps stacked hits from clipping
      limit.connect(ctx.destination);
      out = ctx.createGain();
      out.gain.value = muted ? 0 : 0.55;
      out.connect(limit);
      gate = ctx.createGain();
      gate.connect(out);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function env(at, peak, length, attack = 0.012) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(gate);
    return g;
  }

  function tone(freq, length, { type = 'triangle', peak = 0.4, delay = 0, slide = 0, attack } = {}) {
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + length);
    o.connect(env(at, peak, length, attack));
    o.start(at);
    o.stop(at + length + 0.05);
  }

  function noise(length, { freq = 1200, q = 0.8, peak = 0.4, delay = 0, slide = 0, type = 'bandpass', attack } = {}) {
    const at = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, at + length);
    s.connect(f);
    f.connect(env(at, peak, length, attack));
    s.start(at, Math.random());
    s.stop(at + length + 0.05);
  }

  const effects = {
    bid: () => { tone(520, 0.09, { type: 'square', peak: 0.18 }); tone(780, 0.11, { type: 'square', peak: 0.16, delay: 0.06 }); },
    tick: () => tone(1100, 0.07, { peak: 0.3 }),
    press: () => { noise(0.04, { freq: 1800, peak: 0.22 }); tone(240, 0.05, { type: 'square', peak: 0.08 }); },
    stamp: () => { tone(95, 0.35, { type: 'sine', slide: 35, peak: 0.9 }); noise(0.12, { type: 'lowpass', freq: 900, peak: 0.8 }); },
    whoosh: () => noise(0.45, { freq: 250, slide: 3500, peak: 0.6, q: 1.4, attack: 0.2 }),
    sold: () => { tone(190, 0.18, { type: 'square', peak: 0.4 }); noise(0.1, { freq: 900, peak: 0.5 }); tone(190, 0.22, { type: 'square', peak: 0.4, delay: 0.16 }); },
    pick: () => { tone(660, 0.1); tone(990, 0.18, { delay: 0.08 }); },
    buzzer: () => { tone(220, 0.55, { type: 'sawtooth', peak: 0.3 }); tone(226, 0.55, { type: 'sawtooth', peak: 0.3 }); },
    airhorn: () => [0, 0.28, 0.56].forEach((delay, i) => [370, 466, 554].forEach((f) => tone(f, i === 2 ? 0.6 : 0.2, { type: 'sawtooth', peak: 0.13, delay }))),
    crickets: () => { for (let i = 0; i < 12; i++) tone(4300, 0.04, { type: 'sine', peak: 0.12, delay: i * 0.07 + (i > 5 ? 0.3 : 0) }); },
    cheer: () => { noise(1.6, { freq: 900, q: 0.4, peak: 0.45 }); noise(1.2, { freq: 2200, q: 0.6, peak: 0.2, delay: 0.1 }); },
    // tournament show
    boom: () => { tone(110, 0.9, { type: 'sine', slide: 30, peak: 1 }); noise(0.35, { type: 'lowpass', freq: 500, peak: 0.8 }); },
    hit: () => {
      tone(150, 1.3, { type: 'sine', slide: 26, peak: 1 });
      tone(75, 1.5, { type: 'triangle', slide: 24, peak: 0.8 });
      noise(0.5, { type: 'lowpass', freq: 2500, slide: 150, peak: 0.9 });
      noise(0.08, { type: 'highpass', freq: 3000, peak: 0.6 });
    },
    roar: () => {
      noise(2.8, { freq: 650, q: 0.5, peak: 0.55, attack: 0.5 });
      noise(2.4, { freq: 1500, q: 0.8, peak: 0.3, attack: 0.7, delay: 0.1 });
      noise(2, { freq: 320, q: 1, peak: 0.35, attack: 0.3 });
    },
    shatter: () => {
      noise(0.5, { type: 'highpass', freq: 2500, peak: 0.6 });
      for (let i = 0; i < 16; i++) tone(2200 + Math.random() * 5000, 0.05 + Math.random() * 0.12, { peak: 0.14, delay: Math.random() * 0.45 });
    },
    heartbeat: () => { tone(62, 0.22, { type: 'sine', slide: 40, peak: 1 }); tone(55, 0.3, { type: 'sine', slide: 34, peak: 0.8, delay: 0.24 }); },
    riser: () => { noise(2, { freq: 200, slide: 5000, q: 3, peak: 0.3, attack: 1.8 }); tone(110, 2, { type: 'sawtooth', slide: 880, peak: 0.1, attack: 1.8 }); },
    lamp: () => { noise(0.07, { type: 'lowpass', freq: 1400, peak: 0.9 }); tone(90, 0.3, { type: 'square', slide: 45, peak: 0.35 }); },
    step: () => tone(70, 0.18, { type: 'sine', slide: 40, peak: 0.55 }),
    glitch: () => { for (let i = 0; i < 9; i++) tone(120 + Math.random() * 1800, 0.05, { type: 'square', peak: 0.16, delay: i * 0.045 }); },
    ignite: () => { noise(1.4, { type: 'lowpass', freq: 200, slide: 3000, peak: 0.8, attack: 0.4 }); tone(55, 1.5, { type: 'sawtooth', slide: 110, peak: 0.25, attack: 0.3 }); },
    drop: () => { tone(220, 2.2, { type: 'sine', slide: 22, peak: 1 }); tone(330, 1.4, { type: 'sawtooth', slide: 30, peak: 0.25 }); },
    shine: () => [1318, 1760, 2093, 2637].forEach((f, i) => tone(f, 0.7, { type: 'sine', peak: 0.16, delay: i * 0.09 })),
    firework: () => { tone(500, 0.25, { type: 'sine', slide: 1500, peak: 0.08 }); noise(0.55, { type: 'highpass', freq: 1600, peak: 0.28, delay: 0.25 }); },
    lock: () => { tone(420, 0.07, { type: 'square', peak: 0.2 }); noise(0.05, { freq: 2500, peak: 0.3 }); },
    lose: () => { tone(240, 1.3, { type: 'sawtooth', slide: 60, peak: 0.2 }); },
    fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i > 3 ? 0.6 : 0.22, { type: 'sawtooth', peak: 0.2, delay: i * 0.16 })),
  };

  // An original drum-and-bass loop that grows with each round (0, 1, 2).
  function hype(level) {
    stopHype();
    if (!ctx) return;
    let step = 0;
    const bass = [55, 55, 65.4, 49];
    const tick = () => {
      if (muted || ctx.state !== 'running') return;
      const s = step % 16;
      if (s % 8 === 0 || (level > 0 && s === 10)) tone(130, 0.2, { type: 'sine', slide: 40, peak: 0.75 });
      if (s % 8 === 4) noise(0.14, { type: 'highpass', freq: 1500, peak: 0.3 });
      if (level > 0 || s % 2 === 0) noise(0.035, { type: 'highpass', freq: 7000, peak: 0.12 });
      if (s % 4 === 2 || s % 8 === 0) tone(bass[Math.floor(step / 8) % 4], 0.24, { type: 'sawtooth', peak: 0.22 });
      if (level > 1 && s % 4 === 0) tone(bass[Math.floor(step / 8) % 4] * 6, 0.12, { type: 'square', peak: 0.08 });
      step++;
    };
    tick();
    beatTimer = setInterval(tick, level > 1 ? 105 : level > 0 ? 115 : 125);
  }
  function stopHype() { clearInterval(beatTimer); }

  // Dead air: stops the beat and cuts everything still ringing.
  function silence(ms = 350) {
    stopHype();
    if (!ctx) return;
    const at = ctx.currentTime;
    gate.gain.cancelScheduledValues(at);
    gate.gain.setValueAtTime(0.0001, at);
    gate.gain.setValueAtTime(1, at + ms / 1000);
  }

  return {
    unlock,
    hype,
    stopHype,
    silence,
    // A player's four-note walk-up tune.
    jingle(notes) {
      if (muted || !ctx || ctx.state !== 'running') return;
      const scale = [392, 440, 523, 587, 659, 784];
      notes.forEach((n, i) => tone(scale[n] || 523, i === notes.length - 1 ? 0.4 : 0.14, { type: 'square', peak: 0.16, delay: i * 0.13 }));
    },
    play(name) {
      if (muted || !ctx || ctx.state !== 'running') return;
      try { effects[name](); } catch { /* audio is optional */ }
    },
    get muted() { return muted; },
    get locked() { return !muted && (!ctx || ctx.state !== 'running'); },
    toggle() {
      muted = !muted;
      localStorage.setItem('bbd-muted', muted ? '1' : '0');
      unlock();
      if (out) out.gain.value = muted ? 0 : 0.55;
      return muted;
    },
  };
})();
