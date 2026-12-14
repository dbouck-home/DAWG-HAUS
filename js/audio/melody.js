// Melody → notes: follow the pitch of a single-voice recording (singing, humming, whistling, a bass line or a
// lead guitar) and cut it into notes. Works on one note at a time — chords won't come out right.
import { yinHz } from '../ui/tuner.js';

/**
 * data: Float32Array (mono), sr: sample rate.
 * Returns [{ start, end (seconds), p (MIDI note), v (velocity) }].
 */
export function melodyToNotes(data, sr, { minHz = 55, maxHz = 1400, minNoteMs = 70, a4 = 440 } = {}) {
  // work at ~11 kHz: plenty for pitch, and fast
  const f = Math.max(1, Math.floor(sr / 11025));
  const sr2 = sr / f;
  const n2 = Math.floor(data.length / f);
  const x = new Float32Array(n2);
  let peak = 0;
  for (let i = 0; i < n2; i++) {
    let s = 0;
    for (let j = 0; j < f; j++) s += data[i * f + j];
    x[i] = s / f;
    const a = Math.abs(x[i]); if (a > peak) peak = a;
  }
  if (peak < 1e-4) return [];
  const g = 0.9 / peak;
  for (let i = 0; i < n2; i++) x[i] *= g;

  const hop = Math.round(sr2 * 0.01); // 10 ms
  const win = Math.max(256, Math.round(sr2 / minHz) * 2 + 64);
  const frames = [];
  for (let s = 0; s + win <= n2; s += hop) {
    const fr = x.subarray(s, s + win);
    let e = 0;
    for (let i = 0; i < hop * 2 && i < fr.length; i++) e += fr[i] * fr[i];
    const rms = Math.sqrt(e / Math.min(fr.length, hop * 2));
    const hz = rms > 0.02 ? yinHz(fr, sr2, minHz, maxHz, 0.15) : null;
    frames.push({ t: s / sr2, rms, m: hz ? 69 + 12 * Math.log2(hz / a4) : null });
  }
  // smooth the pitch track (median of 5) to remove octave blips
  const med = frames.map((fr, i) => {
    if (fr.m == null) return null;
    const w = [];
    for (let k = i - 2; k <= i + 2; k++) if (frames[k]?.m != null) w.push(frames[k].m);
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });

  const notes = [];
  let cur = null;
  let off = 0, away = 0;
  const close = (endT) => {
    if (!cur) return;
    const ps = cur.ms.map(Math.round).sort((a, b) => a - b);
    const p = ps[Math.floor(ps.length / 2)];
    if ((endT - cur.start) * 1000 >= minNoteMs) {
      const db = 20 * Math.log10(Math.max(1e-4, cur.peak));
      notes.push({ start: cur.start, end: endT, p, v: Math.round(Math.max(30, Math.min(120, 120 + db * 2.2))) });
    }
    cur = null;
  };
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    const m = med[i];
    if (m == null) {
      if (cur && ++off >= 3) close(frames[i - off + 1].t);
      continue;
    }
    off = 0;
    // a sharp rise in loudness = a new note on the same pitch (re-picked string, new syllable)
    const prevMin = Math.min(...frames.slice(Math.max(0, i - 4), i).map((q) => q.rms), Infinity);
    const onset = cur && fr.rms > 0.05 && fr.rms > prevMin * 2.2 && i - cur.i0 > 5;
    if (!cur) { cur = { start: fr.t, ms: [m], peak: fr.rms, i0: i, pitch: m }; away = 0; continue; }
    if (Math.abs(m - cur.pitch) >= 0.6) away++; else away = 0;
    if (away >= 4 || onset) {
      const startT = onset ? fr.t : frames[i - away + 1].t;
      // frames that already wandered off belong to the next note
      cur.ms = cur.ms.slice(0, cur.ms.length - (onset ? 0 : away - 1));
      close(startT);
      cur = { start: startT, ms: [m], peak: fr.rms, i0: i, pitch: m };
      away = 0;
      continue;
    }
    cur.ms.push(m);
    if (cur.ms.length <= 6) cur.pitch = cur.ms.reduce((a, b) => a + b, 0) / cur.ms.length;
    if (fr.rms > cur.peak) cur.peak = fr.rms;
  }
  if (cur) close(frames[frames.length - 1].t + 0.01);
  return notes;
}
