// Instrument presets. The preset `name` is what tracks label themselves with.
// kind 'synth' = built-in synthesizer; kind 'sample' = recorded samples in /samples.

export const CATEGORY_COLORS = {
  Piano: '#4f8cff',
  'Electric Piano': '#6f7dff',
  Keys: '#5aa0ff',
  Synth: '#b36bff',
  Pad: '#3fc1c9',
  Lead: '#7ddc4f',
  Bass: '#ff5d73',
  Brass: '#ffb020',
  Woodwinds: '#e3c84a',
  Strings: '#ff8a4c',
  'Guitar & Plucked': '#3ddc97',
  Mallets: '#ff7ad9',
  'Hip-Hop & Trap': '#ff3b5c',
  'EDM & Pop': '#c86bff',
  Retro: '#ffd23f',
  Effects: '#9fb3c8',
  Audio: '#e8e8e8',
  Drums: '#ff4fa3',
  Sampler: '#5ee0c0',
};

const S = (id, name, category, sample, opts = {}) => ({
  id, name, category, kind: 'sample', sample,
  transpose: 0, attack: 0.003, release: 0.4, cutoff: 18000, q: 0.7, gain: 0.9,
  ...opts,
});

/** Synth preset with sensible defaults (see Synth for what each field does). */
const Y = (id, name, category, o) => ({
  id, name, category, kind: 'synth', mono: false,
  filter: { type: 'lowpass', cutoff: 18000, q: 0.7, envAmount: 0, ...(o.filter || {}) },
  amp: { attack: 0.005, decay: 0.5, sustain: 0.8, release: 0.3, ...(o.amp || {}) },
  filterEnv: { attack: 0.005, decay: 0.3, sustain: 0.5, release: 0.3, ...(o.filterEnv || {}) },
  gain: 0.3,
  ...Object.fromEntries(Object.entries(o).filter(([k]) => !['filter', 'amp', 'filterEnv'].includes(k))),
});

