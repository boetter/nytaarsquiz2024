// Lydmotor: alle lyde syntetiseres med WebAudio — ingen lydfiler.
//
//   import { sound, createSoundEngine } from './fx/sound.js';
//   sound.unlock();                          // ved første brugergestus
//   sound.play('ding', { volume, pitch, ms });
//   sound.muted; sound.setMuted(true); sound.setVolume(0.8);   // gemmes i localStorage 'nq26.prefs'
//   createSoundEngine(audioContext)          // samme motor på en given kontekst (fx OfflineAudioContext i test)
//
// Principper: alle kurver starter og slutter i 0 (ingen klik), en master-kompressor + limiter
// tager toppene, moderat lydstyrke, ingen skingre frekvenser, begrænset polyfoni.

export const SOUND_NAMES = ['tick', 'tock', 'bong', 'pop', 'whoosh', 'swipe', 'flip', 'launch', 'boom', 'crackle',
  'ding', 'buzz', 'join', 'lock', 'tally', 'drum', 'fanfare', 'horn'];

const PREFS_KEY = 'nq26.prefs';
const MAX_VOICES = 14;
const MIN_GAP = { boom: 0.09, launch: 0.07, crackle: 0.12, tally: 0.05, drum: 0.1 }; // sek. mellem to af samme lyd
const DEFAULT_GAP = 0.03;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

