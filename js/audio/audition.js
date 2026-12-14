import { createInstrument } from './layer.js';
import { FxSynth } from './fxsynth.js';
// Audition: play a short phrase on an instrument or kit before adding it (▶ buttons).
import { Synth } from './synth.js';
import { Sampler, loadSampleSet } from './sampler.js';
import { DrumKit, getKit } from './drums.js';
import { getPreset } from './presets.js';

let current = null; // { inst, out, timer }

export function stopAudition() {
  if (!current) return;
  const { inst, out, timer } = current;
  clearTimeout(timer);
  try { inst.allNotesOff?.(); } catch { /* ignore */ }
  const ctx = out.context;
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  setTimeout(() => { try { out.disconnect(); inst.dispose?.(); } catch { /* ignore */ } }, 400);
  current = null;
}

async function sampleRange(ctx, set) {
  try {
    const m = await loadSampleSet(ctx, set);
    const keys = [...m.keys()];
    return [Math.min(...keys), Math.max(...keys)];
  } catch { return null; }
}

/**
 * @param engine  the app Engine (for its AudioContext and master bus)
 * @param what    { type: 'instrument', preset } | { type: 'drums', kit }
 * @returns       seconds the phrase lasts
 */
export async function audition(engine, what) {
  engine.ensureContext();
  stopAudition();
  const ctx = engine.ctx;
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(engine.master);
  const token = {};
  current = { inst: null, out, timer: 0, token };

  if (what.type === 'drums') {
    const track = { drums: { kit: what.kit, pads: {} } };
    const inst = new DrumKit(ctx, track, out);
    current.inst = inst;
    if (inst.loading) await inst.loading.catch(() => null);
    if (current?.token !== token) return 0;
    return playBeat(ctx, inst, getKit(what.kit), token);
  }

  const pr = getPreset(what.preset);
  const inst = createInstrument(ctx, pr, out);
  current.inst = inst;
  if (pr.kind === 'layer') {
    await inst.loading.catch(() => null);
    if (current?.token !== token) return 0;
    // a classic hit pattern: stab, stab, rest, higher stab
    const t0 = ctx.currentTime + 0.05;
    [[60, 0], [60, 0.3], [63, 0.9], [67, 1.5]].forEach(([n, at]) => { inst.noteOn(n, 115, t0 + at); inst.noteOff(n, t0 + at + 0.2); });
    return finish(ctx, t0 + 2.6, token);
  }
  if (pr.kind === 'fx') {
    const keys = pr.fx === 'rain' ? [[61, 0, 2.2], [65, 1.6, 0]] : pr.fx === 'lofi' ? [[60, 0, 3.6], [62, 0.2, 2.6], [69, 1.2, 0], [64, 2.4, 0]] : pr.fx === 'dj' ? [[61, 0, 0], [64, 1.1, 0], [60, 2.4, 0]] : [[60, 0, 0], [62, 0.9, 0], [67, 2.6, 0]];
    const t0 = ctx.currentTime + 0.05;
    for (const [k, at, hold] of keys) { inst.noteOn(k, 100, t0 + at); if (hold) inst.noteOff(k, t0 + at + hold); }
    return finish(ctx, t0 + 5, token);
  }
  let range = null;
  if (pr.kind === 'sample') {
    await inst.loading?.catch(() => null);
    if (current?.token !== token) return 0;
    const r = await sampleRange(ctx, pr.sample);
    if (r) range = [r[0] - (pr.transpose || 0), r[1] - (pr.transpose || 0)];
  }
  const role = roleOf(pr);
  const root = rootFor(role, range);
  return playPhrase(ctx, inst, PHRASES[role], root, token);
}

/**
 * What kind of part an instrument usually plays, so its preview sounds like it:
 * bass lines for basses, single-note melodies for horns/winds/leads, held chords for pads,
 * arpeggios and chords for keys and plucked things.
 */
export function roleOf(pr) {
  const id = pr.id, cat = pr.category;
  if (/chip-noise/.test(id)) return 'noise';
  if (/chip-(square|pulse)|arp-synth/.test(id)) return 'arp';
  if (/contrabass|tuba|bassoon|bass-clarinet/.test(id)) return 'lowMelody';
  if (cat === 'Bass' || /bass|808|reese/.test(id)) return 'bass';
  if (cat === 'Lead' || pr.mono || /lead/.test(id)) return 'lead';
  if (cat === 'Pad' || /pad|string-section|organ|harmonium|supersaw|juno|brass(?!-hit)|prophet/.test(id)) return 'pad';
  if (cat === 'Woodwinds' || cat === 'Brass' || /violin|cello|flute|trumpet|horn|trombone|sax|oboe|clarinet|harmonica/.test(id)) return /cello|trombone|bass-clarinet/.test(id) ? 'lowMelody' : 'melody';
  if (/pizzicato|harp|guitar|pluck|bell|toy|xylophone|marimba|vibraphone|glock|mallet/.test(id) || cat === 'Mallets' || cat === 'Guitar & Plucked') return 'pluck';
  return 'keys'; // pianos, electric pianos, harpsichord, synth keys
}

