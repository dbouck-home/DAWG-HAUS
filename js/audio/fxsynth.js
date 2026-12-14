// Sound-effect keyboards: every key in an octave is a different effect; higher octaves play it
// faster and brighter, lower octaves slower and darker. Everything is synthesized here (no samples).
//   Whooshes: one-shots that play out in full.
//   Rain: textures that keep going while the key is held and fade out when it's released.
import { detuneNow } from './bend.js';

export const FX_KEYS = {
  whoosh: [
    'Swoosh', 'Long swoosh', 'Riser', 'Downlifter', 'Reverse cymbal', 'Wind gust',
    'Fly-by', 'Whip', 'Sub drop', 'Impact boom', 'Laser zap', 'Airy whoosh',
  ],
  dj: [
    'Record scratch (stop!)', 'Baby scratch', 'Forward scratch', 'Chirp', 'Transformer', 'Scribble',
    'Tear', 'Crab', 'Long drag', 'Record stop', 'Rewind (spin-back)', 'Vinyl brake',
  ],
  lofi: [
    'Vinyl crackle', 'Tape hiss', 'Light rain', 'Rain on a window', 'Record scratch', 'Vinyl brake',
    'Tape stop', 'Rewind', 'Cassette click', 'Needle drop', 'Distant thunder', 'Radio static',
  ],
  rain: [
    'Light drizzle', 'Steady rain', 'Heavy downpour', 'Rain on a roof', 'Rain on a window', 'Distant thunder',
    'Thunder crack', 'Dripping', 'Puddle drops', 'Storm with wind', 'Rain on a tin roof', 'Soft rain bed',
  ],
};

export const fxKeyName = (preset, pitch) => FX_KEYS[preset.fx]?.[((pitch % 12) + 12) % 12] || '';

// ---------- noise buffers ----------
const caches = new WeakMap();
function cache(ctx) { let c = caches.get(ctx); if (!c) { c = new Map(); caches.set(ctx, c); } return c; }

function makeBuf(ctx, key, secs, fill) {
  const c = cache(ctx);
  if (!c.has(key)) {
    const len = Math.round(ctx.sampleRate * secs);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    fill(b.getChannelData(0), b.getChannelData(1), ctx.sampleRate, len);
    c.set(key, b);
  }
  return c.get(key);
}

const white = (ctx) => makeBuf(ctx, 'white', 3, (L, R) => { for (let i = 0; i < L.length; i++) { L[i] = Math.random() * 2 - 1; R[i] = Math.random() * 2 - 1; } });
function pink(ctx) {
  return makeBuf(ctx, 'pink', 4, (L, R) => {
    for (const d of [L, R]) {
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      }
    }
  });
}
function brown(ctx) {
  return makeBuf(ctx, 'brown', 4, (L, R) => {
    for (const d of [L, R]) { let x = 0; for (let i = 0; i < d.length; i++) { x = (x + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = x * 3.2; } }
  });
}

/** Add rain drops to a stereo buffer: count per second, each a tiny decaying burst (optionally pitched). */
function drops(L, R, sr, len, perSec, { amp = 0.5, decay = 0.002, tone = 0, toneDecay = 0.02, spread = 1, sizeVar = 1 } = {}) {
  const n = Math.round((perSec * len) / sr);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(Math.random() * len);
    const a = amp * (0.25 + Math.random() * sizeVar);
    const pan = 0.5 + (Math.random() - 0.5) * spread;
    const dl = Math.max(4, Math.round(decay * sr * (0.5 + Math.random())));
    const f = tone ? tone * (0.6 + Math.random() * 0.9) : 0;
    const tl = Math.round(toneDecay * sr);
    const end = Math.min(len, at + Math.max(dl * 6, tone ? tl * 5 : 0));
    for (let i = at; i < end; i++) {
      const j = i - at;
      let v = (Math.random() * 2 - 1) * Math.exp(-j / dl);
      if (f) v = v * 0.4 + Math.sin((2 * Math.PI * f * j) / sr) * Math.exp(-j / tl) * 0.8;
      v *= a;
      L[i] += v * (1 - pan) * 2 * 0.5 + v * 0.25;
      R[i] += v * pan * 2 * 0.5 + v * 0.25;
    }
  }
}
function lowpass(d, sr, fc) { const a = Math.exp((-2 * Math.PI * fc) / sr); let s = 0; for (let i = 0; i < d.length; i++) { s = (1 - a) * d[i] + a * s; d[i] = s; } }
function highpass(d, sr, fc) { const a = Math.exp((-2 * Math.PI * fc) / sr); let s = 0; for (let i = 0; i < d.length; i++) { s = (1 - a) * d[i] + a * s; d[i] -= s; } }

