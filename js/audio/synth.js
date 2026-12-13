import { detuneNow, trackDetune, applyBend, bendParam, disposeBend } from './bend.js';
// Subtractive synthesizer used by the Phase 1 instrument presets.
// Polyphonic, or monophonic with glide for mono presets.

const MAX_VOICES = 32;

export function midiToFreq(p) {
  return 440 * Math.pow(2, (p - 69) / 12);
}

// ---- shared building blocks ----
const pulseCache = new WeakMap();
/** Pulse wave with a given duty cycle (0.5 = square, 0.25 / 0.125 = the thinner NES-style tones). */
function pulseWave(ctx, duty) {
  let m = pulseCache.get(ctx);
  if (!m) { m = new Map(); pulseCache.set(ctx, m); }
  if (!m.has(duty)) {
    const n = 64;
    const re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) { re[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty); im[k] = 0; }
    // cosine terms give a pulse; shift phase so it starts at 0
    m.set(duty, ctx.createPeriodicWave(im, re));
  }
  return m.get(duty);
}
const noiseCache = new WeakMap();
function noiseBuf(ctx) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}
const curveCache = new Map();
function driveCurve(amount) {
  if (!curveCache.has(amount)) {
    const n = 2048, c = new Float32Array(n), k = amount * 8;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * (1 + k)) / Math.tanh(1 + k); }
    curveCache.set(amount, c);
  }
  return curveCache.get(amount);
}

export class Synth {
  constructor(ctx, preset, output) {
    this.ctx = ctx;
    this.preset = preset;
    this.dest = output;
    this.output = ctx.createGain(); // voices → (drive) → track
    this.wireOutput();
    this.voices = [];
    this.lastFreq = null;
    this.sustain = false;
    this.sustained = new Set(); // voices waiting for pedal up
  }

  get ready() { return true; }

  setPreset(pr) {
    const driveChanged = (pr.drive || 0) !== (this.preset.drive || 0);
    this.preset = pr;
    if (driveChanged) this.wireOutput();
  }

  /** Optional saturation after the voices (Wurlitzer bark, dirty basses). */
  wireOutput() {
    try { this.output.disconnect(); this.shaper?.disconnect(); } catch { /* ignore */ }
    const d = this.preset.drive || 0;
    if (d > 0) {
      this.shaper = this.ctx.createWaveShaper();
      this.shaper.curve = driveCurve(d);
      this.shaper.oversample = '2x';
      const comp = this.ctx.createGain();
      comp.gain.value = 1 / (1 + d * 0.8); // keep the level about the same
      this.output.connect(this.shaper).connect(comp).connect(this.dest);
    } else {
      this.shaper = null;
      this.output.connect(this.dest);
    }
  }

  setBend(cents, time) { applyBend(this, cents, time); }

  get bendParam() { return bendParam(this); }

  noteOn(pitch, velocity = 100, time = this.ctx.currentTime) {
    const ctx = this.ctx;
    const pr = this.preset;
    const t = Math.max(time, ctx.currentTime);
    const freq = midiToFreq(pitch);

    if (pr.mono) {
      // retrigger: quickly fade out any voice still sounding
      for (const v of this.voices) if (!v.releasedAt || v.releasedAt > t) this.release(v, t, 0.015);
    } else if (this.voices.length >= MAX_VOICES) {
      this.kill(this.voices[0]);
    }

    const vel = Math.max(0.05, velocity / 127);
    const peak = pr.gain * (0.25 + 0.75 * vel * vel);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + pr.amp.attack);
    amp.gain.setTargetAtTime(peak * pr.amp.sustain, t + pr.amp.attack, Math.max(0.005, pr.amp.decay / 3));

    const filter = ctx.createBiquadFilter();
    filter.type = pr.filter.type;
    filter.Q.value = pr.filter.q;
    // key tracking: higher notes open the filter (keeps bright patches even across the keyboard)
    const base = pr.filter.cutoff * Math.pow(2, ((pitch - 60) / 12) * (pr.filter.keyTrack || 0));
    const envAmt = pr.filter.envAmount * (0.4 + 0.6 * vel);
    const fe = pr.filterEnv;
    filter.frequency.setValueAtTime(Math.min(20000, base), t);
    if (envAmt > 0) {
      filter.frequency.linearRampToValueAtTime(Math.min(18000, base + envAmt), t + fe.attack);
      filter.frequency.setTargetAtTime(Math.min(18000, base + envAmt * fe.sustain), t + fe.attack, Math.max(0.005, fe.decay / 3));
    }
    const extras = []; // LFOs and FM modulators, stopped with the voice

    // tremolo (electric pianos): amplitude wobble after the filter
    let post = filter;
    if (pr.tremolo) {
      const trem = ctx.createGain();
      trem.gain.value = 1 - pr.tremolo.depth / 2;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = pr.tremolo.rate;
      const lg = ctx.createGain();
      lg.gain.value = pr.tremolo.depth / 2;
      lfo.connect(lg).connect(trem.gain);
      lfo.start(t);
      extras.push(lfo);
      filter.connect(trem);
      post = trem;
    }
    // filter LFO (wobble bass)
    if (pr.filterLfo) {
      const lfo = ctx.createOscillator();
      lfo.type = pr.filterLfo.shape || 'sine';
      lfo.frequency.value = pr.filterLfo.rate;
      const lg = ctx.createGain();
      lg.gain.value = pr.filterLfo.depth;
      lfo.connect(lg).connect(filter.frequency);
      lfo.start(t);
      extras.push(lfo);
    }
    post.connect(amp);
    amp.connect(this.output);

