// Project data model and helpers.
import { PPQ } from './timing.js';
import { getPreset } from './audio/presets.js';
import { getKit, PATTERNS } from './audio/drums.js';
import { SAMPLER_DEFAULTS } from './audio/sampleinst.js';
import { fxDefaults } from './audio/effects.js';

export const PROJECT_VERSION = 1;

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

/** Kinds of audio track: [id, label, hint]. The label is what the track calls itself. */
export const AUDIO_KINDS = [
  ['vocals', 'Vocals', 'singing, rap, voice-over'],
  ['guitar', 'Guitar', 'electric or acoustic'],
  ['bass', 'Bass', 'bass guitar or upright'],
  ['drums', 'Drum Recording', 'real drums — can be turned into MIDI'],
  ['other', 'Audio', 'anything else'],
];

export function baseLabel(track) {
  if (track.type === 'audio') return (AUDIO_KINDS.find((k) => k[0] === track.audioKind) || AUDIO_KINDS[4])[1];
  if (track.type === 'drums') return getKit(track.drums?.kit).name;
  if (track.type === 'sampler') return track.sampler?.name ? `Sampler · ${track.sampler.name}` : 'Sampler';
  return getPreset(track.instrument?.preset).name;
}

/**
 * Tracks label themselves after their instrument unless the user renamed them.
 * Duplicates get a number: "Synth String Pad", "Synth String Pad 2", ...
 */
export function applyAutoLabels(project) {
  const counts = {};
  for (const t of project.tracks) {
    if (t.customName) continue;
    const base = baseLabel(t);
    counts[base] = (counts[base] || 0) + 1;
    t.name = counts[base] === 1 ? base : `${base} ${counts[base]}`;
  }
}

export function newTrack(type = 'instrument', preset = 'soft-keys') {
  const t = {
    id: uid('trk'),
    type,
    name: '',
    customName: false,
    volume: 0, // dB
    pan: 0, // -1..1
    mute: false,
    solo: false,
    clips: [],
    fx: [],
    automation: [],
    showAuto: false,
  };
  if (type === 'instrument') {
    t.instrument = { preset, params: {} };
    // some presets come with their own effects (e.g. the Fusion Vamp Lead's delay and reverb)
    for (const f of getPreset(preset).trackFx || []) t.fx.push({ id: uid('fx'), type: f.type, on: true, params: { ...fxDefaults(f.type), ...f.params } });
  }
  if (type === 'drums') t.drums = { kit: preset || '808', pads: {} };
  if (type === 'sampler') t.sampler = { ...SAMPLER_DEFAULTS };
  if (type === 'audio') t.audioKind = AUDIO_KINDS.some((k) => k[0] === preset) ? preset : 'other';
  return t;
}

export function newClip(start, length, notes = []) {
  return { id: uid('clp'), start, length, notes };
}

export function newProject(name = 'Untitled Song') {
  const now = Date.now();
  const p = {
    version: PROJECT_VERSION,
    id: uid('prj'),
    name,
    created: now,
    modified: now,
    tempos: [{ tick: 0, bpm: 120 }],
    meters: [{ bar: 0, num: 4, den: 4, group: '' }],
    loop: { enabled: false, start: 0, end: PPQ * 4 * 4 },
    metronome: { enabled: false, volume: 0.6 },
    countIn: 0, // bars of count-in before recording
    masterVolume: 0,
    lengthBars: 64,
    tracks: [],
    masterFx: [],
    sections: [], // [{ id, name, start, end }] song structure markers
    masterBoost: 0, // dB pushed into the master limiter (louder without clipping)
    buses: defaultBuses(),
  };
  return p;
}

/** Shared effect returns: tracks send some of their sound here (Mixer → Rev / Dly). */
export function defaultBuses() {
  return [
    { id: 'bus-rev', name: 'Reverb', volume: 0, fx: [{ id: 'fx-busrev', type: 'reverb', on: true, params: { ...fxDefaults('reverb'), mix: 1, size: 2.6 } }] },
    { id: 'bus-dly', name: 'Delay', volume: 0, fx: [{ id: 'fx-busdly', type: 'delay', on: true, params: { ...fxDefaults('delay'), mix: 1 } }] },
  ];
}

/** A small demo song so there is something to hear on first launch. */
export function demoProject() {
  const p = newProject('Welcome to the DAWG HAUS');
  const q = PPQ;
  const pad = newTrack('instrument', 'string-pad');
  const bass = newTrack('instrument', 'sub-bass');
  const keys = newTrack('instrument', 'grand-piano');

  // Am - F - C - G, one bar each, repeated twice
  const chords = [
    [57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62],
  ];
  const roots = [45, 41, 48, 43];
  const padNotes = [];
  const bassNotes = [];
  const keyNotes = [];
  for (let rep = 0; rep < 2; rep++) {
    chords.forEach((ch, i) => {
      const bar = rep * 4 + i;
      ch.forEach((pitch) => padNotes.push({ t: bar * 4 * q, d: 4 * q - 30, p: pitch, v: 80 }));
      for (let b = 0; b < 4; b++) {
        bassNotes.push({ t: bar * 4 * q + b * q, d: q * 0.8, p: roots[i] - 12 + (b === 3 ? 12 : 0), v: 100 });
      }
      [0, 1, 2, 1, 0, 2, 1, 2].forEach((ci, k) => {
        keyNotes.push({ t: bar * 4 * q + k * (q / 2), d: q / 2 - 20, p: ch[ci] + 12, v: 70 + (k % 2 ? 0 : 20) });
      });
    });
  }
  pad.clips.push(newClip(0, 8 * 4 * q, padNotes));
  bass.clips.push(newClip(0, 8 * 4 * q, bassNotes));
  keys.clips.push(newClip(4 * 4 * q, 4 * 4 * q, keyNotes.filter((n) => n.t >= 4 * 4 * q).map((n) => ({ ...n, t: n.t - 4 * 4 * q }))));
  const drums = newTrack('drums', 'boombap');
  const beat = PATTERNS.find((x) => x.name === 'Boom Bap');
  const hits = [];
  for (let bar = 0; bar < 8; bar++) {
    for (const [note, str] of Object.entries(beat.rows)) {
      [...str].forEach((ch, i) => { if (ch !== '-') hits.push({ t: bar * 4 * q + i * (q / 4), d: q / 4, p: +note, v: ch === 'X' ? 127 : 96 }); });
    }
  }
  drums.clips.push(newClip(0, 8 * 4 * q, hits));
  p.tracks.push(drums, pad, bass, keys);
  p.loop = { enabled: false, start: 0, end: 8 * 4 * q };
  applyAutoLabels(p);
  return p;
}

