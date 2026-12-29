'use strict';
// All sounds are synthesized with WebAudio, so there are no audio files to load.
window.Sound = (() => {
  let ctx = null;
  let out = null;
  let noiseBuf = null;
  let muted = localStorage.getItem('bbd-muted') === '1';

  // Browsers only allow audio after a tap or key press.
  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = muted ? 0 : 0.5;
      out.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function env(at, peak, length) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(out);
    return g;
  }

  function tone(freq, length, { type = 'triangle', peak = 0.4, delay = 0, slide = 0 } = {}) {
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + length);
    o.connect(env(at, peak, length));
    o.start(at);
    o.stop(at + length + 0.05);
  }

  function noise(length, { freq = 1200, q = 0.8, peak = 0.4, delay = 0, slide = 0 } = {}) {
    const at = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, at + length);
    s.connect(f);
    f.connect(env(at, peak, length));
    s.start(at);
    s.stop(at + length + 0.05);
  }

  const effects = {
    bid: () => { tone(520, 0.09, { type: 'square', peak: 0.18 }); tone(780, 0.11, { type: 'square', peak: 0.16, delay: 0.06 }); },
    tick: () => tone(1100, 0.07, { peak: 0.3 }),
    whoosh: () => noise(0.35, { freq: 300, slide: 3000, peak: 0.5 }),
    sold: () => { tone(190, 0.18, { type: 'square', peak: 0.4 }); noise(0.1, { freq: 900, peak: 0.5 }); tone(190, 0.22, { type: 'square', peak: 0.4, delay: 0.16 }); },
    pick: () => { tone(660, 0.1); tone(990, 0.18, { delay: 0.08 }); },
    buzzer: () => { tone(220, 0.55, { type: 'sawtooth', peak: 0.3 }); tone(226, 0.55, { type: 'sawtooth', peak: 0.3 }); },
    cheer: () => { noise(1.6, { freq: 900, q: 0.4, peak: 0.45 }); noise(1.2, { freq: 2200, q: 0.6, peak: 0.2, delay: 0.1 }); },
    crack: () => { for (let i = 0; i < 4; i++) noise(0.06, { freq: 2500 - i * 400, q: 2, peak: 0.6, delay: i * 0.05 }); tone(120, 0.4, { slide: 40, peak: 0.4, delay: 0.1 }); },
    dim: () => tone(160, 1.1, { type: 'sine', slide: 50, peak: 0.6 }),
    slam: () => { tone(90, 0.5, { type: 'sine', slide: 35, peak: 0.9 }); noise(0.3, { freq: 500, peak: 0.8 }); tone(300, 0.6, { type: 'square', peak: 0.12, delay: 0.05, slide: 280 }); },
    fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i > 3 ? 0.6 : 0.22, { type: 'sawtooth', peak: 0.2, delay: i * 0.16 })),
  };

  return {
    unlock,
    play(name) {
      if (muted || !ctx || ctx.state !== 'running') return;
      try { effects[name](); } catch { /* audio is optional */ }
    },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('bbd-muted', muted ? '1' : '0');
      unlock();
      if (out) out.gain.value = muted ? 0 : 0.5;
      return muted;
    },
  };
})();
