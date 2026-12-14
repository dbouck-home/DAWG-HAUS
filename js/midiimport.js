// Standard MIDI File import (type 0 and 1): notes per track/channel, tempo and time-signature changes,
// track names and General MIDI programs (mapped to the closest DAWG HAUS instrument).
import { PPQ } from './timing.js';
import { PRESETS } from './audio/presets.js';

/** Parse a .mid file. Times are converted to DAWG HAUS ticks (960 per quarter note). */
export function parseMidi(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 0;
  const str4 = () => String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
  // some files are wrapped in RIFF (RMID): find the MThd chunk
  let start = 0;
  for (; start < Math.min(b.length - 4, 64); start++) if (b[start] === 0x4d && b[start + 1] === 0x54 && b[start + 2] === 0x68 && b[start + 3] === 0x64) break;
  pos = start;
  if (str4() !== 'MThd') throw new Error('This isn’t a MIDI file (no MThd header).');
  const hlen = dv.getUint32(pos + 4);
  const format = dv.getUint16(pos + 8);
  const ntracks = dv.getUint16(pos + 10);
  const division = dv.getUint16(pos + 12);
  if (division & 0x8000) throw new Error('This MIDI file uses SMPTE timecode, which isn’t supported — re-save it with beats (PPQ) timing.');
  const filePPQ = division || 480;
  const scale = PPQ / filePPQ;
  pos += 8 + hlen;
  const tracks = [];
  const tempos = [];
  const meters = [];
  let keySig = null;
  for (let ti = 0; ti < ntracks && pos + 8 <= b.length; ti++) {
    const id = str4();
    const len = dv.getUint32(pos + 4);
    pos += 8;
    const end = Math.min(b.length, pos + len);
    if (id !== 'MTrk') { pos = end; ti--; continue; }
    const tr = { name: '', notes: [], programs: {}, channels: new Set() };
    const open = new Map(); // `${ch}:${note}` → [{ tick, vel }]
    let tick = 0;
    let running = 0;
    const vlq = () => { let v = 0; let c; do { c = b[pos++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && pos < end); return v; };
    while (pos < end) {
      tick += vlq();
      let st = b[pos];
      if (st & 0x80) { pos++; if (st < 0xf0) running = st; } else st = running; // running status
      if (st === 0xff) {
        const type = b[pos++];
        const l = vlq();
        const d = b.subarray(pos, pos + l);
        if (type === 0x51 && l >= 3) tempos.push({ tick: Math.round(tick * scale), bpm: 60000000 / ((d[0] << 16) | (d[1] << 8) | d[2]) });
        else if (type === 0x58 && l >= 2) meters.push({ tick: Math.round(tick * scale), num: d[0], den: 2 ** d[1] });
        else if (type === 0x03 && !tr.name) tr.name = new TextDecoder('latin1').decode(d).trim();
        else if (type === 0x59 && l >= 2 && !keySig) { const sf = (d[0] << 24) >> 24; keySig = { sharps: sf, minor: d[1] === 1 }; }
        else if (type === 0x2f) { pos += l; break; }
        pos += l;
        continue;
      }
      if (st === 0xf0 || st === 0xf7) { const l = vlq(); pos += l; continue; }
      const type = st & 0xf0;
      const ch = st & 0x0f;
      const d1 = b[pos++];
      const d2 = type === 0xc0 || type === 0xd0 ? 0 : b[pos++];
      const t = Math.round(tick * scale);
      if (type === 0x90 && d2 > 0) {
        const k = `${ch}:${d1}`;
        if (!open.has(k)) open.set(k, []);
        open.get(k).push({ tick: t, vel: d2 });
        tr.channels.add(ch);
      } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
        const k = `${ch}:${d1}`;
        const q = open.get(k);
        if (q?.length) { const on = q.shift(); tr.notes.push({ ch, p: d1, v: on.vel, t: on.tick, d: Math.max(1, t - on.tick) }); }
      } else if (type === 0xc0) {
        if (tr.programs[ch] == null) tr.programs[ch] = d1;
      }
    }
    // notes never switched off end where the track does
    const tEnd = Math.round(tick * scale);
    for (const [k, q] of open) for (const on of q) { const [ch, p] = k.split(':').map(Number); tr.notes.push({ ch, p, v: on.vel, t: on.tick, d: Math.max(PPQ / 4, tEnd - on.tick) }); }
    tracks.push(tr);
    pos = end;
  }
  tempos.sort((a, b2) => a.tick - b2.tick);
  meters.sort((a, b2) => a.tick - b2.tick);
  return { format, tracks, tempos, meters, keySig };
}