/** Looping rain textures (6 s, stereo). */
function rainLoop(ctx, v) {
  return makeBuf(ctx, `rain${v}`, 6, (L, R, sr, len) => {
    const bed = (kind, lvl, lp, hp) => {
      for (const d of [L, R]) {
        let b0 = 0, b1 = 0, x = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          if (kind === 'brown') { x = (x + 0.02 * w) / 1.02; d[i] += x * 3 * lvl; } else { b0 = 0.997 * b0 + w * 0.06; b1 = 0.96 * b1 + w * 0.3; d[i] += (b0 + b1 + w * 0.2) * 0.25 * lvl; }
        }
        if (lp) lowpass(d, sr, lp);
        if (hp) highpass(d, sr, hp);
      }
    };
    switch (v) {
      case 0: bed('pink', 0.25, 5000, 400); drops(L, R, sr, len, 35, { amp: 0.35, decay: 0.0015 }); break;
      case 1: bed('pink', 0.6, 7000, 250); drops(L, R, sr, len, 160, { amp: 0.3, decay: 0.0012 }); break;
      case 2: bed('pink', 1.3, 9000, 150); drops(L, R, sr, len, 500, { amp: 0.25, decay: 0.001 }); break;
      case 3: bed('brown', 0.5, 1500, 60); drops(L, R, sr, len, 120, { amp: 0.5, decay: 0.004 }); for (const d of [L, R]) lowpass(d, sr, 2500); break;
      case 4: bed('pink', 0.15, 4000, 800); drops(L, R, sr, len, 90, { amp: 0.6, decay: 0.0006 }); for (const d of [L, R]) highpass(d, sr, 1200); break;
      case 7: drops(L, R, sr, len, 3, { amp: 0.6, decay: 0.002, tone: 1400, toneDecay: 0.03, spread: 0.6 }); bed('pink', 0.05, 3000, 400); break;
      case 8: drops(L, R, sr, len, 9, { amp: 0.55, decay: 0.002, tone: 900, toneDecay: 0.04 }); bed('pink', 0.12, 4000, 300); break;
      case 9: bed('pink', 1.1, 8000, 150); bed('brown', 0.9, 600, 40); drops(L, R, sr, len, 400, { amp: 0.25, decay: 0.001 }); break;
      case 10: bed('pink', 0.2, 6000, 600); drops(L, R, sr, len, 140, { amp: 0.45, decay: 0.0008, tone: 3200, toneDecay: 0.006 }); break;
      default: bed('brown', 0.6, 2500, 80); bed('pink', 0.25, 4000, 300); break; // 11: soft bed
    }
    // seamless loop: crossfade the last 0.3 s into the start
    const xf = Math.round(0.3 * sr);
    for (const d of [L, R]) for (let i = 0; i < xf; i++) { const g = i / xf; d[i] = d[i] * g + d[len - xf + i] * (1 - g); }
    let pk = 0;
    for (const d of [L, R]) for (let i = 0; i < len - xf; i++) pk = Math.max(pk, Math.abs(d[i]));
    for (const d of [L, R]) for (let i = 0; i < len; i++) d[i] *= 0.8 / (pk || 1);
  });
}

/** Thunder one-shots (5–8 s). */
function thunder(ctx, close) {
  return makeBuf(ctx, close ? 'thunderClose' : 'thunderFar', close ? 7 : 8, (L, R, sr, len) => {
    for (const d of [L, R]) {
      let x = 0;
      // a crack, then rolling rumbles
      const crackEnd = close ? Math.round(0.35 * sr) : 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        x = (x + 0.04 * (Math.random() * 2 - 1)) / 1.04;
        const roll = 0.6 + 0.4 * Math.sin(t * 2.1 + Math.sin(t * 0.7) * 3) * Math.sin(t * 5.3);
        const env = (close ? Math.min(1, t / 0.02) : Math.min(1, t / 0.6)) * Math.exp(-t / (close ? 2.2 : 2.8));
        d[i] = x * 4 * roll * env;
        if (i < crackEnd) d[i] += (Math.random() * 2 - 1) * Math.exp(-i / (0.06 * sr)) * 0.9;
      }
      lowpass(d, sr, close ? 1800 : 500);
    }
    let pk = 0;
    for (const d of [L, R]) for (const v of d) pk = Math.max(pk, Math.abs(v));
    for (const d of [L, R]) for (let i = 0; i < len; i++) d[i] *= 0.9 / (pk || 1);
  });
}