export const PRESETS = [
  // ---- sampled (public-domain CC0 recordings: VSCO 2 Community Edition and VCSL; see samples/CREDITS.txt) ----
  S('grand-piano', 'Grand Piano', 'Piano', 'grand-piano', { release: 0.6, gain: 1.0 }),
  S('harpsichord', 'Harpsichord', 'Keys', 'harpsichord', { release: 0.3 }),
  S('organ', 'Pipe Organ', 'Keys', 'organ', { release: 0.25, attack: 0.02, gain: 0.6 }),
  S('harmonium', 'Reed Organ', 'Keys', 'organ', { release: 0.2, attack: 0.04, cutoff: 2600, gain: 0.75 }),
  S('harmonica', 'Harmonica', 'Woodwinds', 'harmonica', { attack: 0.02, release: 0.2 }),
  S('flute', 'Flute', 'Woodwinds', 'flute', { attack: 0.02, release: 0.25 }),
  S('oboe', 'Oboe', 'Woodwinds', 'oboe', { attack: 0.02, release: 0.25 }),
  S('clarinet', 'Clarinet', 'Woodwinds', 'clarinet', { attack: 0.015, release: 0.25 }),
  S('bass-clarinet', 'Bass Clarinet', 'Woodwinds', 'clarinet', { transpose: -12, attack: 0.02, release: 0.3, cutoff: 3200, gain: 1.0 }),
  S('bassoon', 'Bassoon', 'Woodwinds', 'bassoon', { attack: 0.015, release: 0.25 }),
  S('saxophone', 'Tenor Saxophone', 'Woodwinds', 'saxophone', { attack: 0.01, release: 0.25 }),
  S('trumpet', 'Trumpet', 'Brass', 'trumpet', { attack: 0.01, release: 0.25 }),
  S('trombone', 'Trombone', 'Brass', 'trombone', { attack: 0.015, release: 0.3 }),
  S('french-horn', 'French Horn', 'Brass', 'french-horn', { attack: 0.03, release: 0.4 }),
  S('tuba', 'Tuba', 'Brass', 'tuba', { attack: 0.02, release: 0.3, gain: 1.0 }),
  S('violin', 'Violin', 'Strings', 'violin', { attack: 0.04, release: 0.4 }),
  S('string-section', 'String Section', 'Strings', 'string-section', { attack: 0.08, release: 0.6 }),
  S('pizzicato', 'Pizzicato Strings', 'Strings', 'pizzicato', { release: 0.3 }),
  S('cello', 'Cello', 'Strings', 'cello', { attack: 0.04, release: 0.45 }),
  S('contrabass', 'Double Bass', 'Strings', 'contrabass', { attack: 0.03, release: 0.4, gain: 1.0 }),
  S('harp', 'Harp', 'Guitar & Plucked', 'harp', { release: 0.9 }),
  // guitars are DAWG HAUS's own plucked-string models, pre-rendered to samples
  S('guitar-acoustic', 'Acoustic Guitar', 'Guitar & Plucked', 'guitar-acoustic', { release: 0.5 }),
  S('guitar-nylon', 'Nylon Guitar', 'Guitar & Plucked', 'guitar-nylon', { release: 0.5 }),
  S('guitar-electric', 'Electric Guitar', 'Guitar & Plucked', 'guitar-electric', { release: 0.4 }),
  // a real Squier Jazz bass (Karoryfer Growlybass, CC0), recorded direct — the filter adds a little amp warmth
  S('bass-electric', 'Electric Bass', 'Bass', 'bass-electric', { release: 0.12, gain: 1.0, cutoff: 3200 }),
  S('xylophone', 'Xylophone', 'Mallets', 'xylophone', { release: 0.6 }),
  S('marimba', 'Marimba', 'Mallets', 'marimba', { release: 0.6 }),
  S('vibraphone', 'Vibraphone', 'Mallets', 'vibraphone', { release: 1.2 }),

  // ---- pianos ----
  // electric pianos are FM synthesis: a sine "tine" whose tone is shaped by a decaying modulator
  Y('rhodes', 'Electric Piano (Rhodes)', 'Electric Piano', {
    osc: [
      { type: 'sine', gain: 0.62, fm: { ratio: 1, index: 1.3, decay: 1.4, sustain: 0.12, velIndex: 1.6 } },
      { type: 'sine', gain: 0.22, detune: 4, velGain: 1.8, decay: 0.35, fm: { ratio: 14, index: 0.9, decay: 0.12 } }, // tine "ding"
      { type: 'sine', octave: -1, gain: 0.08 },
    ],
    filter: { cutoff: 4200, keyTrack: 0.5 },
    amp: { attack: 0.002, decay: 3.2, sustain: 0, release: 0.45 },
    tremolo: { rate: 4.6, depth: 0.28 },
    gain: 0.42,
  }),
  Y('wurli', 'Electric Piano (Wurli)', 'Electric Piano', {
    osc: [
      { type: 'sine', gain: 0.55, fm: { ratio: 1, index: 2.2, decay: 0.9, sustain: 0.35, velIndex: 1.4 } },
      { type: 'triangle', gain: 0.18, velGain: 2, decay: 0.25, fm: { ratio: 3, index: 0.6, decay: 0.2 } },
    ],
    filter: { cutoff: 3600, keyTrack: 0.4 },
    amp: { attack: 0.002, decay: 2.2, sustain: 0, release: 0.3 },
    tremolo: { rate: 5.6, depth: 0.32 },
    drive: 0.45,
    gain: 0.4,
  }),
  Y('dx-ep', '80s FM Bell Piano', 'Electric Piano', {
    osc: [
      { type: 'sine', gain: 0.5, fm: { ratio: 1, index: 0.9, decay: 1.6, sustain: 0.2, velIndex: 1.2 } },
      { type: 'sine', gain: 0.5, detune: 7, fm: { ratio: 1, index: 0.8, decay: 1.8, sustain: 0.2 } },
      { type: 'sine', gain: 0.32, velGain: 2.2, decay: 0.6, fm: { ratio: 14, index: 2.6, decay: 0.25, sustain: 0.05 } }, // the glassy bell
    ],
    filter: { cutoff: 12000 },
    amp: { attack: 0.002, decay: 4, sustain: 0, release: 0.6 },
    vibrato: { rate: 0.35, depth: 4 }, // a slow drift like the chorus on 80s records
    gain: 0.36,
  }),
  S('honky-tonk', 'Honky-Tonk Piano', 'Piano', 'grand-piano', { release: 0.45, unison: 22, cutoff: 6500 }),
  S('upright-dark', 'Dark Upright Piano', 'Piano', 'grand-piano', { release: 0.3, cutoff: 2400, q: 0.9, velSens: 0.9 }),
  // Lo-fi piano: felt-muted, sampled-off-a-cassette piano — wow & flutter, notes a little out of tune,
  // vinyl crackle, 10-bit grit, tape saturation and a boxy, band-limited tone
  S('lofi-piano', 'Lo-Fi Piano', 'Piano', 'grand-piano', {
    attack: 0.012, release: 0.6, cutoff: 2600, q: 0.8, velSens: 0.45,
    vibrato: { rate: 0.45, depth: 16 },
    lofi: { drift: 6, flutter: { rate: 6.5, depth: 3.5 }, crackle: 0.035, bits: 10, drive: 0.5, lowCut: 120, highCut: 3800, level: 0.6 },
    gain: 0.95,
  }),
  Y('toy-piano', 'Toy Piano', 'Piano', {
    osc: [
      { type: 'sine', gain: 0.5, fm: { ratio: 3.98, index: 1.1, decay: 0.25, sustain: 0.1 } },
      { type: 'sine', ratio: 2.76, gain: 0.18, decay: 0.15 }, // metal-rod overtone
    ],
    filter: { cutoff: 9000 },
    amp: { attack: 0.001, decay: 0.9, sustain: 0, release: 0.25 },
    pitchEnv: { semis: 0.3, time: 0.02 },
    gain: 0.6,
  }),

  // ---- classic analog ----
  Y('moog-bass', 'Fat Analog Bass', 'Bass', {
    mono: true, glide: 0.04,
    osc: [
      { type: 'sawtooth', gain: 0.45 },
      { type: 'sawtooth', detune: 8, gain: 0.35 },
      { type: 'square', octave: -1, gain: 0.35 },
    ],
    filter: { cutoff: 260, q: 3.5, envAmount: 2200, keyTrack: 0.3 },
    filterEnv: { attack: 0.003, decay: 0.32, sustain: 0.18, release: 0.15 },
    amp: { attack: 0.003, decay: 0.4, sustain: 0.85, release: 0.1 },
    drive: 0.3,
    gain: 0.36,
  }),
  Y('moog-lead', 'Analog Lead', 'Lead', {
    mono: true, glide: 0.07,
    osc: [
      { type: 'sawtooth', detune: -5, gain: 0.4 },
      { type: 'sawtooth', detune: 5, gain: 0.4 },
      { type: 'square', octave: -1, gain: 0.18 },
    ],
    filter: { cutoff: 1400, q: 4, envAmount: 3000, keyTrack: 0.4 },
    filterEnv: { attack: 0.01, decay: 0.4, sustain: 0.45, release: 0.2 },
    amp: { attack: 0.006, decay: 0.3, sustain: 0.9, release: 0.18 },
    vibrato: { rate: 5.5, depth: 14, delay: 0.35 },
    drive: 0.15,
    gain: 0.3,
  }),
  Y('juno-pad', 'Chorus Pad (Juno-style)', 'Pad', {
    osc: [
      { type: 'sawtooth', detune: -9, gain: 0.25 },
      { type: 'pulse25', detune: 9, gain: 0.25 },
      { type: 'sawtooth', detune: 3, octave: -1, gain: 0.12 },
    ],
    filter: { cutoff: 1700, q: 1.2, envAmount: 900, keyTrack: 0.3 },
    filterEnv: { attack: 0.6, decay: 1.2, sustain: 0.6, release: 1.2 },
    amp: { attack: 0.45, decay: 1, sustain: 0.9, release: 1.5 },
    vibrato: { rate: 0.5, depth: 9 }, // chorus-like movement
    gain: 1.17,
  }),
  Y('prophet-brass', 'Poly Brass (Prophet-style)', 'Brass', {
    osc: [
      { type: 'sawtooth', detune: -7, gain: 0.4 },
      { type: 'sawtooth', detune: 7, gain: 0.4 },
    ],
    filter: { cutoff: 650, q: 1.5, envAmount: 3800, keyTrack: 0.4 },
    filterEnv: { attack: 0.07, decay: 0.7, sustain: 0.5, release: 0.25 },
    amp: { attack: 0.03, decay: 0.5, sustain: 0.85, release: 0.25 },
    vibrato: { rate: 5, depth: 6, delay: 0.5 },
    gain: 0.68,
  }),

  // ---- hip-hop & trap ----
  Y('808-bass', '808 Bass (glide)', 'Hip-Hop & Trap', {
    mono: true, glide: 0.12,
    osc: [
      { type: 'sine', gain: 0.8 },
      { type: 'triangle', gain: 0.12 },
    ],
    filter: { cutoff: 1800 },
    amp: { attack: 0.002, decay: 2.2, sustain: 0.55, release: 0.35 },
    pitchEnv: { semis: 4, time: 0.045 }, // the punchy pitch drop at the start
    drive: 0.35,
    gain: 0.5,
  }),
  Y('reese', 'Reese Bass', 'Hip-Hop & Trap', {
    mono: true, glide: 0.05,
    osc: [
      { type: 'sawtooth', detune: -16, gain: 0.4 },
      { type: 'sawtooth', detune: 16, gain: 0.4 },
      { type: 'sine', octave: -1, gain: 0.35 },
    ],
    filter: { cutoff: 900, q: 1.6, envAmount: 300 },
    amp: { attack: 0.01, decay: 0.5, sustain: 0.9, release: 0.2 },
    drive: 0.25,
    gain: 0.32,
  }),
  Y('bell-lead', 'Plucky Bell Lead', 'Hip-Hop & Trap', {
    osc: [
      { type: 'sine', gain: 0.55, fm: { ratio: 4, index: 2.2, decay: 0.35, sustain: 0.1 } },
      { type: 'sine', octave: 1, gain: 0.15, decay: 0.3 },
    ],
    filter: { cutoff: 9000 },
    amp: { attack: 0.002, decay: 1.1, sustain: 0.04, release: 0.4 },
    gain: 0.53,
  }),

  // ---- EDM & pop ----
  Y('big-supersaw', 'Big Supersaw', 'EDM & Pop', {
    osc: [
      { type: 'sawtooth', detune: -28, gain: 0.16 }, { type: 'sawtooth', detune: -16, gain: 0.16 },
      { type: 'sawtooth', detune: -6, gain: 0.18 }, { type: 'sawtooth', detune: 0, gain: 0.18 },
      { type: 'sawtooth', detune: 6, gain: 0.18 }, { type: 'sawtooth', detune: 16, gain: 0.16 },
      { type: 'sawtooth', detune: 28, gain: 0.16 }, { type: 'sawtooth', octave: 1, gain: 0.08 },
    ],
    filter: { cutoff: 6500, q: 0.8, keyTrack: 0.2 },
    amp: { attack: 0.01, decay: 0.5, sustain: 0.9, release: 0.35 },
    gain: 0.4,
  }),
  Y('edm-pluck', 'EDM Pluck', 'EDM & Pop', {
    osc: [
      { type: 'sawtooth', detune: -10, gain: 0.35 },
      { type: 'sawtooth', detune: 10, gain: 0.35 },
      { type: 'square', octave: 1, gain: 0.1 },
    ],
    filter: { cutoff: 350, q: 2, envAmount: 6000, keyTrack: 0.5 },
    filterEnv: { attack: 0.001, decay: 0.16, sustain: 0, release: 0.15 },
    amp: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.22 },
    gain: 0.34,
  }),
  Y('wobble-bass', 'Wobble Bass', 'EDM & Pop', {
    mono: true, glide: 0.03,
    osc: [
      { type: 'sawtooth', gain: 0.45 },
      { type: 'square', detune: 6, gain: 0.3 },
      { type: 'sine', octave: -1, gain: 0.4 },
    ],
    filter: { cutoff: 380, q: 9 },
    filterLfo: { rate: 4, depth: 1800, shape: 'sine' },
    amp: { attack: 0.005, decay: 0.4, sustain: 0.95, release: 0.12 },
    drive: 0.55,
    gain: 0.3,
  }),
  Y('arp-synth', 'Arp Synth', 'EDM & Pop', {
    osc: [
      { type: 'pulse25', gain: 0.4 },
      { type: 'sawtooth', detune: 7, gain: 0.25 },
    ],
    filter: { cutoff: 1800, q: 3, envAmount: 3000, keyTrack: 0.4 },
    filterEnv: { attack: 0.002, decay: 0.2, sustain: 0.2, release: 0.1 },
    amp: { attack: 0.002, decay: 0.25, sustain: 0.25, release: 0.12 },
    gain: 1.05,
  }),

  // ---- retro / video game ----
  Y('chip-square', 'Chiptune Square', 'Retro', {
    osc: [{ type: 'square', gain: 0.4 }],
    amp: { attack: 0.001, decay: 0.12, sustain: 0.75, release: 0.03 },
    vibrato: { rate: 6, depth: 18, delay: 0.3 },
    gain: 0.88,
  }),
  Y('chip-pulse', 'Chiptune Pulse', 'Retro', {
    osc: [{ type: 'pulse12', gain: 0.5 }],
    amp: { attack: 0.001, decay: 0.15, sustain: 0.7, release: 0.03 },
    vibrato: { rate: 6, depth: 16, delay: 0.3 },
    gain: 1.22,
  }),
  Y('chip-bass', 'Chiptune Triangle Bass', 'Retro', {
    mono: true,
    osc: [{ type: 'triangle', gain: 0.8 }],
    amp: { attack: 0.001, decay: 0.1, sustain: 1, release: 0.02 },
    gain: 1.12,
  }),
  Y('chip-noise', 'Chiptune Noise Hit', 'Retro', {
    osc: [{ type: 'noise', gain: 0.6 }],
    filter: { cutoff: 2000, q: 1, keyTrack: 1 },
    amp: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.05 },
    gain: 1.05,
  }),
  Y('synthwave-pad', 'Synthwave Pad', 'Retro', {
    osc: [
      { type: 'sawtooth', detune: -12, gain: 0.24 },
      { type: 'sawtooth', detune: 12, gain: 0.24 },
      { type: 'pulse25', octave: -1, gain: 0.14 },
    ],
    filter: { cutoff: 2200, q: 1, envAmount: 1200, keyTrack: 0.3 },
    filterEnv: { attack: 1, decay: 1.5, sustain: 0.6, release: 1.5 },
    amp: { attack: 0.7, decay: 1, sustain: 0.9, release: 2 },
    vibrato: { rate: 0.3, depth: 10 },
    gain: 1.0,
  }),
  Y('synthwave-bass', 'Synthwave Bass', 'Retro', {
    osc: [
      { type: 'sawtooth', gain: 0.45 },
      { type: 'sawtooth', octave: -1, detune: 5, gain: 0.35 },
    ],
    filter: { cutoff: 500, q: 2.5, envAmount: 2400 },
    filterEnv: { attack: 0.002, decay: 0.16, sustain: 0.25, release: 0.1 },
    amp: { attack: 0.002, decay: 0.3, sustain: 0.7, release: 0.1 },
    gain: 0.61,
  }),

  // ---- sound effects: each key is a different effect (see fxsynth.js) ----
  { id: 'fx-whoosh', name: 'Whoosh Effects', category: 'Effects', kind: 'fx', fx: 'whoosh', gain: 0.9, cutoff: 18000, release: 0.5 },
  { id: 'fx-dj', name: 'DJ Scratch Effects', category: 'Effects', kind: 'fx', fx: 'dj', gain: 0.85, cutoff: 18000, release: 0.3 },
  { id: 'fx-rain', name: 'Rain Effects', category: 'Effects', kind: 'fx', fx: 'rain', gain: 0.8, cutoff: 18000, release: 1.5, attack: 0.8 },

  // ---- jazz-fusion vamp lead ----
  // The kind of lead a fusion / gospel keys player rides over a drum-solo vamp: a Moog-style mono lead —
  // two sawtooths a few cents apart plus a square an octave down for weight, a resonant low-pass that
  // "speaks" on each note (soft notes darker, hard notes brighter), quick portamento between notes,
  // vibrato that blooms on held notes, a little tube grit, and a ping-pong dotted-1/8 delay with a
  // touch of hall reverb so a simple melody sounds big. Play it with the bend wheel / ↑ ↓ for the
  // gospel-style scoops.
  Y('jam-lead', 'Fusion Vamp Lead', 'Lead', {
    mono: true, glide: 0.045,
    osc: [
      { type: 'sawtooth', detune: -6, gain: 0.34 },
      { type: 'sawtooth', detune: 6, gain: 0.3 },
      { type: 'square', octave: -1, gain: 0.26 },
      { type: 'sine', octave: 1, gain: 0.06, velGain: 1.5 }, // a little top-end sparkle on harder notes
    ],
    filter: { cutoff: 1250, q: 4.5, envAmount: 2600, keyTrack: 0.55 },
    filterEnv: { attack: 0.004, decay: 0.38, sustain: 0.5, release: 0.25 },
    amp: { attack: 0.004, decay: 0.3, sustain: 1, release: 0.22 },
    vibrato: { rate: 5.4, depth: 16, delay: 0.42 },
    drive: 0.28,
    gain: 0.45,
    trackFx: [
      { type: 'delay', params: { time: '5', feedback: 0.3, tone: 3800, pingpong: '1', mix: 0.2 } },
      { type: 'reverb', params: { size: 2.4, damping: 0.55, predelay: 0.025, mix: 0.18 } },
    ],
  }),

  // ---- synthesizers ----
  // osc: [{type, detune (cents), octave, gain}]; envelopes: attack, decay, sustain (0..1), release (s)
  {
    id: 'soft-keys', name: 'Soft Keys', category: 'Keys', kind: 'synth',
    mono: false,
    osc: [
      { type: 'sine', detune: 0, octave: 0, gain: 0.7 },
      { type: 'triangle', detune: 3, octave: 1, gain: 0.18 },
    ],
    filter: { type: 'lowpass', cutoff: 5000, q: 0.5, envAmount: 0 },
    amp: { attack: 0.004, decay: 1.4, sustain: 0.15, release: 0.35 },
    filterEnv: { attack: 0.01, decay: 0.3, sustain: 1, release: 0.3 },
    gain: 0.5,
  },
  {
    id: 'analog-mono', name: 'Analog Mono Synth', category: 'Synth', kind: 'synth',
    mono: true, glide: 0.06,
    osc: [
      { type: 'sawtooth', detune: -6, octave: 0, gain: 0.5 },
      { type: 'square', detune: 6, octave: 0, gain: 0.35 },
      { type: 'square', detune: 0, octave: -1, gain: 0.25 },
    ],
    filter: { type: 'lowpass', cutoff: 700, q: 7, envAmount: 2600 },
    amp: { attack: 0.005, decay: 0.25, sustain: 0.75, release: 0.15 },
    filterEnv: { attack: 0.005, decay: 0.35, sustain: 0.25, release: 0.2 },
    gain: 0.35,
  },
  {
    // classic "supersaw": five detuned sawtooths, bright and wide
    id: 'saw-synth', name: 'Saw Synth', category: 'Synth', kind: 'synth',
    mono: false,
    osc: [
      { type: 'sawtooth', detune: -18, octave: 0, gain: 0.22 },
      { type: 'sawtooth', detune: -7, octave: 0, gain: 0.22 },
      { type: 'sawtooth', detune: 0, octave: 0, gain: 0.25 },
      { type: 'sawtooth', detune: 7, octave: 0, gain: 0.22 },
      { type: 'sawtooth', detune: 18, octave: 0, gain: 0.22 },
    ],
    filter: { type: 'lowpass', cutoff: 3800, q: 1.2, envAmount: 3000 },
    amp: { attack: 0.006, decay: 0.4, sustain: 0.8, release: 0.3 },
    filterEnv: { attack: 0.005, decay: 0.5, sustain: 0.4, release: 0.3 },
    gain: 0.24,
  },
  {
    id: 'saw-lead', name: 'Saw Lead', category: 'Lead', kind: 'synth',
    mono: true, glide: 0.05,
    osc: [
      { type: 'sawtooth', detune: -9, octave: 0, gain: 0.4 },
      { type: 'sawtooth', detune: 9, octave: 0, gain: 0.4 },
      { type: 'sawtooth', detune: 0, octave: 1, gain: 0.12 },
    ],
    filter: { type: 'lowpass', cutoff: 2600, q: 3, envAmount: 4000 },
    amp: { attack: 0.004, decay: 0.3, sustain: 0.85, release: 0.15 },
    filterEnv: { attack: 0.004, decay: 0.25, sustain: 0.5, release: 0.15 },
    gain: 0.3,
  },
  {
    id: 'saw-bass', name: 'Saw Bass', category: 'Bass', kind: 'synth',
    mono: true, glide: 0.03,
    osc: [
      { type: 'sawtooth', detune: -5, octave: 0, gain: 0.45 },
      { type: 'sawtooth', detune: 5, octave: 0, gain: 0.45 },
      { type: 'sine', detune: 0, octave: -1, gain: 0.35 },
    ],
    filter: { type: 'lowpass', cutoff: 420, q: 5, envAmount: 1800 },
    amp: { attack: 0.003, decay: 0.2, sustain: 0.8, release: 0.08 },
    filterEnv: { attack: 0.003, decay: 0.18, sustain: 0.2, release: 0.1 },
    gain: 0.36,
  },
  {
    id: 'saw-pad', name: 'Saw Pad', category: 'Pad', kind: 'synth',
    mono: false,
    osc: [
      { type: 'sawtooth', detune: -22, octave: 0, gain: 0.2 },
      { type: 'sawtooth', detune: -8, octave: 0, gain: 0.2 },
      { type: 'sawtooth', detune: 8, octave: 0, gain: 0.2 },
      { type: 'sawtooth', detune: 22, octave: 0, gain: 0.2 },
      { type: 'sawtooth', detune: 0, octave: -1, gain: 0.15 },
    ],
    filter: { type: 'lowpass', cutoff: 1500, q: 0.8, envAmount: 1600 },
    amp: { attack: 0.9, decay: 1, sustain: 0.9, release: 1.6 },
    filterEnv: { attack: 1.5, decay: 1.5, sustain: 0.7, release: 1.5 },
    gain: 0.22,
  },
  {
    id: 'string-pad', name: 'Synth String Pad', category: 'Pad', kind: 'synth',
    mono: false,
    osc: [
      { type: 'sawtooth', detune: -12, octave: 0, gain: 0.3 },
      { type: 'sawtooth', detune: 0, octave: 0, gain: 0.3 },
      { type: 'sawtooth', detune: 12, octave: 0, gain: 0.3 },
    ],
    filter: { type: 'lowpass', cutoff: 2200, q: 0.7, envAmount: 600 },
    amp: { attack: 0.6, decay: 0.5, sustain: 0.85, release: 1.3 },
    filterEnv: { attack: 0.8, decay: 1, sustain: 0.6, release: 1.2 },
    gain: 0.28,
  },
  // 80s orchestra hit: real string-section and brass recordings stacked in octaves with a timpani-style
  // thump and a bright "snap", every note cut short, then run through 8-bit vintage-sampler grit
  {
    id: 'brass-hit', name: '80s Brass & String Hit', category: 'Brass', kind: 'layer',
    hit: 0.15, cutoff: 9500, bits: 8, gain: 0.85,
    layers: [
      // strings lead the sound; starting into the samples skips the soft bow onset for a marcato bite
      { preset: 'string-section', gain: 1.35, opts: { attack: 0.001, release: 0.05, startOffset: 0.06 } },
      { preset: 'string-section', transpose: 12, gain: 0.8, opts: { attack: 0.001, release: 0.05, startOffset: 0.05 } },
      { preset: 'cello', transpose: -12, gain: 0.7, opts: { attack: 0.001, release: 0.06, startOffset: 0.06 } },
      { preset: 'pizzicato', gain: 0.9, opts: { attack: 0.001, release: 0.05 } }, // the hard "pluck" edge of each stab
      { preset: 'trumpet', gain: 0.45, opts: { attack: 0.001, release: 0.05, startOffset: 0.03 } },
      { preset: 'trombone', transpose: -12, gain: 0.4, opts: { attack: 0.001, release: 0.05, startOffset: 0.03 } },
      { preset: 'french-horn', gain: 0.25, opts: { attack: 0.001, release: 0.06, startOffset: 0.04 } },
      { // the bright "snap" on the front of the hit
        synth: Y('hit-snap', 'snap', 'Brass', {
          osc: [{ type: 'sawtooth', detune: -8, gain: 0.4 }, { type: 'sawtooth', detune: 8, gain: 0.4 }, { type: 'sawtooth', octave: 1, gain: 0.25 }, { type: 'noise', gain: 0.25, decay: 0.03 }],
          filter: { cutoff: 900, q: 1.5, envAmount: 7000 },
          filterEnv: { attack: 0.001, decay: 0.05, sustain: 0.05, release: 0.04 },
          amp: { attack: 0.001, decay: 0.07, sustain: 0.15, release: 0.04 },
          gain: 0.35,
        }),
        gain: 0.9,
      },
      { // timpani / low boom under it
        synth: Y('hit-boom', 'boom', 'Brass', {
          osc: [{ type: 'sine', gain: 0.9 }, { type: 'triangle', octave: 1, gain: 0.15 }],
          amp: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.15 },
          pitchEnv: { semis: 5, time: 0.06 },
          gain: 0.6,
        }),
        transpose: -24, gain: 0.6, lenScale: 1.6,
      },
    ],
  },
  {
    id: 'sub-bass', name: 'Sub Bass', category: 'Bass', kind: 'synth',
    mono: true, glide: 0.03,
    osc: [
      { type: 'sine', detune: 0, octave: 0, gain: 0.8 },
      { type: 'triangle', detune: 0, octave: 1, gain: 0.15 },
    ],
    filter: { type: 'lowpass', cutoff: 900, q: 0.5, envAmount: 0 },
    amp: { attack: 0.005, decay: 0.2, sustain: 0.9, release: 0.12 },
    filterEnv: { attack: 0.01, decay: 0.2, sustain: 1, release: 0.1 },
    gain: 0.6,
  },
  {
    id: 'square-lead', name: 'Square Lead', category: 'Lead', kind: 'synth',
    mono: false,
    osc: [
      { type: 'square', detune: 0, octave: 0, gain: 0.4 },
      { type: 'square', detune: 8, octave: 0, gain: 0.25 },
    ],
    filter: { type: 'lowpass', cutoff: 2400, q: 3, envAmount: 1500 },
    amp: { attack: 0.005, decay: 0.15, sustain: 0.7, release: 0.18 },
    filterEnv: { attack: 0.005, decay: 0.2, sustain: 0.5, release: 0.2 },
    gain: 0.3,
  },
];

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}

