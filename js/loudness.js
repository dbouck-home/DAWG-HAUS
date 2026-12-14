// Loudness for exports: integrated LUFS (ITU-R BS.1770 / EBU R128) and a look-ahead peak limiter.

/** Biquad coefficients for the BS.1770 K-weighting at any sample rate. */
function kFilters(fs) {
  // stage 1: high shelf (+4 dB above ~1.5 kHz)
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = { b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  // stage 2: high-pass (~38 Hz)
  f0 = 38.13547087602444; Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / fs);
  a0 = 1 + K / Q + K * K;
  const hp = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, hp];
}

function biquad(x, { b, a }) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** Integrated loudness of an AudioBuffer in LUFS (gated). */
export function integratedLufs(buf) {
  const fs = buf.sampleRate;
  const [shelf, hp] = kFilters(fs);
  const chans = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(biquad(biquad(buf.getChannelData(c), shelf), hp));
  const block = Math.round(0.4 * fs), hop = Math.round(0.1 * fs);
  const powers = [];
  for (let s = 0; s + block <= buf.length; s += hop) {
    let z = 0;
    for (const d of chans) { let m = 0; for (let i = s; i < s + block; i++) m += d[i] * d[i]; z += m / block; }
    powers.push(z);
  }
  const L = (z) => -0.691 + 10 * Math.log10(z);
  const abs = powers.filter((z) => z > 0 && L(z) > -70);
  if (!abs.length) return -Infinity;
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((z) => L(z) > rel);
  return L(gated.reduce((a, b) => a + b, 0) / gated.length);
}

/** Multiply every channel by a gain. */
export function applyGain(buf, g) {
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; }
}

/**
 * Look-ahead brick-wall limiter: no sample goes above `ceilingDb`. The gain starts coming down
 * `lookMs` before a peak (so there's no distortion) and recovers smoothly over `releaseMs`.
 */
export function limit(buf, ceilingDb = -1, lookMs = 5, releaseMs = 80) {
  const fs = buf.sampleRate, n = buf.length;
  const ceil = Math.pow(10, ceilingDb / 20);
  const chans = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
  const look = Math.max(1, Math.round((lookMs / 1000) * fs));
  // gain each sample needs on its own
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let pk = 0;
    for (const d of chans) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
    need[i] = pk > ceil ? ceil / pk : 1;
  }
  // minimum over the look-ahead window (sliding window minimum)
  const minWin = new Float32Array(n);
  const dq = [];
  for (let i = n - 1; i >= 0; i--) {
    while (dq.length && need[dq[dq.length - 1]] >= need[i]) dq.pop();
    dq.push(i);
    while (dq[0] > i + look) dq.shift();
    minWin[i] = need[dq[0]];
  }
  const relCoef = Math.exp(-1 / ((releaseMs / 1000) * fs));
  // average the look-ahead minimum over the last `look` samples: a smooth ramp that still reaches
  // full reduction by the time each peak arrives
  let g = 1, acc = 0;
  let maxReduction = 0;
  for (let i = 0; i < n; i++) {
    acc += minWin[i] - (i >= look ? minWin[i - look] : 1);
    const att = Math.min(1, (acc + look) / look);
    g = att < g ? att : g + (att - g) * (1 - relCoef);
    for (const d of chans) { d[i] *= g; if (d[i] > ceil) d[i] = ceil; else if (d[i] < -ceil) d[i] = -ceil; }
    const red = -20 * Math.log10(g);
    if (red > maxReduction) maxReduction = red;
  }
  return maxReduction;
}