// ---------- turntable scratching ----------
// A source sound is "played" by a hand-moved record: out(t) = source(position(t)). Moving backwards plays it
// in reverse, speed changes the pitch, and the crossfader cuts it in and out — all rendered here.

/** The classic "Ahh" vocal stab: a buzzy voice through three vowel formants. */
function ahhSource(sr) {
  const len = Math.round(1.4 * sr);
  const d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f0 = 150 * (1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * t)) * (1 - 0.06 * t);
    ph += f0 / sr; ph -= Math.floor(ph);
    d[i] = (2 * ph - 1) * Math.min(1, t / 0.02) * Math.exp(-t / 1.1);
  }
  const out = new Float32Array(len);
  for (const [f, bw, g] of [[750, 90, 1], [1200, 110, 0.6], [2600, 160, 0.25]]) {
    const r = Math.exp((-Math.PI * bw) / sr), c = 2 * r * Math.cos((2 * Math.PI * f) / sr);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) { const y = d[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] += y * g * (1 - r); }
  }
  let pk = 0; for (const v of out) pk = Math.max(pk, Math.abs(v));
  for (let i = 0; i < len; i++) out[i] /= pk || 1;
  return out;
}

/** A little 2-bar groove (kick, snare, bass and a chord stab) for record stops and spin-backs. */
function grooveSource(sr) {
  const bpm = 96, beat = 60 / bpm, len = Math.round(8 * beat * sr);
  const d = new Float32Array(len);
  for (let b = 0; b < 8; b++) {
    const at = Math.round(b * beat * sr);
    // kick on 1 and 3, snare on 2 and 4
    for (let j = 0; j < sr * 0.35 && at + j < len; j++) {
      const t = j / sr;
      if (b % 2 === 0) d[at + j] += Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t / 0.04)) * t) * Math.exp(-t / 0.18) * 0.9;
      else d[at + j] += (Math.random() * 2 - 1) * Math.exp(-t / 0.09) * 0.45 + Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.05) * 0.3;
    }
    // bass + chord stab on the off-beat
    const off = at + Math.round(beat * 0.5 * sr);
    const root = [55, 55, 65.4, 73.4][Math.floor(b / 2)];
    for (let j = 0; j < sr * beat * 0.45 && off + j < len; j++) {
      const t = j / sr, e = Math.exp(-t / 0.25);
      d[off + j] += Math.sin(2 * Math.PI * root * t) * e * 0.5;
      for (const m of [4, 5, 6]) d[off + j] += Math.sin(2 * Math.PI * root * m * t) * e * 0.1;
    }
  }
  return d;
}

/** Render a scratch: pos(t) in seconds of source, fader(t) 0..1, over `secs`. */
function renderScratch(src, sr, secs, pos, fader = () => 1, noise = 0.02) {
  const len = Math.round(secs * sr);
  const L = new Float32Array(len);
  let prev = pos(0);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const p = pos(t) * sr;
    const speed = Math.abs(p - prev); // samples of record per sample of time
    prev = p;
    const k = Math.floor(p), f = p - k;
    const a = src[Math.max(0, Math.min(src.length - 1, k))] || 0, b = src[Math.max(0, Math.min(src.length - 1, k + 1))] || 0;
    let v = a + (b - a) * f;
    // a nearly-still record is quiet and dull; fast moves are loud and bright
    const motion = Math.min(1, speed * 1.4);
    lp += (v - lp) * (0.08 + 0.9 * motion);
    v = lp * Math.min(1, 0.15 + motion);
    v += (Math.random() * 2 - 1) * noise * (0.3 + motion); // needle noise
    L[i] = v * fader(t);
  }
  // tiny fades so cuts don't click
  for (let i = 0; i < 64 && i < len; i++) { L[i] *= i / 64; L[len - 1 - i] *= i / 64; }
  return L;
}

