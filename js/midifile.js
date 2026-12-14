// Standard MIDI File (type 1) export: one track per instrument/drum track, with tempo and time-signature changes.
import { PPQ, MeterMap } from './timing.js';
import { expandNotes } from './project.js';

const OUT_PPQ = 480; // ticks per quarter in the file (DAWG HAUS uses 960 internally)

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const str = (s) => [...new TextEncoder().encode(s)];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function chunk(type, data) { return [...str(type), ...u32(data.length), ...data]; }

/** events: [{ tick, bytes, order }] → track chunk bytes */
function trackChunk(events) {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const out = [];
  let last = 0;
  for (const e of events) {
    out.push(...vlq(Math.max(0, e.tick - last)), ...e.bytes);
    last = e.tick;
  }
  out.push(0, 0xff, 0x2f, 0); // end of track
  return chunk('MTrk', out);
}

// General MIDI program numbers for DAWG HAUS presets, so other apps pick a similar sound
const GM = {
  'grand-piano': 0, harpsichord: 6, organ: 19, harmonium: 20, harmonica: 22, flute: 73, oboe: 68, clarinet: 71, 'bass-clarinet': 71,
  bassoon: 70, saxophone: 66, trumpet: 56, trombone: 57, 'french-horn': 60, tuba: 58, violin: 40, 'string-section': 48, pizzicato: 45,
  cello: 42, contrabass: 43, harp: 46, 'guitar-acoustic': 25, 'guitar-nylon': 24, 'guitar-electric': 27, 'bass-electric': 33,
  xylophone: 13, marimba: 12, vibraphone: 11, 'soft-keys': 4, 'analog-mono': 81, 'string-pad': 50, 'brass-hit': 62, 'sub-bass': 38,
  'square-lead': 80, 'saw-lead': 81, 'saw-pad': 90, 'saw-bass': 38, 'saw-synth': 81,
  rhodes: 4, wurli: 4, 'dx-ep': 5, 'honky-tonk': 3, 'upright-dark': 0, 'lofi-piano': 0, 'toy-piano': 8, 'moog-bass': 38, 'moog-lead': 81,
  'juno-pad': 89, 'prophet-brass': 62, '808-bass': 38, reese: 38, 'bell-lead': 98, 'big-supersaw': 81, 'edm-pluck': 84, 'wobble-bass': 38,
  'arp-synth': 80, 'chip-square': 80, 'chip-pulse': 80, 'chip-bass': 38, 'chip-noise': 127, 'synthwave-pad': 90, 'synthwave-bass': 38, 'jam-lead': 81,
};

export function buildMidiFile(project) {
  const scale = OUT_PPQ / PPQ;
  const T = (tick) => Math.round(tick * scale);
  const tracks = [];
  // conductor track: name, tempos, meters
  const cond = [{ tick: 0, order: 0, bytes: [0xff, 0x03, ...vlq(str(project.name || 'Song').length), ...str(project.name || 'Song')] }];
  for (const t of project.tempos) {
    const us = Math.round(60000000 / t.bpm);
    cond.push({ tick: T(t.tick), order: 1, bytes: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
  }
  const meter = new MeterMap(project.meters);
  for (const m of meter.segments) {
    cond.push({ tick: T(m.startTick), order: 1, bytes: [0xff, 0x58, 4, m.num, Math.round(Math.log2(m.den)), 24, 8] });
  }
  tracks.push(trackChunk(cond));

  let ch = 0;
  for (const t of project.tracks) {
    if (t.type !== 'instrument' && t.type !== 'drums' && t.type !== 'sampler') continue;
    const notes = [];
    for (const c of t.clips) for (const n of expandNotes(c)) notes.push({ ...n, at: c.start + n.t });
    if (!notes.length) continue;
    const drums = t.type === 'drums';
    let chan = 9;
    if (!drums) { if (ch % 16 === 9) ch++; chan = ch % 16; ch++; }
    const ev = [{ tick: 0, order: 0, bytes: [0xff, 0x03, ...vlq(str(t.name).length), ...str(t.name)] }];
    if (!drums) ev.push({ tick: 0, order: 1, bytes: [0xc0 | chan, GM[t.type === 'instrument' ? (t.instrument?.preset || t.preset) : ''] ?? 0] });
    const vol = Math.max(0, Math.min(127, Math.round(100 * Math.pow(10, (t.volume || 0) / 40))));
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | chan, 7, vol] });
    for (const n of notes) {
      const p = Math.max(0, Math.min(127, n.p));
      ev.push({ tick: T(n.at), order: 3, bytes: [0x90 | chan, p, Math.max(1, Math.min(127, n.v | 0))] });
      ev.push({ tick: T(n.at + Math.max(1, n.d)), order: 2, bytes: [0x80 | chan, p, 0] });
    }
    tracks.push(trackChunk(ev));
  }
  const header = chunk('MThd', [0, 1, 0, tracks.length, (OUT_PPQ >> 8) & 255, OUT_PPQ & 255]);
  return new Blob([new Uint8Array([...header, ...tracks.flat()])], { type: 'audio/midi' });
}

export function midiTrackCount(project) {
  return project.tracks.filter((t) => (t.type === 'instrument' || t.type === 'drums' || t.type === 'sampler') && t.clips.some((c) => c.notes?.length)).length;
}