    const glideFrom = pr.mono && this.lastFreq && pr.glide ? this.lastFreq : null;
    const pe = pr.pitchEnv; // { semis, time }: start off-pitch and fall/rise into the note (808 boom, plucks, toy pianos)
    const oscs = [];
    for (const o of pr.osc) {
      const mult = Math.pow(2, o.octave || 0);
      const g = ctx.createGain();
      // velocity can brighten individual layers (e.g. the tine "bark" of an electric piano)
      g.gain.value = o.gain * (o.velGain ? Math.pow(vel, o.velGain) : 1);
      if (o.decay) { // a layer that fades on its own (hammer click, attack transient)
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.setTargetAtTime(g.gain.value * (o.sustain || 0), t, o.decay / 3);
      }
      if (o.type === 'noise') {
        const n = ctx.createBufferSource();
        n.buffer = noiseBuf(ctx);
        n.loop = true;
        n.connect(g).connect(filter);
        n.start(t, Math.random());
        extras.push(n);
        continue;
      }
      const osc = ctx.createOscillator();
      if (o.type === 'pulse25' || o.type === 'pulse12') osc.setPeriodicWave(pulseWave(ctx, o.type === 'pulse25' ? 0.25 : 0.125));
      else osc.type = o.type;
      const target = freq * mult * (o.ratio || 1);
      if (glideFrom) {
        osc.frequency.setValueAtTime(glideFrom * mult * (o.ratio || 1), t);
        osc.frequency.exponentialRampToValueAtTime(target, t + pr.glide);
      } else if (pe && !o.noPitchEnv) {
        osc.frequency.setValueAtTime(target * Math.pow(2, pe.semis / 12), t);
        osc.frequency.exponentialRampToValueAtTime(target, t + pe.time);
      } else {
        osc.frequency.setValueAtTime(target, t);
      }
      osc.detune.value = (o.detune || 0) + detuneNow(this);
      // FM: a sine modulator wobbles this oscillator's frequency — the sound of DX7 pianos and bells
      if (o.fm) {
        const mod = ctx.createOscillator();
        mod.frequency.value = target * o.fm.ratio;
        const depth = o.fm.index * target * o.fm.ratio * (o.fm.velIndex ? 0.4 + 0.6 * Math.pow(vel, o.fm.velIndex) : 1);
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(depth, t);
        if (o.fm.decay) mg.gain.setTargetAtTime(depth * (o.fm.sustain || 0), t, o.fm.decay / 3);
        mod.connect(mg).connect(osc.frequency);
        mod.start(t);
        extras.push(mod);
      }
      osc.connect(g).connect(filter);
      osc.start(t);
      oscs.push(osc);
    }
    // vibrato: delayed pitch wobble (lead synths, lo-fi tape wow)
    if (pr.vibrato && oscs.length) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = pr.vibrato.rate;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(pr.vibrato.depth, t + (pr.vibrato.delay || 0) + 0.05);
      lfo.connect(lg);
      for (const osc of oscs) lg.connect(osc.detune);
      lfo.start(t);
      extras.push(lfo);
    }

    this.lastFreq = freq;
    const voice = { pitch, start: t, amp, filter, oscs: [...oscs, ...extras], releasedAt: null };
    trackDetune(this, voice, oscs.map((osc) => ({ param: osc.detune })), oscs[0]);
    voice.oscs[0].onended = () => this.cleanup(voice);
    this.voices.push(voice);
    return voice;
  }

  noteOff(pitch, time = this.ctx.currentTime, live = false) {
    for (const v of this.voices) {
      if (v.pitch !== pitch || v.releasedAt) continue;
      if (v.start > time) continue; // scheduled later than this off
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

  release(v, time, releaseOverride) {
    const t = Math.max(time, this.ctx.currentTime, v.start + 0.003);
    const r = releaseOverride ?? this.preset.amp.release;
    v.releasedAt = t;
    const g = v.amp.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else { g.cancelScheduledValues(t); }
    g.setTargetAtTime(0, t, Math.max(0.003, r / 4));
    const fr = v.filter.frequency;
    if (this.preset.filter.envAmount > 0) {
      if (fr.cancelAndHoldAtTime) fr.cancelAndHoldAtTime(t);
      fr.setTargetAtTime(this.preset.filter.cutoff, t, Math.max(0.003, this.preset.filterEnv.release / 4));
    }
    const stopAt = t + r * 1.6 + 0.05;
    for (const o of v.oscs) { try { o.stop(stopAt); } catch { /* already stopped */ } }
  }

  kill(v) {
    const now = this.ctx.currentTime;
    try {
      v.amp.gain.cancelScheduledValues(0);
      v.amp.gain.setValueAtTime(v.amp.gain.value, now);
      v.amp.gain.linearRampToValueAtTime(0, now + 0.01);
      for (const o of v.oscs) o.stop(now + 0.02);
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

  /** Stop everything immediately (transport stop / panic). */
  allNotesOff() {
    for (const v of [...this.voices]) this.kill(v);
    this.sustained.clear();
    this.lastFreq = null;
  }

  dispose() {
    this.allNotesOff();
    setTimeout(() => disposeBend(this), 3000);
  }
}