function djBuf(ctx, v) {
  return makeBuf(ctx, `dj${v}`, 3, (L, R, sr, len) => {
    const c = cache(ctx);
    if (!c.has('ahh')) c.set('ahh', ahhSource(sr));
    if (!c.has('groove')) c.set('groove', grooveSource(sr));
    const ahh = c.get('ahh'), groove = c.get('groove');
    const cos = (t, f) => (1 - Math.cos(2 * Math.PI * f * t)) / 2;
    const fwd = (t, f) => Math.sin(2 * Math.PI * f * t) >= 0; // moving forward in a back-and-forth
    let out, secs;
    switch (v) {
      case 0: { // the "record scratch" freeze-frame: music, then a sharp back-and-forth drag, then silence
        secs = 1.3;
        out = renderScratch(groove, sr, secs, (t) => (t < 0.45 ? t : t < 0.62 ? 0.45 - (t - 0.45) * 2.2 : t < 0.78 ? 0.076 + (t - 0.62) * 3.2 : 0.588),
          (t) => (t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.03)), 0.04);
        break;
      }
      case 1: secs = 1; out = renderScratch(ahh, sr, secs, (t) => 0.05 + 0.32 * cos(t, 2.5)); break; // baby
      case 2: secs = 1; out = renderScratch(ahh, sr, secs, (t) => 0.05 + 0.32 * cos(t, 2.5), (t) => (fwd(t, 2.5) ? 1 : 0)); break; // forward
      case 3: secs = 1; out = renderScratch(ahh, sr, secs, (t) => 0.05 + 0.3 * cos(t, 3), (t) => { const ph = (t * 3) % 1; return ph < 0.25 ? 1 : 0; }); break; // chirp
      case 4: secs = 1.2; out = renderScratch(ahh, sr, secs, (t) => 0.05 + 0.5 * cos(t, 0.85), (t) => (Math.floor(t * 14) % 2 ? 0 : 1)); break; // transformer
      case 5: secs = 0.9; out = renderScratch(ahh, sr, secs, (t) => 0.12 + 0.03 * Math.sin(2 * Math.PI * 22 * t) + 0.15 * t); break; // scribble
      case 6: secs = 1; out = renderScratch(ahh, sr, secs, (t) => { const ph = (t * 2) % 1; return 0.05 + (ph < 0.2 ? ph * 1 : ph < 0.32 ? 0.2 : ph < 0.5 ? 0.2 + (ph - 0.32) * 1.1 : 0.4 - (ph - 0.5) * 0.7); }); break; // tear
      case 7: secs = 1; out = renderScratch(ahh, sr, secs, (t) => 0.05 + 0.35 * cos(t, 1.5), (t) => (fwd(t, 1.5) ? (Math.floor(t * 24) % 2 ? 0 : 1) : 0)); break; // crab
      case 8: secs = 1.6; out = renderScratch(ahh, sr, secs, (t) => (t < 1.1 ? 0.04 + t * 0.55 : 0.645 - (t - 1.1) * 1.2)); break; // long drag
      case 9: { // record stop: the turntable winds down
        secs = 2.6; const T = 1.4, s0 = 0.9;
        out = renderScratch(groove, sr, secs, (t) => (t < s0 ? t : t < s0 + T ? s0 + (t - s0) - ((t - s0) ** 2) / (2 * T) : s0 + T / 2), (t) => (t < s0 + T + 0.05 ? 1 : 0), 0.015);
        break;
      }
      case 10: { // spin-back: music, then the record is spun backwards fast
        secs = 1.8; const s0 = 0.9;
        out = renderScratch(groove, sr, secs, (t) => (t < s0 ? t + 0.6 : Math.max(0, s0 + 0.6 - (t - s0) * 1.8 - (t - s0) ** 2 * 2)), (t) => Math.max(0, 1 - Math.max(0, t - s0 - 0.6) / 0.25), 0.03);
        break;
      }
      default: { // vinyl brake: a quick stop
        secs = 1.5; const T = 0.45, s0 = 0.8;
        out = renderScratch(groove, sr, secs, (t) => (t < s0 ? t : t < s0 + T ? s0 + (t - s0) - ((t - s0) ** 2) / (2 * T) : s0 + T / 2), (t) => (t < s0 + T + 0.03 ? 1 : 0), 0.015);
      }
    }
    let pk = 0; for (const x of out) pk = Math.max(pk, Math.abs(x));
    const n = Math.min(len, out.length);
    for (let i = 0; i < n; i++) { const x = (out[i] / (pk || 1)) * 0.85; L[i] = x; R[i] = x; }
    void secs;
  });
}