export const TRACK_COLORS = [
  '#7bafd4', '#4f8cff', '#3fc1c9', '#3ddc97', '#7ddc4f', '#e3c84a', '#ffb020', '#ff8a4c',
  '#ff5d73', '#ff4fa3', '#ff7ad9', '#b36bff', '#8c7bff', '#9aa3b2', '#e8e8e8', '#c49a6c',
];

export function colorForTrack(track) {
  if (track.color) return track.color;
  if (track.type === 'audio') return CATEGORY_COLORS.Audio;
  if (track.type === 'drums') return CATEGORY_COLORS.Drums;
  if (track.type === 'sampler') return CATEGORY_COLORS.Sampler;
  return CATEGORY_COLORS[getPreset(track.instrument?.preset).category] || '#888';
}

// ---------- adjustable parameters ----------
// Each parameter reads its default from the preset and is saved per track in track.instrument.params.

const SYNTH_PARAMS = [
  { key: 'volume', label: 'Gain', min: -24, max: 12, step: 0.5, unit: 'dB', get: () => 0 },
  { key: 'cutoff', label: 'Brightness', min: 100, max: 18000, step: 1, unit: 'Hz', log: true, get: (p) => p.filter.cutoff },
  { key: 'q', label: 'Resonance', min: 0.1, max: 20, step: 0.1, get: (p) => p.filter.q },
  { key: 'envAmount', label: 'Filter sweep', min: 0, max: 8000, step: 10, unit: 'Hz', get: (p) => p.filter.envAmount },
  { key: 'attack', label: 'Attack', min: 0.001, max: 3, step: 0.001, unit: 's', log: true, get: (p) => p.amp.attack },
  { key: 'decay', label: 'Decay', min: 0.01, max: 4, step: 0.01, unit: 's', log: true, get: (p) => p.amp.decay },
  { key: 'sustain', label: 'Sustain', min: 0, max: 1, step: 0.01, get: (p) => p.amp.sustain },
  { key: 'release', label: 'Release', min: 0.01, max: 5, step: 0.01, unit: 's', log: true, get: (p) => p.amp.release },
  { key: 'detune', label: 'Detune spread', min: 0, max: 50, step: 1, unit: '¢', get: () => 0 },
  { key: 'glide', label: 'Glide', min: 0, max: 1, step: 0.005, unit: 's', get: (p) => p.glide || 0, monoOnly: true },
];