// Deterministisk "tilfældighed", så samme lyd lyder ens (og kan testes).
function makeRand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createSoundEngine(ctx, opts = {}) {
  const rand = makeRand(opts.seed || 20261231);
  const R = (a, b) => a + rand() * (b - a);

  // --- masterkæde: bus → blid kompressor → blød klipper (tanh) → udgang -------------
  // (WebAudio's kompressor har look-ahead og kvaser korte transienter mærkeligt, så den er sat blidt;
  //  den bløde klipper garanterer, at intet nogensinde når ±1, uanset hvor mange lyde der spiller.)
  const master = ctx.createGain();
  master.gain.value = clamp(num(opts.volume, 0.8), 0, 1);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 10;
  comp.ratio.value = 3;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  const clipper = ctx.createWaveShaper();
  {
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;      // -1..1 svarer til indgang -2..2
      curve[i] = 0.92 * Math.tanh((x * 2) / 0.92);
    }
    clipper.curve = curve;
    clipper.oversample = '2x';
  }
  const out = ctx.createGain();
  out.gain.value = 1;
  master.connect(comp);
  comp.connect(clipper);
  clipper.connect(out);
  out.connect(opts.destination || ctx.destination);

  // Støjbuffer (2 s hvid støj), delt af alle lyde.
  const sr = ctx.sampleRate;
  const noiseBuf = ctx.createBuffer(1, sr * 2, sr);
  {
    const d = noiseBuf.getChannelData(0);
    const nr = makeRand(7);
    for (let i = 0; i < d.length; i++) d[i] = nr() * 2 - 1;
  }

  const voices = [];   // sluttider for aktive stemmer
  const lastAt = {};

  // --- byggeklodser ------------------------------------------------------------
  // Envelope: 0 → peak (lineært over a) → næsten 0 (eksponentielt til t+dur) → 0.
  function env(param, t, a, peak, dur, hold = 0) {
    a = Math.max(0.001, a);
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    if (hold > 0) param.setValueAtTime(peak, t + a + hold);
    param.exponentialRampToValueAtTime(Math.max(peak * 0.0008, 1e-5), t + Math.max(dur, a + hold + 0.004));
    param.linearRampToValueAtTime(0, t + Math.max(dur, a + hold + 0.004) + 0.006);
    return t + Math.max(dur, a + hold + 0.004) + 0.012;
  }

  function track(node, bus, stopAt) {
    node.start(Math.max(0, node._t || 0));
    node.stop(stopAt);
    bus._n++;
    node.onended = () => {
      try { node.disconnect(); } catch (e) { /* allerede frakoblet */ }
      if (--bus._n <= 0) {
        try { bus.disconnect(); } catch (e) { /* allerede frakoblet */ }
      }
    };
  }

  // Oscillator med envelope. o: { type, f, f2, glide, t, a, peak, dur, hold, dest, detune, vib, vibDepth }
  function tone(bus, o) {
    const t = o.t;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.value = 0;
    const end = env(g.gain, t, o.a || 0.004, o.peak, o.dur, o.hold || 0);
    osc.connect(g);
    g.connect(o.dest || bus);
    osc._t = t;
    track(osc, bus, end);
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vib;
      const lg = ctx.createGain();
      lg.gain.value = o.vibDepth || 6;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo._t = t;
      track(lfo, bus, end);
    }
    return end;
  }

  // Filtreret støj med envelope. o: { t, a, peak, dur, hold, type, f, f2, glide, Q, dest }
  function noise(bus, o) {
    const t = o.t;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = noiseBuf.duration;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || o.dur));
    f.Q.value = o.Q == null ? 1 : o.Q;
    const g = ctx.createGain();
    g.gain.value = 0;
    const end = env(g.gain, t, o.a || 0.002, o.peak, o.dur, o.hold || 0);
    src.connect(f);
    f.connect(g);
    g.connect(o.dest || bus);
    src._t = t;
    // Start et tilfældigt sted i støjen, så gentagelser ikke lyder ens.
    src.start(Math.max(0, t), R(0, 1.5));
    src.stop(end);
    bus._n++;
    src.onended = () => {
      try { src.disconnect(); } catch (e) { /* */ }
      if (--bus._n <= 0) { try { bus.disconnect(); } catch (e) { /* */ } }
    };
    return end;
  }

  // Messing-stemme: to savtakker gennem et lavpasfilter, der åbner i ansatsen.
  function brass(bus, f, t, dur, peak) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.4;
    lp.frequency.setValueAtTime(f * 1.2, t);
    lp.frequency.linearRampToValueAtTime(Math.min(f * 5, 3200), t + 0.045);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 2.6, 2200), t + dur);
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.03);
    g.gain.linearRampToValueAtTime(peak * 0.78, t + 0.12);
    g.gain.setValueAtTime(peak * 0.78, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.09);
    const end = t + dur + 0.1;
    lp.connect(g);
    g.connect(bus);
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.985, t);
      o.frequency.linearRampToValueAtTime(f, t + 0.04); // lille "læbe"-glid op på tonen
      o.detune.value = det;
      if (dur > 0.3) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const lg = ctx.createGain();
        lg.gain.setValueAtTime(0, t);
        lg.gain.linearRampToValueAtTime(f * 0.006, t + dur);
        lfo.connect(lg);
        lg.connect(o.frequency);
        lfo._t = t;
        track(lfo, bus, end);
      }
      o.connect(lp);
      o._t = t;
      track(o, bus, end);
    }
    return end;
  }

  // --- lydene --------------------------------------------------------------------
  // Hver lyd: len(o) → varighed i sek.; play(bus, t, P, o) hvor P er tonehøjde-faktor.
  const defs = {
    tick: {
      len: () => 0.07,
      play(b, t, P) {
        noise(b, { t, f: 3000 * P, Q: 4, a: 0.0015, peak: 1.3, dur: 0.028 });
        tone(b, { t, f: 1900 * P, a: 0.0015, peak: 0.16, dur: 0.035 });
        tone(b, { t, type: 'triangle', f: 950 * P, a: 0.0015, peak: 0.26, dur: 0.045 });
      },
    },
    tock: {
      len: () => 0.08,
      play(b, t, P) {
        noise(b, { t, f: 1900 * P, Q: 4, a: 0.0015, peak: 1.3, dur: 0.032 });
        tone(b, { t, f: 1200 * P, a: 0.0015, peak: 0.16, dur: 0.04 });
        tone(b, { t, type: 'triangle', f: 640 * P, a: 0.0015, peak: 0.3, dur: 0.055 });
      },
    },
    bong: {
      len: (o) => clamp(num(o.ms, 5200), 1500, 10000) / 1000 + 0.05,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 5200), 1500, 10000) / 1000;
        const f0 = 131 * P; // dyb rådhusklokke (ca. C3)
        // Klokkens inharmoniske deltoner: [forhold, styrke, udklang som andel af L]
        const partials = [
          [0.5, 0.15, 1.0], [1.0, 0.2, 0.78], [1.006, 0.07, 0.7], [1.19, 0.11, 0.6], [1.5, 0.07, 0.45],
          [2.0, 0.12, 0.5], [2.52, 0.05, 0.32], [2.98, 0.045, 0.26], [4.07, 0.03, 0.18], [5.33, 0.02, 0.12],
        ];
        for (const [r, amp, dec] of partials) {
          tone(b, { t, f: f0 * r, a: 0.004, peak: amp * 0.85, dur: L * dec });
        }
        noise(b, { t, type: 'lowpass', f: 1400 * P, Q: 0.7, a: 0.002, peak: 0.18, dur: 0.09 });
      },
    },
    pop: {
      len: () => 0.75,
      play(b, t, P) {
        tone(b, { t, f: 560 * P, f2: 150 * P, glide: 0.07, a: 0.002, peak: 0.75, dur: 0.13 });
        noise(b, { t, f: 1300 * P, Q: 1.2, a: 0.0015, peak: 0.5, dur: 0.035 });
        noise(b, { t: t + 0.02, f: 4200, Q: 0.8, a: 0.03, peak: 0.045, dur: 0.65 }); // brus
      },
    },
    whoosh: {
      len: (o) => clamp(num(o.ms, 700), 200, 3000) / 1000 + 0.03,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 700), 200, 3000) / 1000;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.Q.value = 1.3;
        f.frequency.setValueAtTime(320 * P, t);
        f.frequency.exponentialRampToValueAtTime(1700 * P, t + L * 0.5);
        f.frequency.exponentialRampToValueAtTime(450 * P, t + L);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.55, t + L * 0.45);
        g.gain.linearRampToValueAtTime(0, t + L);
        f.connect(g);
        g.connect(b);
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        src.connect(f);
        src._t = t;
        track(src, b, t + L + 0.02);
      },
    },
    swipe: {
      len: () => 0.27,
      play(b, t, P) {
        noise(b, { t, f: 650 * P, f2: 2100 * P, glide: 0.2, Q: 1.1, a: 0.07, peak: 0.36, dur: 0.24 });
      },
    },
    flip: {
      len: () => 0.16,
      play(b, t, P) {
        noise(b, { t, f: 1700 * P, Q: 0.9, a: 0.004, peak: 0.34, dur: 0.04 });
        noise(b, { t: t + 0.065, f: 2300 * P, Q: 0.9, a: 0.004, peak: 0.24, dur: 0.05 });
        tone(b, { t: t + 0.06, f: 190 * P, f2: 95 * P, a: 0.003, peak: 0.12, dur: 0.07 });
      },
    },
    launch: {
      len: (o) => clamp(num(o.ms, 950), 300, 3000) / 1000 + 0.05,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 950), 300, 3000) / 1000;
        tone(b, { t, f: 620 * P, f2: 1650 * P, glide: L, a: 0.06, peak: 0.085, dur: L, hold: L * 0.55, vib: 7, vibDepth: 14 });
        tone(b, { t, f: 1240 * P, f2: 3300 * P, glide: L, a: 0.06, peak: 0.012, dur: L, hold: L * 0.55 });
        noise(b, { t, f: 1200, f2: 2600, glide: L, Q: 0.9, a: 0.08, peak: 0.07, dur: L, hold: L * 0.4 });
      },
    },
    boom: {
      len: () => 1.75,
      play(b, t, P) {
        tone(b, { t, f: 92 * P, f2: 34 * P, glide: 0.55, a: 0.006, peak: 0.6, dur: 1.5 });
        noise(b, { t, type: 'lowpass', f: 800 * P, f2: 140, glide: 1.0, Q: 0.6, a: 0.004, peak: 0.55, dur: 1.35 });
        noise(b, { t, f: 2200, Q: 0.7, a: 0.002, peak: 0.12, dur: 0.06 });
        // Knitren i halen
        for (let i = 0; i < 14; i++) {
          noise(b, { t: t + R(0.3, 1.45), f: R(1800, 3800), Q: 3, a: 0.0012, peak: R(0.04, 0.1), dur: R(0.01, 0.022) });
        }
      },
    },
    crackle: {
      len: (o) => clamp(num(o.ms, 900), 200, 4000) / 1000 + 0.05,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 900), 200, 4000) / 1000;
        const n = Math.round(34 * L);
        for (let i = 0; i < n; i++) {
          noise(b, { t: t + R(0, L - 0.03), f: R(1600, 4200) * P, Q: 2.5, a: 0.0012, peak: R(0.12, 0.32), dur: R(0.008, 0.022) });
        }
      },
    },
    ding: {
      len: () => 0.95,
      play(b, t, P) {
        for (const [dt, f] of [[0, 880], [0.11, 1318.5]]) {
          tone(b, { t: t + dt, f: f * P, a: 0.004, peak: 0.24, dur: 0.8 });
          tone(b, { t: t + dt, f: f * 2 * P, a: 0.004, peak: 0.035, dur: 0.3 });
          tone(b, { t: t + dt, type: 'triangle', f: f * P, a: 0.004, peak: 0.05, dur: 0.15 });
        }
      },
    },
    buzz: {
      len: () => 0.62,
      play(b, t, P) {
        for (const [dt, f] of [[0, 196], [0.2, 164.8]]) {
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 650;
          lp.Q.value = 0.6;
          lp.connect(b);
          for (const det of [-8, 8]) {
            tone(b, { t: t + dt, type: 'sawtooth', f: f * P, detune: det, a: 0.014, peak: 0.13, dur: 0.3, hold: 0.08, dest: lp });
          }
          tone(b, { t: t + dt, f: f * 0.5 * P, a: 0.014, peak: 0.12, dur: 0.3, hold: 0.08 });
        }
      },
    },
    join: {
      len: () => 0.3,
      play(b, t, P) {
        tone(b, { t, type: 'triangle', f: 520 * P, f2: 780 * P, glide: 0.07, a: 0.004, peak: 0.22, dur: 0.12 });
        tone(b, { t: t + 0.08, type: 'triangle', f: 780 * P, f2: 1170 * P, glide: 0.07, a: 0.004, peak: 0.2, dur: 0.17 });
      },
    },
    lock: {
      len: () => 0.16,
      play(b, t, P) {
        noise(b, { t, f: 2200 * P, Q: 3, a: 0.0015, peak: 0.8, dur: 0.022 });
        tone(b, { t, type: 'triangle', f: 1500 * P, a: 0.0015, peak: 0.08, dur: 0.03 });
        noise(b, { t: t + 0.07, f: 1250 * P, Q: 3, a: 0.0015, peak: 0.9, dur: 0.035 });
        tone(b, { t: t + 0.07, type: 'triangle', f: 820 * P, a: 0.0015, peak: 0.12, dur: 0.05 });
      },
    },
    tally: {
      len: (o) => clamp(num(o.ms, 1200), 150, 8000) / 1000 + 0.08,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 1200), 150, 8000) / 1000;
        const step = 0.058;
        const n = Math.max(2, Math.floor(L / step));
        for (let i = 0; i < n; i++) {
          const f = 520 * Math.pow(1500 / 520, i / (n - 1)) * P;
          tone(b, { t: t + i * step, type: 'triangle', f, a: 0.003, peak: 0.13, dur: 0.05 });
        }
      },
    },
    drum: {
      len: (o) => clamp(num(o.ms, 2000), 400, 10000) / 1000 + 1.3,
      play(b, t, P, o) {
        const L = clamp(num(o.ms, 2000), 400, 10000) / 1000;
        let x = 0;
        while (x < L - 0.02) {
          const u = x / L;
          const gain = 0.05 + 0.22 * Math.pow(u, 1.6);
          noise(b, { t: t + x, f: 1900 * P, Q: 0.8, a: 0.002, peak: gain * R(0.85, 1.1), dur: 0.055 });
          tone(b, { t: t + x, f: 200 * P, a: 0.002, peak: gain * 0.35, dur: 0.05 });
          x += 0.085 - 0.05 * u + R(-0.004, 0.004); // tættere og tættere
        }
        // Slutslaget
        const h = t + L;
        tone(b, { t: h, f: 120 * P, f2: 45 * P, glide: 0.25, a: 0.004, peak: 0.42, dur: 0.6 });
        noise(b, { t: h, f: 1800 * P, Q: 0.8, a: 0.002, peak: 0.32, dur: 0.18 });
        noise(b, { t: h, type: 'lowpass', f: 3800, Q: 0.5, a: 0.003, peak: 0.16, dur: 1.2 });
      },
    },
    fanfare: {
      len: () => 2.25,
      play(b, t, P) {
        const C5 = 523.25 * P;
        const st = (n) => C5 * Math.pow(2, n / 12);
        const notes = [[0, -5, 0.12], [0.16, 0, 0.12], [0.32, 4, 0.12], [0.48, 7, 0.3], [0.84, 4, 0.1]];
        for (const [dt, n, d] of notes) brass(b, st(n), t + dt, d, 0.15);
        for (const n of [0, 4, 7, 12]) brass(b, st(n), t + 1.0, 1.05, 0.075);
        brass(b, st(-12), t + 1.0, 1.05, 0.06);
      },
    },
    horn: {
      len: () => 0.85,
      play(b, t, P) {
        const L = 0.72;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1100;
        bp.Q.value = 0.9;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2600;
        const trem = ctx.createGain();
        trem.gain.value = 0.72;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 23;
        const lg = ctx.createGain();
        lg.gain.value = 0.28;
        lfo.connect(lg);
        lg.connect(trem.gain);
        bp.connect(lp);
        lp.connect(trem);
        trem.connect(b);
        lfo._t = t;
        track(lfo, b, t + L + 0.05);
        for (const det of [-10, 10]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.detune.value = det;
          o.frequency.setValueAtTime(250 * P, t);
          o.frequency.linearRampToValueAtTime(315 * P, t + 0.06);
          o.frequency.setValueAtTime(315 * P, t + L * 0.65);
          o.frequency.linearRampToValueAtTime(265 * P, t + L);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.3, t + 0.025);
          g.gain.setValueAtTime(0.3, t + L * 0.7);
          g.gain.linearRampToValueAtTime(0, t + L);
          o.connect(g);
          g.connect(bp);
          o._t = t;
          track(o, b, t + L + 0.02);
        }
      },
    },
  };

  function length(name, o = {}) {
    const d = defs[name];
    return d ? d.len(o) : 0;
  }

  function play(name, o = {}) {
    const d = defs[name];
    if (!d) return 0;
    try {
      const now = ctx.currentTime;
      const t = now + 0.006 + clamp(num(o.delay, 0), 0, 10);
      // Ikke den samme lyd oven i sig selv
      const gap = MIN_GAP[name] || DEFAULT_GAP;
      if (lastAt[name] != null && t - lastAt[name] < gap) return 0;
      // Polyfoni
      for (let i = voices.length - 1; i >= 0; i--) if (voices[i] <= now) voices.splice(i, 1);
      if (voices.length >= MAX_VOICES) return 0;
      lastAt[name] = t;
      const vol = clamp(num(o.volume, 1), 0, 1);
      if (vol <= 0) return 0;
      const P = clamp(num(o.pitch, 1), 0.25, 4);
      const bus = ctx.createGain();
      bus.gain.value = vol;
      bus._n = 0;
      bus.connect(master);
      d.play(bus, t, P, o);
      const len = d.len(o);
      voices.push(t + len);
      return len;
    } catch (e) {
      return 0;
    }
  }

  function setVolume(v) {
    const g = clamp(num(v, 0.8), 0, 1);
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(g, ctx.currentTime, 0.03);
    } catch (e) {
      master.gain.value = g;
    }
  }

  return { play, length, setVolume, names: SOUND_NAMES.slice(), output: out, context: ctx };
}