// ---------- lo-fi textures ----------
function crackleLoop(ctx) {
  return makeBuf(ctx, 'vinyl', 6, (L, R, sr, len) => {
    // warm surface rumble + soft hiss + random pops and ticks, slightly different per side
    for (const [d, seed] of [[L, 0], [R, 1]]) {
      let x = 0, hs = 0;
      for (let i = 0; i < len; i++) { x = (x + 0.01 * (Math.random() * 2 - 1)) / 1.01; hs = 0.9 * hs + 0.1 * (Math.random() * 2 - 1); d[i] = x * 0.6 + hs * 0.05; }
      for (let k = 0; k < 260 + seed * 20; k++) {
        const at = Math.floor(Math.random() * (len - 400));
        const big = Math.random() < 0.08;
        const a = (big ? 0.9 : 0.12 + Math.random() * 0.3) * (Math.random() < 0.5 ? -1 : 1);
        const w = big ? 6 + Math.random() * 14 : 1 + Math.random() * 4;
        for (let j = 0; j < w * 6; j++) d[at + j] += a * Math.exp(-j / w) * (j % 2 ? -0.5 : 1);
      }
      lowpass(d, sr, 7000);
    }
    // a slow "rotation" wobble in level, like a record going round (33⅓ rpm ≈ 0.55 Hz)
    for (let i = 0; i < len; i++) { const m = 0.85 + 0.15 * Math.sin((2 * Math.PI * 0.55 * i) / sr); L[i] *= m; R[i] *= m; }
    const xf = Math.round(0.2 * sr);
    for (const d of [L, R]) for (let i = 0; i < xf; i++) { const g = i / xf; d[i] = d[i] * g + d[len - xf + i] * (1 - g); }
    let pk = 0; for (const d of [L, R]) for (const v of d) pk = Math.max(pk, Math.abs(v));
    for (const d of [L, R]) for (let i = 0; i < len; i++) d[i] *= 0.8 / (pk || 1);
  });
}
function hissLoop(ctx) {
  return makeBuf(ctx, 'hiss', 5, (L, R, sr, len) => {
    for (const d of [L, R]) {
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      highpass(d, sr, 2500); lowpass(d, sr, 11000);
    }
    for (let i = 0; i < len; i++) { const m = 0.9 + 0.1 * Math.sin((2 * Math.PI * 0.3 * i) / sr); L[i] *= 0.5 * m; R[i] *= 0.5 * m; }
    const xf = Math.round(0.2 * sr);
    for (const d of [L, R]) for (let i = 0; i < xf; i++) { const g = i / xf; d[i] = d[i] * g + d[len - xf + i] * (1 - g); }
  });
}
function oneShot(ctx, key, secs, gen) {
  return makeBuf(ctx, key, secs, (L, R, sr, len) => {
    gen(L, sr, len);
    let pk = 0; for (const v of L) pk = Math.max(pk, Math.abs(v));
    for (let i = 0; i < len; i++) { L[i] *= 0.85 / (pk || 1); R[i] = L[i]; }
  });
}
// cassette deck button: a plastic click, the mechanism clunk, then motor whirr
const cassetteClick = (ctx) => oneShot(ctx, 'cassette', 0.9, (d, sr, len) => {
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let v = 0;
    if (t < 0.012) v += (Math.random() * 2 - 1) * Math.exp(-t / 0.002);
    if (t > 0.07 && t < 0.2) { const u = t - 0.07; v += (Math.random() * 2 - 1) * Math.exp(-u / 0.012) * 0.8 + Math.sin(2 * Math.PI * 180 * u) * Math.exp(-u / 0.03) * 0.6; }
    if (t > 0.12) { const u = t - 0.12; v += Math.sin(2 * Math.PI * (95 + 6 * Math.sin(2 * Math.PI * 9 * u)) * u) * 0.08 * Math.min(1, u / 0.1) * Math.exp(-u / 0.6); }
    d[i] = v;
  }
  lowpass(d, sr, 6000);
});
// needle drop: thump of the stylus landing, a scrape, then crackle
const needleDrop = (ctx) => oneShot(ctx, 'needle', 2.2, (d, sr, len) => {
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let v = Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t / 0.05) * 0.9 + (Math.random() * 2 - 1) * Math.exp(-t / 0.01) * 0.6;
    if (t > 0.03 && t < 0.4) v += (Math.random() * 2 - 1) * 0.2 * Math.sin(Math.PI * (t - 0.03) / 0.37);
    if (t > 0.25) v += (Math.random() < 0.0009 ? (Math.random() < 0.5 ? -1 : 1) * 0.5 : 0) + (Math.random() * 2 - 1) * 0.03;
    d[i] = v;
  }
  lowpass(d, sr, 6500);
});
// radio being tuned: static sweeping through squeals and half-heard stations
const radioStatic = (ctx) => oneShot(ctx, 'radio', 2.6, (d, sr, len) => {
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = 600 + 2200 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.45 * t + 1)) ;
    ph += f / sr;
    const squeal = Math.sin(2 * Math.PI * ph) * 0.25 * Math.max(0, Math.sin(2 * Math.PI * 1.3 * t)) ** 6;
    const station = Math.sin(2 * Math.PI * 220 * t) * Math.sin(2 * Math.PI * 3 * t) * 0.3 * Math.exp(-((t - 1.5) ** 2) / 0.02);
    d[i] = (Math.random() * 2 - 1) * 0.5 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.8 * t)) + squeal + station;
  }
  for (let i = 0; i < len; i++) d[i] *= Math.min(1, i / (0.05 * sr)) * Math.min(1, (len - i) / (0.3 * sr));
  highpass(d, sr, 300); lowpass(d, sr, 4500);
});