const SAMPLE_PARAMS = [
  { key: 'volume', label: 'Gain', min: -24, max: 12, step: 0.5, unit: 'dB', get: () => 0 },
  { key: 'cutoff', label: 'Brightness', min: 200, max: 18000, step: 1, unit: 'Hz', log: true, get: (p) => p.cutoff },
  { key: 'q', label: 'Resonance', min: 0.1, max: 15, step: 0.1, get: (p) => p.q },
  { key: 'attack', label: 'Attack', min: 0.001, max: 3, step: 0.001, unit: 's', log: true, get: (p) => p.attack },
  { key: 'release', label: 'Release', min: 0.01, max: 5, step: 0.01, unit: 's', log: true, get: (p) => p.release },
  { key: 'tune', label: 'Transpose', min: -24, max: 24, step: 1, unit: 'st', get: () => 0 },
  { key: 'velSens', label: 'Velocity response', min: 0, max: 1, step: 0.01, get: () => 0.8 },
];

const LAYER_PARAMS = [
  { key: 'volume', label: 'Gain', min: -24, max: 12, step: 0.5, unit: 'dB', get: () => 0 },
  { key: 'cutoff', label: 'Brightness', min: 800, max: 18000, step: 1, unit: 'Hz', log: true, get: (p) => p.cutoff },
  { key: 'hit', label: 'Hit length', min: 0.06, max: 1.5, step: 0.01, unit: 's', log: true, get: (p) => p.hit || 0.3 },
  { key: 'bits', label: 'Vintage grit (bits)', min: 4, max: 16, step: 1, get: (p) => p.bits || 16 },
];

