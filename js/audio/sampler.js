import { detuneNow, trackDetune, applyBend, bendParam, disposeBend } from './bend.js';
// Sample-based instrument: plays the nearest recorded note, re-pitched to the requested note.
// Samples load on demand and are shared between tracks using the same instrument.

let indexPromise = null;
const bufferCache = new Map(); // sampleSet -> Promise<Map<midi, AudioBuffer>>

function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch('samples/index.json').then((r) => {
      if (!r.ok) throw new Error('Sample index missing');
      return r.json();
    }).catch((e) => { indexPromise = null; throw e; });
  }
  return indexPromise;
}

export function loadSampleSet(ctx, set) {
  if (!bufferCache.has(set)) {
    const p = (async () => {
      const index = await loadIndex();
      const notes = index[set];
      if (!notes) throw new Error(`Unknown sample set ${set}`);
      const map = new Map();
      await Promise.all(notes.map(async (n) => {
        const res = await fetch(`samples/${set}/${n}.mp3`);
        if (!res.ok) throw new Error(`Missing sample ${set}/${n}`);
        map.set(n, await ctx.decodeAudioData(await res.arrayBuffer()));
      }));
      return map;
    })();
    p.catch(() => bufferCache.delete(set));
    bufferCache.set(set, p);
  }
  return bufferCache.get(set);
}

const MAX_VOICES = 48;

// ---- lo-fi helpers ----
const crushCache = new Map();
function crushCurve(bits) {
  if (!crushCache.has(bits)) {
    const n = 4096, c = new Float32Array(n), steps = Math.pow(2, bits - 1);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.round(x * steps) / steps; }
    crushCache.set(bits, c);
  }
  return crushCache.get(bits);
}
const tapeCache = new Map();
function tapeCurve(drive) {
  if (!tapeCache.has(drive)) {
    const n = 2048, c = new Float32Array(n), k = 1 + drive * 4;
    // soft, slightly lopsided saturation, like tape
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = (Math.tanh(k * x + 0.08 * drive) - Math.tanh(0.08 * drive)) / Math.tanh(k); }
    tapeCache.set(drive, c);
  }
  return tapeCache.get(drive);
}
const crackleCache = new WeakMap();
function crackleBuf(ctx) {
  let b = crackleCache.get(ctx);
  if (!b) {
    const sr = ctx.sampleRate, len = sr * 4;
    b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let hiss = 0;
    for (let i = 0; i < len; i++) { hiss = 0.92 * hiss + 0.08 * (Math.random() * 2 - 1); d[i] = hiss * 0.12; }
    // sparse pops and ticks
    for (let k = 0; k < 90; k++) {
      const at = Math.floor(Math.random() * (len - 200));
      const amp = (Math.random() < 0.15 ? 0.9 : 0.35) * (Math.random() < 0.5 ? -1 : 1);
      const w = 2 + Math.floor(Math.random() * 20);
      for (let j = 0; j < w * 4; j++) d[at + j] += amp * Math.exp(-j / w) * (j % 2 ? -0.6 : 1);
    }
    crackleCache.set(ctx, b);
  }
  return b;
}

export class Sampler {
  constructor(ctx, preset, output) {
    this.ctx = ctx;
    this.preset = preset;
    this.dest = output;
    this.output = ctx.createGain(); // voices → (lo-fi tape chain) → track
    this.wireOutput();
    this.voices = [];
    this.buffers = null;
    this.sustain = false;
    this.sustained = new Set();
    this.loading = loadSampleSet(ctx, preset.sample).then((m) => { this.buffers = m; this.sortedKeys = [...m.keys()].sort((a, b) => a - b); return m; });
    this.loading.catch((e) => console.warn(e));
  }

  get ready() { return !!this.buffers; }

  setPreset(pr) {
    const changed = JSON.stringify(pr.lofi || null) !== JSON.stringify(this.preset.lofi || null);
    this.preset = pr;
    if (changed) this.wireOutput();
  }

  /**
   * Lo-fi output: bit-crushed, tape-saturated, band-limited like a sample pulled off an old cassette,
   * with a gentle "pump" so held chords breathe.
   */
  wireOutput() {
    try { this.output.disconnect(); } catch { /* ignore */ }
    for (const n of this.chain || []) { try { n.disconnect(); if (n.stop) n.stop(); } catch { /* ignore */ } }
    this.chain = [];
    const lf = this.preset.lofi;
    if (!lf) { this.output.connect(this.dest); return; }
    const ctx = this.ctx;
    const crush = ctx.createWaveShaper();
    crush.curve = crushCurve(lf.bits || 10);
    const sat = ctx.createWaveShaper();
    sat.curve = tapeCurve(lf.drive || 0.4);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = lf.lowCut || 110; hp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = lf.highCut || 4200; lp.Q.value = 0.9;
    const tone = ctx.createBiquadFilter(); tone.type = 'peaking'; tone.frequency.value = 900; tone.Q.value = 0.8; tone.gain.value = 3; // boxy mid bump
    const out = ctx.createGain(); out.gain.value = lf.level || 1;
    this.output.connect(crush).connect(sat).connect(hp).connect(tone).connect(lp).connect(out).connect(this.dest);
    this.chain = [crush, sat, hp, tone, lp, out];
  }

  get bendParam() { return bendParam(this); }

  setBend(cents, time) { applyBend(this, cents, time); }