const NAMES = ['Piano', 'Chromatic Perc', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth FX', 'Ethnic', 'Percussive', 'Sound FX'];
// closest DAWG HAUS sound for each General MIDI program (first one that exists wins)
const GM_TO_PRESET = (prog) => {
  const exact = {
    0: 'grand-piano', 1: 'grand-piano', 2: 'grand-piano', 3: 'honky-tonk', 4: 'rhodes', 5: 'dx-ep', 6: 'harpsichord', 7: 'harpsichord',
    11: 'vibraphone', 12: 'marimba', 13: 'xylophone', 21: 'harmonium', 22: 'harmonica', 24: 'guitar-nylon', 25: 'guitar-acoustic',
    32: 'bass-electric', 33: 'bass-electric', 34: 'bass-electric', 35: 'bass-electric', 36: 'bass-electric', 37: 'bass-electric', 38: 'moog-bass', 39: 'saw-bass',
    40: 'violin', 41: 'violin', 42: 'cello', 43: 'contrabass', 45: 'pizzicato', 46: 'harp', 56: 'trumpet', 57: 'trombone', 58: 'tuba', 60: 'french-horn',
    61: 'prophet-brass', 62: 'prophet-brass', 63: 'prophet-brass', 64: 'saxophone', 65: 'saxophone', 66: 'saxophone', 67: 'saxophone', 68: 'oboe', 70: 'bassoon', 71: 'clarinet',
    80: 'square-lead', 81: 'saw-lead', 88: 'juno-pad', 89: 'juno-pad', 90: 'saw-pad', 98: 'bell-lead',
  };
  const fam = ['grand-piano', 'vibraphone', 'organ', 'guitar-electric', 'bass-electric', 'string-section', 'string-section', 'trumpet', 'saxophone', 'flute', 'saw-lead', 'string-pad', 'synthwave-pad', 'harp', 'marimba', 'grand-piano'];
  const ok = (id) => id && PRESETS.some((p) => p.id === id);
  if (ok(exact[prog])) return exact[prog];
  if (ok(fam[prog >> 3])) return fam[prog >> 3];
  return 'grand-piano';
};

/** Group parsed notes into DAWG HAUS-style parts: one per (file track, channel); channel 10 = drums. */
export function midiParts(parsed) {
  const parts = [];
  parsed.tracks.forEach((tr, ti) => {
    for (const ch of [...tr.channels].sort((a, b) => a - b)) {
      const notes = tr.notes.filter((n) => n.ch === ch).sort((a, b) => a.t - b.t || a.p - b.p);
      if (!notes.length) continue;
      const drums = ch === 9;
      const prog = tr.programs[ch] ?? 0;
      const name = tr.name || (drums ? 'Drums' : NAMES[prog >> 3]) + (tr.channels.size > 1 && !drums ? ` (ch ${ch + 1})` : '');
      parts.push({ name: name.slice(0, 40), drums, preset: drums ? null : GM_TO_PRESET(prog), notes, track: ti });
    }
  });
  return parts;
}

/** Key from a MIDI key signature: { tonic (0..11), mode }. */
export function keyFromSig(ks) {
  if (!ks) return null;
  const majorTonic = ((ks.sharps * 7) % 12 + 12) % 12;
  return ks.minor ? { tonic: (majorTonic + 9) % 12, mode: 'minor' } : { tonic: majorTonic, mode: 'major' };
}
