// Layered instrument: several sampled/synth layers played together as one sound, through an optional
// vintage-sampler grit stage. Used for the 80s orchestra hit (strings + brass + a timpani thump, cut short).
import { Sampler } from './sampler.js';
import { Synth } from './synth.js';
import { FxSynth } from './fxsynth.js';
import { getPreset } from './presets.js';

/** Make the right instrument for a preset. */
export function createInstrument(ctx, pr, out) {
  if (pr.kind === 'sample') return new Sampler(ctx, pr, out);
  if (pr.kind === 'fx') return new FxSynth(ctx, pr, out);
  if (pr.kind === 'layer') return new LayerInstrument(ctx, pr, out);
  return new Synth(ctx, pr, out);
}

const crushCache = new Map();
function crushCurve(bits) {
  if (!crushCache.has(bits)) {
    const n = 4096, c = new Float32Array(n), steps = Math.pow(2, bits - 1);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.round(Math.tanh(x * 1.3) / Math.tanh(1.3) * steps) / steps; }
    crushCache.set(bits, c);
  }
  return crushCache.get(bits);
}

export class LayerInstrument {
  constructor(ctx, preset, output) {
    this.ctx = ctx;
    this.dest = output;
    this.bus = ctx.createGain();
    // vintage sampler character: band-limited, bit-reduced, a little hot
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.7;
    this.hp = ctx.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 45;
    this.crush = ctx.createWaveShaper();
    this.out = ctx.createGain();
    this.bus.connect(this.crush).connect(this.hp).connect(this.tone).connect(this.out).connect(output);
    this._tuning = null;
    this.build(preset);
  }

  build(pr) {
    for (const c of this.children || []) c.inst.dispose?.();
    this.preset = pr;
    this.layerKey = JSON.stringify(pr.layers);
    this.children = pr.layers.map((l) => {
      const g = this.ctx.createGain();
      g.gain.value = l.gain ?? 1;
      g.connect(this.bus);
      const base = l.preset ? getPreset(l.preset) : l.synth;
      const inst = createInstrument(this.ctx, { ...JSON.parse(JSON.stringify(base)), ...(l.opts || {}) }, g);
      inst.tuning = this._tuning;
      return { l, inst, g };
    });
    this.loading = Promise.all(this.children.map((c) => c.inst.loading).filter(Boolean));
    this.apply();
  }

  apply() {
    const pr = this.preset;
    this.tone.frequency.value = pr.cutoff || 18000;
    this.crush.curve = pr.bits ? crushCurve(pr.bits) : null;
    this.out.gain.value = pr.gain ?? 1;
  }

  get ready() { return this.children.every((c) => c.inst.ready !== false); }
  set tuning(t) { this._tuning = t; for (const c of this.children || []) c.inst.tuning = t; }
  get tuning() { return this._tuning; }
  get bendParam() { return this.children[0]?.inst.bendParam; }

  setPreset(pr) {
    if (JSON.stringify(pr.layers) !== this.layerKey) { this.build(pr); return; }
    this.preset = pr;
    this.apply();
  }

  noteOn(pitch, vel = 100, time = this.ctx.currentTime) {
    const hit = this.preset.hit; // staccato: every note is cut to this length, however long it's held
    for (const { l, inst } of this.children) {
      const p = pitch + (l.transpose || 0);
      inst.noteOn(p, Math.min(127, vel * (l.velScale ?? 1)), time);
      if (hit) inst.noteOff(p, time + hit * (l.lenScale ?? 1));
    }
  }

  noteOff(pitch, time, live) {
    if (this.preset.hit) return;
    for (const { l, inst } of this.children) inst.noteOff(pitch + (l.transpose || 0), time, live);
  }

  setSustain(on) { if (!this.preset.hit) for (const c of this.children) c.inst.setSustain?.(on); }
  setBend(cents, time) { for (const c of this.children) c.inst.setBend?.(cents, time); }
  allNotesOff() { for (const c of this.children) c.inst.allNotesOff?.(); }
  dispose() { for (const c of this.children) c.inst.dispose?.(); }
}