export class FxSynth {
  constructor(ctx, preset, output) {
    this.ctx = ctx;
    this.preset = preset;
    this.output = output;
    this.voices = [];
    this.sustain = false;
    this.sustained = new Set();
    this.tuning = null;
  }

  get ready() { return true; }
  setPreset(pr) { this.preset = pr; }
  setBend() {}

  noteOn(pitch, velocity = 100, time = this.ctx.currentTime) {
    const ctx = this.ctx;
    const t = Math.max(time, ctx.currentTime);
    const pr = this.preset;
    const vel = Math.max(0.05, velocity / 127);
    const v = ((pitch % 12) + 12) % 12;
    // C4 octave = normal; each octave up is 1.4× faster/brighter, down is slower/darker
    const oct = Math.floor(pitch / 12) - 5;
    const speed = Math.pow(1.4, oct);
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const out = ctx.createGain();
    out.gain.value = pr.gain * vel;
    const bright = ctx.createBiquadFilter();
    bright.type = 'lowpass';
    bright.frequency.value = pr.cutoff || 18000;
    amp.connect(bright).connect(out).connect(this.output);
    const stops = [];
    const voice = { pitch, start: t, amp, out, stops, releasedAt: null, held: false };
    const build = pr.fx === 'rain' ? this.rain : pr.fx === 'dj' ? this.dj : pr.fx === 'lofi' ? this.lofi : this.whoosh;
    const len = build.call(this, v, t, speed, amp, stops, vel, voice);
    voice.end = len ? t + len : null;
    voice.held = !len; // textures (len 0) play until the key is let go
    if (len) {
      // one-shots tidy themselves up
      for (const s of stops) { try { s.stop(t + len + 0.1); } catch { /* ignore */ } }
      setTimeout(() => this.cleanup(voice), (t - ctx.currentTime + len + 0.3) * 1000);
    }
    this.voices.push(voice);
    return voice;
  }