const FX_PARAMS = [
  { key: 'volume', label: 'Gain', min: -24, max: 12, step: 0.5, unit: 'dB', get: () => 0 },
  { key: 'cutoff', label: 'Brightness', min: 300, max: 18000, step: 1, unit: 'Hz', log: true, get: (p) => p.cutoff },
  { key: 'attack', label: 'Fade in (rain)', min: 0.01, max: 5, step: 0.01, unit: 's', log: true, get: (p) => p.attack ?? 0.8 },
  { key: 'release', label: 'Fade out (rain)', min: 0.05, max: 8, step: 0.01, unit: 's', log: true, get: (p) => p.release },
];

export function paramDefs(preset) {
  const list = preset.kind === 'sample' ? SAMPLE_PARAMS : preset.kind === 'fx' ? FX_PARAMS : preset.kind === 'layer' ? LAYER_PARAMS : SYNTH_PARAMS;
  return list.filter((d) => !d.monoOnly || preset.mono);
}

export function paramValue(preset, params, key) {
  const def = paramDefs(preset).find((d) => d.key === key);
  if (!def) return undefined;
  const v = params?.[key];
  return v == null ? def.get(preset) : v;
}

/** Preset with the track's parameter changes applied. */
export function effectivePreset(track) {
  const base = getPreset(track.instrument?.preset);
  const pr = JSON.parse(JSON.stringify(base));
  const v = (k) => paramValue(base, track.instrument?.params, k);
  const gainMul = Math.pow(10, v('volume') / 20);
  if (pr.kind === 'layer') {
    pr.cutoff = v('cutoff'); pr.hit = v('hit'); pr.bits = v('bits') >= 16 ? 0 : v('bits'); pr.gain *= gainMul;
    return pr;
  }
  if (pr.kind === 'fx') {
    pr.cutoff = v('cutoff'); pr.attack = v('attack'); pr.release = v('release'); pr.gain *= gainMul;
    return pr;
  }
  if (pr.kind === 'sample') {
    pr.cutoff = v('cutoff'); pr.q = v('q'); pr.attack = v('attack'); pr.release = v('release');
    pr.tune = v('tune'); pr.velSens = v('velSens'); pr.gain *= gainMul;
  } else {
    pr.filter.cutoff = v('cutoff'); pr.filter.q = v('q'); pr.filter.envAmount = v('envAmount');
    pr.amp.attack = v('attack'); pr.amp.decay = v('decay'); pr.amp.sustain = v('sustain'); pr.amp.release = v('release');
    if (pr.mono) pr.glide = v('glide');
    const spread = v('detune');
    if (spread) pr.osc = pr.osc.map((o, i) => ({ ...o, detune: (o.detune || 0) + (i - (pr.osc.length - 1) / 2) * spread }));
    pr.gain *= gainMul;
  }
  return pr;
}