  pick(pitch) {
    // sample notes are shifted by the preset's transpose (e.g. bass clarinet = clarinet an octave down)
    const tr = this.preset.transpose || 0;
    let best = this.sortedKeys[0];
    let bestDist = Infinity;
    for (const k of this.sortedKeys) {
      const d = Math.abs(pitch - (k + tr));
      // prefer pitching a sample down rather than up (sounds more natural)
      const score = d + (pitch < k + tr ? -0.1 : 0);
      if (score < bestDist) { bestDist = score; best = k; }
    }
    return { key: best, semis: pitch - (best + tr) };
  }

  noteOn(pitch, velocity = 100, time = this.ctx.currentTime) {
    if (!this.buffers) return null;
    const ctx = this.ctx;
    const pr = this.preset;
    const t = Math.max(time, ctx.currentTime);
    const played = pitch + (pr.tune || 0);
    if (this.voices.length >= MAX_VOICES) this.kill(this.voices[0]);
    const { key, semis } = this.pick(played);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get(key);
    src.playbackRate.value = Math.pow(2, semis / 12);
    src.detune.value = detuneNow(this);

    const vel = Math.max(0.03, velocity / 127);
    const sens = pr.velSens ?? 0.8;
    const level = (1 - sens) + sens * Math.pow(vel, 1.6);
    const peak = pr.gain * level;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = pr.q;
    // softer notes are a little darker, like real instruments
    filter.frequency.value = Math.min(20000, pr.cutoff * (0.45 + 0.55 * Math.pow(vel, 0.7 * sens + 0.01)));

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + Math.max(0.002, pr.attack));
    src.connect(filter).connect(amp).connect(this.output);
    src.start(t, pr.startOffset || 0);
    const extra = [];
    const detunes = [{ param: src.detune }];
    // honky-tonk: a second copy of the note, slightly out of tune with the first
    if (pr.unison) {
      const s2 = ctx.createBufferSource();
      s2.buffer = src.buffer;
      s2.playbackRate.value = src.playbackRate.value;
      s2.detune.value = detuneNow(this) + pr.unison;
      src.detune.value -= pr.unison * 0.3;
      const g2 = ctx.createGain();
      g2.gain.value = 0.8;
      s2.connect(g2).connect(filter);
      s2.start(t, pr.startOffset || 0);
      extra.push(s2);
      detunes.push({ param: s2.detune });
    }
    const lf = pr.lofi;
    if (lf) {
      // an old, slightly out-of-tune piano: every note lands a few cents off
      const off = (Math.random() * 2 - 1) * (lf.drift || 0);
      for (const d of detunes) d.param.value += off;
      // tape flutter: a faster, shallow wobble on top of the slow wow
      if (lf.flutter) {
        const fl = ctx.createOscillator();
        fl.frequency.value = lf.flutter.rate * (0.9 + Math.random() * 0.2);
        const fg = ctx.createGain(); fg.gain.value = lf.flutter.depth;
        fl.connect(fg);
        for (const d of detunes) fg.connect(d.param);
        fl.start(t);
        extra.push(fl);
      }
      // vinyl crackle and tape hiss that rise and fall with the note
      if (lf.crackle) {
        const cr = ctx.createBufferSource();
        cr.buffer = crackleBuf(ctx);
        cr.loop = true;
        const cg = ctx.createGain(); cg.gain.value = lf.crackle / Math.max(0.05, peak);
        cr.connect(cg).connect(amp);
        cr.start(t, Math.random() * 3);
        extra.push(cr);
      }
    }
    // lo-fi tape wow: slow pitch wobble
    if (pr.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = pr.vibrato.rate * (0.85 + Math.random() * 0.3);
      const lg = ctx.createGain();
      lg.gain.value = pr.vibrato.depth;
      lfo.connect(lg);
      for (const d of detunes) lg.connect(d.param);
      lfo.start(t);
      extra.push(lfo);
    }
    const voice = { pitch, start: t, src, amp, extra, releasedAt: null };
    trackDetune(this, voice, detunes, src);
    src.onended = () => this.cleanup(voice);
    this.voices.push(voice);
    return voice;
  }

  noteOff(pitch, time = this.ctx.currentTime, live = false) {
    for (const v of this.voices) {
      if (v.pitch !== pitch || v.releasedAt || v.start > time) continue;
      if (live && this.sustain) { this.sustained.add(v); continue; }
      this.release(v, time);
    }
  }

  setSustain(on) {
    this.sustain = on;
    if (!on) {
      const now = this.ctx.currentTime;
      for (const v of this.sustained) if (!v.releasedAt) this.release(v, now);
      this.sustained.clear();
    }
  }

  release(v, time) {
    const t = Math.max(time, this.ctx.currentTime, v.start + 0.003);
    const r = this.preset.release;
    v.releasedAt = t;
    const g = v.amp.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, Math.max(0.004, r / 4));
    try { v.src.stop(t + r * 1.6 + 0.05); for (const x of v.extra || []) x.stop(t + r * 1.6 + 0.05); } catch { /* ignore */ }
  }

  kill(v) {
    const now = this.ctx.currentTime;
    try {
      v.amp.gain.cancelScheduledValues(0);
      v.amp.gain.setValueAtTime(v.amp.gain.value, now);
      v.amp.gain.linearRampToValueAtTime(0, now + 0.01);
      v.src.stop(now + 0.02);
      for (const x of v.extra || []) x.stop(now + 0.02);
    } catch { /* ignore */ }
    v.releasedAt = v.releasedAt || now;
    this.cleanup(v);
  }

  cleanup(v) {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    this.sustained.delete(v);
    setTimeout(() => { try { v.amp.disconnect(); } catch { /* ignore */ } }, 100);
  }

  allNotesOff() {
    for (const v of [...this.voices]) this.kill(v);
    this.sustained.clear();
  }

  dispose() { this.allNotesOff(); setTimeout(() => disposeBend(this), 3000); }
}