// [semitones from root, start beat, length in beats, velocity]
const PHRASES = {
  bass: { bpm: 96, notes: [[0, 0, 0.45, 110], [0, 0.75, 0.2, 90], [12, 1, 0.2, 100], [10, 1.5, 0.4, 96], [7, 2, 0.45, 104], [5, 2.5, 0.4, 96], [3, 3, 0.35, 92], [0, 3.5, 1.2, 110]] },
  lead: { bpm: 100, notes: [[0, 0, 0.45, 100], [3, 0.5, 0.45, 96], [5, 1, 0.45, 100], [7, 1.5, 1, 110], [10, 2.5, 0.45, 100], [7, 3, 0.45, 96], [5, 3.5, 0.45, 96], [7, 4, 1.6, 108]] },
  melody: { bpm: 84, notes: [[0, 0, 0.9, 90], [2, 1, 0.45, 86], [4, 1.5, 0.45, 90], [5, 2, 0.9, 94], [7, 3, 1.4, 100], [4, 4.5, 0.45, 88], [2, 5, 0.45, 86], [0, 5.5, 1.8, 92]] },
  lowMelody: { bpm: 80, notes: [[0, 0, 0.9, 96], [7, 1, 0.9, 92], [5, 2, 0.45, 90], [4, 2.5, 0.45, 88], [2, 3, 0.9, 92], [0, 4, 1.8, 96]] },
  pad: { bpm: 70, notes: [[0, 0, 2.6, 80], [4, 0, 2.6, 76], [7, 0, 2.6, 76], [11, 0, 2.6, 70], [-3, 2.75, 2.6, 80], [0, 2.75, 2.6, 76], [4, 2.75, 2.6, 76], [7, 2.75, 2.6, 70]] },
  keys: { bpm: 92, notes: [[0, 0, 0.5, 90], [7, 0.5, 0.5, 80], [12, 1, 0.5, 86], [16, 1.5, 0.5, 84], [-12, 2, 2, 96], [4, 2.02, 2, 84], [7, 2.04, 2, 84], [11, 2.06, 2, 80], [14, 2.08, 2, 82]] },
  pluck: { bpm: 104, notes: [[0, 0, 0.4, 96], [4, 0.5, 0.4, 88], [7, 1, 0.4, 92], [12, 1.5, 0.4, 96], [7, 2, 0.4, 88], [4, 2.5, 0.4, 86], [0, 3, 1.4, 96], [4, 3.03, 1.4, 86], [7, 3.06, 1.4, 86]] },
  arp: { bpm: 120, notes: [0, 4, 7, 12, 16, 12, 7, 4, 0, 4, 7, 12, 19, 16, 12, 7].map((iv, i) => [iv, i * 0.25, 0.22, 96]) },
  noise: { bpm: 120, notes: [[0, 0, 0.2, 110], [12, 0.5, 0.2, 90], [0, 1, 0.2, 110], [12, 1.5, 0.2, 90], [-12, 2, 0.4, 120]] },
};

/** A root note in the instrument's comfortable register. */
function rootFor(role, range) {
  const want = { bass: 33, lowMelody: 43, lead: 62, melody: 62, pad: 55, keys: 60, pluck: 57, arp: 60, noise: 60 }[role];
  if (!range) return want;
  const span = { bass: 12, lowMelody: 7, lead: 10, melody: 7, pad: 11, keys: 16, pluck: 12, arp: 19, noise: 12 }[role];
  // keep the whole phrase inside the recorded notes
  const lo = range[0] + 2, hi = range[1] - span - 1;
  if (hi < lo) return Math.round((range[0] + range[1]) / 2 - span / 2);
  return Math.max(lo, Math.min(hi, want));
}

function playPhrase(ctx, inst, phrase, root, token) {
  const t0 = ctx.currentTime + 0.05;
  const beat = 60 / phrase.bpm;
  let end = t0;
  for (const [iv, at, len, vel] of phrase.notes) {
    const n = root + iv;
    const on = t0 + at * beat;
    inst.noteOn(n, vel, on);
    inst.noteOff(n, on + len * beat);
    end = Math.max(end, on + len * beat);
  }
  return finish(ctx, end + 1.2, token);
}

function playBeat(ctx, kit, kitDef, token) {
  const has = (n) => kitDef.pads.some((p) => p.note === n);
  const pick = (...ns) => ns.find(has);
  const bpm = 100;
  const sx = 60 / bpm / 4; // 16th note
  const t0 = ctx.currentTime + 0.05;
  const kick = pick(36, 35, 64, 41);
  const snare = pick(38, 40, 39, 37, 62, 63);
  const hat = pick(42, 44, 70, 82, 54, 75);
  const open = pick(46);
  const rows = [
    [kick, 'x-----x-x-------x-----x-x-------'],
    [snare, '----x-------x-------x-------x---'],
    [hat, 'x-x-x-x-x-x-x-x-x-x-x-x-x-x-x---'],
    [open, '------------------------------x-'],
  ];
  for (const [note, pat] of rows) {
    if (note == null) continue;
    [...pat].forEach((c, i) => { if (c === 'x') kit.noteOn(note, i % 4 === 0 ? 112 : 90, t0 + i * sx); });
  }
  // latin kit: no kick/snare — let its pads take turns
  if (kick == null && snare == null) {
    kitDef.pads.forEach((p, i) => kit.noteOn(p.note, 100, t0 + i * sx * 2));
  }
  return finish(ctx, t0 + 32 * sx + 1.0, token);
}

function finish(ctx, endTime, token) {
  const secs = endTime - ctx.currentTime;
  if (current?.token === token) current.timer = setTimeout(() => { if (current?.token === token) stopAudition(); }, secs * 1000);
  return secs;
}

export function isAuditioning() { return !!current; }