  src(buf, t, { loop = false, rate = 1, offset = 0 } = {}) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = loop;
    s.playbackRate.value = rate;
    s.start(t, offset % buf.duration);
    return s;
  }

  // ---------- whooshes (one-shots) ----------
  whoosh(v, t, speed, amp, stops, vel) {
    const ctx = this.ctx;
    const nz = this.src(white(ctx), t, { loop: true, offset: Math.random() * 2 });
    stops.push(nz);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const panner = ctx.createStereoPanner();
    nz.connect(bp).connect(panner).connect(amp);
    const g = amp.gain;
    const f = bp.frequency;
    const sweep = (pts) => { f.setValueAtTime(pts[0][1], t); for (const [at, hz] of pts.slice(1)) f.exponentialRampToValueAtTime(hz * Math.sqrt(speed), t + at / speed); };
    const env = (pts) => { g.setValueAtTime(0, t); for (const [at, lv] of pts) g.linearRampToValueAtTime(lv, t + at / speed); };
    const tone = (type, from, to, dur, lvl, shape = 'exp') => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(from, t);
      if (shape === 'exp') o.frequency.exponentialRampToValueAtTime(to, t + dur / speed); else o.frequency.linearRampToValueAtTime(to, t + dur / speed);
      o.detune.value = detuneNow(this);
      const og = ctx.createGain(); og.gain.value = lvl;
      o.connect(og).connect(amp); o.start(t); stops.push(o);
      return og;
    };
    let len;
    switch (v) {
      case 0: bp.Q.value = 1.5; sweep([[0, 300], [0.35, 3500], [0.7, 600]]); env([[0.3, 1], [0.7, 0]]); panner.pan.setValueAtTime(-0.6, t); panner.pan.linearRampToValueAtTime(0.6, t + 0.7 / speed); len = 0.75; break;
      case 1: bp.Q.value = 1.2; sweep([[0, 250], [1, 4000], [1.8, 500]]); env([[0.9, 1], [1.8, 0]]); panner.pan.setValueAtTime(0.7, t); panner.pan.linearRampToValueAtTime(-0.7, t + 1.8 / speed); len = 1.9; break;
      case 2: { bp.Q.value = 2; sweep([[0, 200], [3, 9000]]); env([[0.2, 0.15], [2.9, 1], [3, 0]]); const og = tone('sawtooth', 110, 880, 3, 0.12); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.14, t + 2.9 / speed); og.gain.linearRampToValueAtTime(0, t + 3 / speed); len = 3.1; break; }
      case 3: { bp.Q.value = 1.5; sweep([[0, 8000], [2.5, 150]]); env([[0.01, 1], [2.5, 0]]); const og = tone('sine', 700, 60, 2.5, 0.25); og.gain.setValueAtTime(0.25, t); og.gain.linearRampToValueAtTime(0, t + 2.5 / speed); len = 2.6; break; }
      case 4: bp.type = 'highpass'; bp.Q.value = 0.7; f.setValueAtTime(3000, t); g.setValueAtTime(0.0001, t); g.exponentialRampToValueAtTime(0.75, t + 1.6 / speed); g.linearRampToValueAtTime(0, t + 1.62 / speed); len = 1.7; break;
      case 5: { bp.type = 'lowpass'; bp.Q.value = 3; f.setValueAtTime(400, t); const l = ctx.createOscillator(); l.frequency.value = 0.8 * speed; const lg = ctx.createGain(); lg.gain.value = 500; l.connect(lg).connect(f); l.start(t); stops.push(l); env([[0.6, 0.8], [1.6, 1], [3, 0]]); len = 3.1; break; }
      case 6: { bp.Q.value = 1; sweep([[0, 500], [0.6, 5000], [1.2, 400]]); env([[0.6, 1], [1.2, 0]]); panner.pan.setValueAtTime(-1, t); panner.pan.linearRampToValueAtTime(1, t + 1.2 / speed); const og = tone('triangle', 420, 260, 1.2, 0.2, 'lin'); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.25, t + 0.6 / speed); og.gain.linearRampToValueAtTime(0, t + 1.2 / speed); len = 1.3; break; }
      case 7: bp.Q.value = 2.5; sweep([[0, 1200], [0.12, 7000], [0.25, 2000]]); env([[0.1, 1], [0.25, 0]]); len = 0.3; break;
      case 8: { nz.disconnect(); const og = tone('sine', 140, 28, 1.8, 1); og.gain.setValueAtTime(0, t); g.setValueAtTime(1, t); og.gain.linearRampToValueAtTime(0.9, t + 0.01); og.gain.linearRampToValueAtTime(0, t + 1.8 / speed); len = 1.9; break; }
      case 9: { bp.type = 'lowpass'; bp.Q.value = 0.7; f.setValueAtTime(5000, t); f.exponentialRampToValueAtTime(200, t + 0.6 / speed); g.setValueAtTime(0.75, t); g.exponentialRampToValueAtTime(0.001, t + 2 / speed); const og = tone('sine', 90, 35, 1.5, 0.9); og.gain.setTargetAtTime(0, t, 0.5 / speed); len = 2.1; break; }
      case 10: { nz.disconnect(); g.setValueAtTime(1, t); g.exponentialRampToValueAtTime(0.001, t + 0.5 / speed); tone('square', 2400, 120, 0.5, 0.45); tone('sine', 3000, 200, 0.45, 0.55); len = 0.55; break; }
      default: { bp.Q.value = 6; sweep([[0, 600], [1.2, 2400], [2.4, 700]]); env([[1.2, 1.4], [2.4, 0]]); const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.Q.value = 8; bp2.frequency.value = 1500 * Math.sqrt(speed); nz.connect(bp2).connect(amp); len = 2.5; break; }
    }
    return len / speed + 0.05;
  }

  // ---------- DJ scratches (one-shots) ----------
  dj(v, t, speed, amp, stops) {
    const buf = djBuf(this.ctx, v);
    // higher octaves = faster hands, lower = slower (pitch follows, like a real record)
    const rate = Math.min(2, Math.max(0.5, speed));
    const s = this.src(buf, t, { rate });
    s.connect(amp);
    stops.push(s);
    amp.gain.setValueAtTime(1, t);
    return buf.duration / rate;
  }

  // ---------- lo-fi (textures held, the rest one-shots) ----------
  lofi(v, t, speed, amp, stops, vel, voice) {
    const ctx = this.ctx;
    const held = (buf, rate = 1) => {
      const s = this.src(buf, t, { loop: true, rate, offset: Math.random() * 4 });
      s.connect(amp); stops.push(s);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(1, t + (this.preset.attack ?? 0.6));
      return 0;
    };
    const shot = (buf, rate = 1) => {
      const s = this.src(buf, t, { rate });
      s.connect(amp); stops.push(s);
      amp.gain.setValueAtTime(1, t);
      return buf.duration / rate;
    };
    const r = Math.min(1.6, Math.max(0.65, Math.sqrt(speed)));
    switch (v) {
      case 0: return held(crackleLoop(ctx));
      case 1: return held(hissLoop(ctx));
      case 2: return held(rainLoop(ctx, 0), r);
      case 3: return held(rainLoop(ctx, 4), r);
      case 4: return shot(djBuf(ctx, 0), r);
      case 5: return shot(djBuf(ctx, 11), r);
      case 6: return shot(djBuf(ctx, 9), r);
      case 7: return shot(djBuf(ctx, 10), r);
      case 8: return shot(cassetteClick(ctx), r);
      case 9: return shot(needleDrop(ctx), r);
      case 10: return shot(thunder(ctx, false), r);
      default: return shot(radioStatic(ctx), r);
    }
  }

  // ---------- rain (held textures) ----------
  rain(v, t, speed, amp, stops) {
    const ctx = this.ctx;
    const g = amp.gain;
    if (v === 5 || v === 6) { // thunder: one-shots
      const s = this.src(thunder(ctx, v === 6), t, { rate: Math.min(1.6, Math.max(0.6, speed)) });
      s.connect(amp);
      stops.push(s);
      g.setValueAtTime(1, t);
      return s.buffer.duration / s.playbackRate.value;
    }
    const s = this.src(rainLoop(ctx, v), t, { loop: true, rate: Math.min(1.5, Math.max(0.7, Math.sqrt(speed))), offset: Math.random() * 5 });
    s.connect(amp);
    stops.push(s);
    // rain fades in, keeps going while held
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(1, t + (this.preset.attack ?? 0.8));
    return 0;
  }

  noteOff(pitch, time = this.ctx.currentTime, live = false) {
    for (const v of this.voices) {
      if (v.pitch !== pitch || v.releasedAt || v.start > time || !v.held || v.end) continue;
      if (live && this.sustain) { this.sustained.add(v); continue; }
      this.release(v, time);
    }
  }

  release(v, time) {
    const t = Math.max(time, this.ctx.currentTime, v.start + 0.01);
    const r = this.preset.release ?? 1.2;
    v.releasedAt = t;
    const g = v.amp.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, r / 4);
    for (const s of v.stops) { try { s.stop(t + r * 1.8); } catch { /* ignore */ } }
    setTimeout(() => this.cleanup(v), (t - this.ctx.currentTime + r * 1.8 + 0.2) * 1000);
  }

  setSustain(on) {
    this.sustain = on;
    if (!on) { const now = this.ctx.currentTime; for (const v of this.sustained) if (!v.releasedAt) this.release(v, now); this.sustained.clear(); }
  }

  cleanup(v) {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    this.sustained.delete(v);
    try { v.out.disconnect(); } catch { /* ignore */ }
  }

  kill(v) {
    const now = this.ctx.currentTime;
    try { v.amp.gain.cancelScheduledValues(0); v.amp.gain.setValueAtTime(v.amp.gain.value, now); v.amp.gain.linearRampToValueAtTime(0, now + 0.03); } catch { /* ignore */ }
    for (const s of v.stops) { try { s.stop(now + 0.05); } catch { /* ignore */ } }
    v.releasedAt = v.releasedAt || now;
    setTimeout(() => this.cleanup(v), 100);
  }

  allNotesOff() { for (const v of [...this.voices]) this.kill(v); this.sustained.clear(); }
  dispose() { this.allNotesOff(); }
}

void pink; void brown;