/** Bring older/imported project files up to the current shape. */
export function migrateProject(p) {
  const d = newProject(p?.name || 'Imported Song');
  const out = { ...d, ...p };
  out.version = PROJECT_VERSION;
  out.loop = { ...d.loop, ...(p.loop || {}) };
  out.metronome = { ...d.metronome, ...(p.metronome || {}) };
  if (!Array.isArray(p.buses)) out.buses = defaultBuses();
  out.tracks = (p.tracks || []).map((t) => ({ ...newTrack(t.type, t.instrument?.preset || t.drums?.kit), ...t }));
  if (!out.id) out.id = uid('prj');
  applyAutoLabels(out);
  return out;
}

// ---------- repeating clips ----------
// A clip may repeat its pattern: clip.loop = pattern length (ticks). The clip's length can then be
// longer than the pattern, and the notes play again every `loop` ticks.

/** Length of the clip's own pattern (what the editors show). */
export function patternLength(clip) {
  return clip.loop && clip.loop > 0 ? clip.loop : clip.length;
}

/** How many times the pattern plays (may be fractional when the last repeat is cut short). */
export function repeatCount(clip) {
  return clip.length / patternLength(clip);
}

/** Every note the clip plays, with repeats written out (times relative to the clip start). */
export function expandNotes(clip) {
  const L = patternLength(clip);
  if (!clip.loop || clip.length <= L) return clip.notes.map((n) => ({ ...n }));
  const out = [];
  for (let base = 0; base < clip.length; base += L) {
    for (const n of clip.notes) {
      if (n.t >= L) continue;
      const t = base + n.t;
      if (t >= clip.length) continue;
      out.push({ ...n, id: undefined, t, d: Math.min(n.d, L - n.t, clip.length - t) });
    }
  }
  return out;
}

/**
 * Split a clip at song tick `at`. Returns [left, right] (new objects) or null if `at` isn't inside it.
 * Repeats are written out so both halves sound exactly like before.
 */
export function splitClip(clip, at, secAt) {
  const rel = Math.round(at - clip.start);
  if (rel <= 0 || rel >= clip.length) return null;
  if (clip.audioId) {
    const sec = (a, b) => (secAt ? secAt(b) - secAt(a) : 0);
    const L = clip.loop && clip.loop > 0 && clip.length > clip.loop ? clip.loop : 0;
    if (!L) {
      // recorded audio: the right half starts later in the same recording
      const left = { ...clip, id: uid('clp'), length: rel };
      const shift = sec(clip.start, at);
      const right = { ...clip, id: uid('clp'), start: clip.start + rel, length: clip.length - rel, srcOffset: (clip.srcOffset || 0) + shift };
      delete left.loop; delete right.loop;
      // fades stay on the outer ends; every alternate take moves along with the cut (so pieces can use different takes)
      delete left.fadeOut; delete right.fadeIn;
      if (clip.takes) right.takes = clip.takes.map((tk) => ({ ...tk, srcOffset: (tk.srcOffset || 0) + shift }));
      return [left, right];
    }
    // looped recording: keep the loop on the left, then the rest of the current repeat, then the remaining repeats
    const k = Math.floor(rel / L);
    const repStart = clip.start + k * L;
    const left = { ...clip, id: uid('clp'), length: rel };
    if (rel <= L) delete left.loop;
    const parts = [left];
    const repEnd = Math.min(repStart + L, clip.start + clip.length);
    if (at < repEnd) {
      const mid = { ...clip, id: uid('clp'), start: at, length: repEnd - at, srcOffset: (clip.srcOffset || 0) + sec(repStart, at) };
      delete mid.loop;
      parts.push(mid);
    }
    if (repEnd < clip.start + clip.length) {
      const rest = { ...clip, id: uid('clp'), start: repEnd, length: clip.start + clip.length - repEnd, loop: L };
      if (rest.length <= L) delete rest.loop;
      parts.push(rest);
    }
    return parts;
  }
  const notes = expandNotes(clip);
  const base = { ...clip };
  delete base.loop;
  const left = { ...base, id: uid('clp'), length: rel, notes: [] };
  const right = { ...base, id: uid('clp'), start: clip.start + rel, length: clip.length - rel, notes: [] };
  for (const n of notes) {
    if (n.t < rel) left.notes.push({ ...n, d: Math.min(n.d, rel - n.t) });
    else right.notes.push({ ...n, t: n.t - rel });
  }
  return [left, right];
}