// --- den fælles lydmotor til siden ---------------------------------------------
function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch (e) {
    return {};
  }
}
function writePrefs(patch) {
  try {
    const p = readPrefs();
    Object.assign(p, patch);
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch (e) { /* privat tilstand o.l. — ignorér */ }
}

function createSoundManager() {
  const prefs = readPrefs();
  let muted = prefs.muted === true;
  let volume = clamp(num(prefs.volume, 0.8), 0, 1);
  let ctx = null;
  let engine = null;
  let visHooked = false;

  function resume() {
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
      try { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* */ }
    }
  }

  return {
    get muted() { return muted; },
    get volume() { return volume; },
    get unlocked() { return !!ctx && ctx.state === 'running'; },
    get context() { return ctx; },
    names: SOUND_NAMES.slice(),

    unlock() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          ctx = new AC({ latencyHint: 'interactive' });
          engine = createSoundEngine(ctx, { volume });
        }
        resume();
        // iOS: en lille stille lyd i selve gestussen åbner for lyd.
        const b = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start(0);
        if (!visHooked && typeof document !== 'undefined') {
          visHooked = true;
          document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
        }
      } catch (e) { /* uden lyd, så */ }
    },

    play(name, o) {
      if (muted || !engine || !ctx) return 0;
      if (ctx.state !== 'running') { resume(); return 0; }
      return engine.play(name, o || {});
    },

    setMuted(b) {
      muted = !!b;
      writePrefs({ muted });
    },

    setVolume(v) {
      volume = clamp(num(v, 0.8), 0, 1);
      if (engine) engine.setVolume(volume);
      writePrefs({ volume });
    },
  };
}

export const sound = createSoundManager();
