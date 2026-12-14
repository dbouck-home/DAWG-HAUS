// Offline processing of recordings: reverse, normalize, find silences, time-stretch and pitch-shift.
// Everything works on mono Float32Arrays (that is how DAWG HAUS stores takes).

export function reverse(data) {
  const out = new Float32Array(data.length);
  for (let i = 0, n = data.length; i < n; i++) out[i] = data[n - 1 - i];
  return out;
}

/** Scale so the loudest peak sits at `target` (0.89 ≈ −1 dBFS). */
export function normalize(data, target = 0.89) {
  let pk = 0;
  for (const v of data) { const a = Math.abs(v); if (a > pk) pk = a; }
  if (pk < 1e-6) return data.slice();
  const k = target / pk;
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] * k;
  return out;
}

/**
 * Sounding regions of a recording: [{ start, end }] in seconds, with silences shorter than `minGap`
 * kept inside a region and a little padding so word endings aren't clipped.
 */
export function soundRegions(data, sr, { thresholdDb = -45, minGap = 0.35, minLen = 0.08, pad = 0.04 } = {}) {
  const win = Math.round(sr * 0.01);
  const thr = Math.pow(10, thresholdDb / 20);
  let pk = 0;
  for (const v of data) pk = Math.max(pk, Math.abs(v));
  const level = thr * Math.max(pk, 0.05);
  const loud = [];
  for (let i = 0; i < data.length; i += win) {
    let m = 0;
    for (let j = i; j < Math.min(data.length, i + win); j++) m = Math.max(m, Math.abs(data[j]));
    loud.push(m > level);
  }
  const regions = [];
  let s = -1, lastLoud = -1;
  for (let k = 0; k < loud.length; k++) {
    if (loud[k]) {
      if (s < 0) s = k;
      else if ((k - lastLoud) * 0.01 > minGap) { regions.push([s, lastLoud]); s = k; }
      lastLoud = k;
    }
  }
  if (s >= 0) regions.push([s, lastLoud]);
  const dur = data.length / sr;
  return regions
    .map(([a, b]) => ({ start: Math.max(0, a * 0.01 - pad), end: Math.min(dur, (b + 1) * 0.01 + pad) }))
    .filter((r) => r.end - r.start >= minLen);
}

/**
 * Time-stretch without changing pitch (WSOLA). factor > 1 = longer/slower, < 1 = shorter/faster.
 * Overlapping windows are re-spaced; each is nudged (±12 ms) to line up with the previous one so the sound stays smooth.
 */
export function timeStretch(data, sr, factor) {
  if (Math.abs(factor - 1) < 1e-4) return data.slice();
  const N = Math.round(sr * 0.046) & ~1; // ~46 ms windows
  const Hs = N / 2; // output hop
  const Ha = Hs / factor; // input hop
  const tol = Math.round(sr * 0.012);
  const outLen = Math.round(data.length * factor) + N;
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const get = (i) => (i >= 0 && i < data.length ? data[i] : 0);
  let prevIn = 0; // where the last window was taken from
  const step = 2, corrLen = Math.min(N / 2, Math.round(sr * 0.015));
  for (let k = 0, outPos = 0; outPos < outLen - N; k++, outPos += Hs) {
    const nominal = Math.round(k * Ha);
    let best = nominal;
    if (k > 0) {
      // the natural continuation of the previous window, Hs samples on
      const nat = prevIn + Hs;
      let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += step) {
        const cand = nominal + d;
        let c = 0;
        for (let i = 0; i < corrLen; i += 4) c += get(cand + i) * get(nat + i);
        if (c > bestC) { bestC = c; best = cand; }
      }
    }
    if (best >= data.length) break;
    for (let i = 0; i < N; i++) { out[outPos + i] += get(best + i) * win[i]; norm[outPos + i] += win[i]; }
    prevIn = best;
  }
  const len = Math.round(data.length * factor);
  const res = new Float32Array(len);
  for (let i = 0; i < len; i++) res[i] = norm[i] > 1e-3 ? out[i] / norm[i] : out[i];
  return res;
}

/** Linear-interpolation resample to `newLen` samples. */
function resample(data, newLen) {
  const out = new Float32Array(newLen);
  const r = (data.length - 1) / Math.max(1, newLen - 1);
  for (let i = 0; i < newLen; i++) {
    const p = i * r, k = Math.floor(p), f = p - k;
    out[i] = data[k] + ((data[k + 1] ?? data[k]) - data[k]) * f;
  }
  return out;
}

/** Shift pitch by `semis` semitones without changing length (stretch, then resample back). */
export function pitchShift(data, sr, semis) {
  if (!semis) return data.slice();
  const ratio = Math.pow(2, semis / 12);
  const stretched = timeStretch(data, sr, ratio);
  return resample(stretched, data.length);
}
