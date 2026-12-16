// Animated, neon "screens" for every effect: a little picture of what the effect does to sound.
// drawFx() paints one frame; it reacts to the effect's own knobs and to how loud the sound going through it is.

export const FX_INFO = {
  autotune: { hue: 300, group: 'Voice', blurb: 'Snaps singing to the notes of a key — subtle fix or robot T-Pain.' },
  eq: { hue: 190, group: 'Tone', blurb: 'Turn up or down the lows, mids and highs.' },
  compressor: { hue: 40, group: 'Dynamics', blurb: 'Evens out loud and quiet parts so it sits steady and punchy.' },
  distortion: { hue: 8, group: 'Grit', blurb: 'Overdrive, fuzz and bit crush — from warm to wrecked.' },
  filter: { hue: 165, group: 'Tone', blurb: 'Sweep away highs or lows; add movement with the wobble.' },
  lofi: { hue: 28, group: 'Grit', blurb: 'Worn vinyl: dusty tone, wobble, crackle and pops.' },
  chorus: { hue: 210, group: 'Space', blurb: 'Thickens a sound into a shimmering crowd.' },
  phaser: { hue: 270, group: 'Space', blurb: 'A swirling, jet-plane sweep.' },
  delay: { hue: 140, group: 'Space', blurb: 'Echoes in time with the song, bouncing left and right.' },
  reverb: { hue: 230, group: 'Space', blurb: 'Puts the sound in a room, hall or cathedral.' },
  tremolo: { hue: 330, group: 'Motion', blurb: 'Pulses the volume, or swings the sound side to side.' },
};

const neon = (hue, l = 62, a = 1) => `hsla(${hue}, 95%, ${l}%, ${a})`;
const TAU = Math.PI * 2;

/** Background: deep gradient, a perspective grid and a soft horizon glow (the "futuristic" look). */
function backdrop(g, w, h, hue, t) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, `hsl(${hue}, 45%, 7%)`);
  bg.addColorStop(1, `hsl(${(hue + 40) % 360}, 50%, 4%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const hy = h * 0.62;
  const glow = g.createRadialGradient(w / 2, hy, 2, w / 2, hy, w * 0.6);
  glow.addColorStop(0, neon(hue, 55, 0.18));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = neon(hue, 60, 0.13);
  g.lineWidth = 1;
  g.beginPath();
  for (let i = -8; i <= 8; i++) { g.moveTo(w / 2 + i * 6, hy); g.lineTo(w / 2 + i * w * 0.14, h); }
  const scroll = (t * 0.35) % 1;
  for (let k = 0; k < 6; k++) { const f = (k + scroll) / 6; const y = hy + (h - hy) * f * f; g.moveTo(0, y); g.lineTo(w, y); }
  g.stroke();
}

function glowLine(g, hue, width = 2, l = 65) {
  g.strokeStyle = neon(hue, l);
  g.lineWidth = width;
  g.shadowColor = neon(hue, 60);
  g.shadowBlur = 10;
  g.lineJoin = 'round';
  g.lineCap = 'round';
}
const noGlow = (g) => { g.shadowBlur = 0; };

function wave(g, w, h, cy, amp, fn) {
  g.beginPath();
  for (let x = 0; x <= w; x += 2) { const y = cy - fn(x / w) * amp; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
}

/**
 * Draw one frame.
 * g: 2D context, w/h: size in CSS px, t: seconds, p: effect params, lvl: 0..1 how loud it is right now, on: bypassed or not
 */
export function drawFx(type, g, w, h, t, p = {}, lvl = 0.3, on = true) {
  const info = FX_INFO[type] || { hue: 200 };
  const hue = info.hue;
  backdrop(g, w, h, hue, t);
  const L = Math.max(0.08, Math.min(1, lvl));
  const cy = h * 0.45;
  g.save();
  switch (type) {
    case 'autotune': {
      // a wobbly sung pitch (faint) and the snapped staircase (bright)
      const speed = 1 - Math.min(1, (p.speed ?? 20) / 200);
      const steps = 7;
      g.strokeStyle = neon(hue, 70, 0.3); g.lineWidth = 1.5;
      const sung = (x) => Math.sin(x * 9 + t * 2) * 0.6 + Math.sin(x * 23 + t * 3.1) * 0.18;
      wave(g, w, h, cy, h * 0.3, sung);
      glowLine(g, hue, 2.2);
      g.beginPath();
      let last = null;
      for (let x = 0; x <= w; x += 2) {
        const v = sung(x / w);
        const snapped = Math.round(v * steps / 2) / (steps / 2);
        const y = cy - (v + (snapped - v) * (0.4 + 0.6 * speed) * (p.amount ?? 1)) * h * 0.3;
        if (last === null) g.moveTo(x, y); else g.lineTo(x, y);
        last = y;
      }
      g.stroke();
      noGlow(g);
      g.fillStyle = neon(hue, 75, 0.55); g.font = '600 9px system-ui';
      const keys = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
      g.fillText(`${keys[+p.key || 0]} ${p.scale || 'major'}`, 6, 12);
      break;
    }
    case 'eq': {
      // spectrum bars dancing under the EQ curve
      const bands = 28;
      const gain = (f) => {
        const lo = (p.low || 0) / (1 + Math.pow(f / 0.18, 2));
        const hi = (p.high || 0) / (1 + Math.pow(0.82 / Math.max(0.01, f), 2));
        const mf = Math.log10((p.midFreq || 1000) / 20) / 3;
        const mid = (p.mid || 0) * Math.exp(-Math.pow((f - mf) / 0.12, 2));
        return lo + hi + mid;
      };
      for (let i = 0; i < bands; i++) {
        const f = i / (bands - 1);
        const bh = (0.25 + 0.6 * Math.abs(Math.sin(i * 1.7 + t * (3 + (i % 5))))) * L * h * 0.55 * Math.pow(10, gain(f) / 30);
        const x = (i / bands) * w + 1;
        const grd = g.createLinearGradient(0, h, 0, h - bh);
        grd.addColorStop(0, neon(hue + i * 3, 45, 0.25)); grd.addColorStop(1, neon(hue + i * 3, 65, 0.85));
        g.fillStyle = grd;
        g.fillRect(x, h - bh - 4, w / bands - 3, bh);
      }
      glowLine(g, (hue + 140) % 360, 2.2, 70);
      wave(g, w, h, cy, h * 0.022, (f) => gain(f));
      noGlow(g);
      break;
    }
    case 'compressor': {
      const thr = Math.pow(10, (p.threshold ?? -18) / 20);
      const ratio = p.ratio || 4;
      const env = (x) => 0.35 + 0.6 * Math.abs(Math.sin(x * 5 + t * 2.2)) * (0.6 + 0.4 * L);
      const squash = (a) => (a > thr ? thr + (a - thr) / ratio : a) * (0.9 + (p.makeup || 0) / 40);
      g.strokeStyle = neon(hue, 70, 0.25); g.lineWidth = 1;
      wave(g, w, h, cy, h * 0.38, (x) => env(x) * Math.sin(x * 120));
      glowLine(g, hue, 1.6);
      wave(g, w, h, cy, h * 0.38, (x) => squash(env(x)) * Math.sin(x * 120));
      noGlow(g);
      // threshold lines
      g.setLineDash([4, 4]); g.strokeStyle = neon((hue + 180) % 360, 70, 0.7); g.lineWidth = 1;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, cy - s * thr * h * 0.38); g.lineTo(w, cy - s * thr * h * 0.38); g.stroke(); }
      g.setLineDash([]);
      // gain-reduction meter
      const gr = Math.max(0, 1 - squash(env(0.5)) / env(0.5));
      g.fillStyle = neon(hue, 55, 0.9);
      g.fillRect(w - 10, 6, 5, (h - 12) * Math.min(1, gr * 2.5));
      break;
    }
    case 'distortion': {
      const drive = 1 + (p.drive ?? 0.4) * 9;
      const mode = p.mode || 'soft';
      const shape = (v) => mode === 'hard' ? Math.max(-1, Math.min(1, v * drive)) * 0.8
        : mode === 'fuzz' ? Math.sign(v) * (1 - Math.exp(-Math.abs(v) * drive)) * 0.9
          : mode === 'crush' ? Math.round(Math.tanh(v * drive) * 5) / 5 * 0.9
            : Math.tanh(v * drive) / Math.tanh(drive) * 0.9;
      g.strokeStyle = neon(hue, 70, 0.25); g.lineWidth = 1;
      wave(g, w, h, cy, h * 0.32, (x) => Math.sin(x * 14 + t * 4) * (0.5 + 0.5 * L));
      glowLine(g, hue, 2.4);
      wave(g, w, h, cy, h * 0.38, (x) => shape(Math.sin(x * 14 + t * 4) * (0.5 + 0.5 * L)) + (Math.random() - 0.5) * 0.04 * drive / 10);
      noGlow(g);
      // sparks
      g.fillStyle = neon(hue + 30, 75, 0.9);
      for (let i = 0; i < 4 * L * drive / 3; i++) { const x = Math.random() * w, y = cy + (Math.random() - 0.5) * h * 0.8; g.fillRect(x, y, 2, 2); }
      break;
    }
    case 'filter': {
      const mode = p.mode || 'lowpass';
      const wob = (p.depth || 0) * Math.sin(t * TAU * Math.min(4, p.rate || 1)) * 0.25;
      const fc = Math.max(0.02, Math.min(0.98, Math.log10((p.cutoff || 2000) / 20) / 3 + wob));
      const q = p.q || 1;
      const resp = (f) => {
        const r = f / fc;
        const peak = Math.exp(-Math.pow((f - fc) / 0.03, 2)) * Math.min(1.2, (q - 0.7) * 0.25);
        if (mode === 'lowpass') return 1 / Math.sqrt(1 + Math.pow(r, 6)) + peak;
        if (mode === 'highpass') return 1 / Math.sqrt(1 + Math.pow(1 / r, 6)) + peak;
        if (mode === 'bandpass') return Math.exp(-Math.pow(Math.log(r) * (1 + q / 3), 2));
        return 1 - Math.exp(-Math.pow(Math.log(r) * (2 + q / 2), 2));
      };
      // filled area
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) g.lineTo(x, h - 6 - resp(x / w) * h * 0.7);
      g.lineTo(w, h); g.closePath();
      const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, neon(hue, 60, 0.35)); grd.addColorStop(1, neon(hue, 40, 0.02));
      g.fillStyle = grd; g.fill();
      glowLine(g, hue, 2.2);
      wave(g, w, h, h - 6, h * 0.7, (x) => resp(x));
      noGlow(g);
      g.fillStyle = neon(hue, 80); g.beginPath(); g.arc(fc * w, h - 6 - resp(fc) * h * 0.7, 3.5, 0, TAU); g.fill();
      break;
    }
    case 'lofi': {
      // a spinning record with grooves, a wobbling arm and dust popping
      const r = Math.min(w, h * 1.6) * 0.36;
      const cx = w * 0.4, ry = h * 0.52;
      const spin = t * TAU * 0.55 * (1 + Math.sin(t * 3.4) * (p.wobble ?? 0.35) * 0.08);
      g.save();
      g.translate(cx, ry); g.scale(1, 0.55);
      g.fillStyle = '#07090c'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      g.strokeStyle = neon(hue, 55, 0.22); g.lineWidth = 1;
      for (let k = 0.32; k < 1; k += 0.08) { g.beginPath(); g.arc(0, 0, r * k, 0, TAU); g.stroke(); }
      g.strokeStyle = neon(hue, 70, 0.5); g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, r * 0.85, spin, spin + 0.9); g.stroke();
      g.beginPath(); g.arc(0, 0, r * 0.6, spin + Math.PI, spin + Math.PI + 0.6); g.stroke();
      g.fillStyle = neon(hue, 55); g.shadowColor = neon(hue, 60); g.shadowBlur = 12;
      g.beginPath(); g.arc(0, 0, r * 0.26, 0, TAU); g.fill();
      noGlow(g);
      g.fillStyle = '#07090c'; g.beginPath(); g.arc(0, 0, r * 0.04, 0, TAU); g.fill();
      g.restore();
      // tone arm
      glowLine(g, (hue + 160) % 360, 2, 70);
      g.beginPath(); g.moveTo(w * 0.86, h * 0.18); g.lineTo(cx + r * 0.62, ry - r * 0.1 + Math.sin(t * 5) * (p.wobble ?? 0.35) * 2); g.stroke();
      noGlow(g);
      // dust and pops
      const dust = 3 + (p.crackle ?? 0.4) * 20 * L;
      for (let i = 0; i < dust; i++) {
        const a = Math.random() * TAU, d = Math.random() * r;
        g.fillStyle = `rgba(255, 240, 220, ${0.3 + Math.random() * 0.6})`;
        g.fillRect(cx + Math.cos(a) * d, ry + Math.sin(a) * d * 0.55, 1.5, 1.5);
      }
      if (Math.random() < (p.pops ?? 0.35) * 0.25 * L) {
        g.fillStyle = neon(50, 85, 0.9); g.shadowColor = neon(50, 70); g.shadowBlur = 14;
        const a = Math.random() * TAU, d = Math.random() * r;
        g.beginPath(); g.arc(cx + Math.cos(a) * d, ry + Math.sin(a) * d * 0.55, 3, 0, TAU); g.fill();
        noGlow(g);
      }
      // bit depth "steps" readout
      g.fillStyle = neon(hue, 70, 0.75); g.font = '600 9px system-ui';
      g.fillText(`${p.bits ?? 10}-bit`, w - 38, h - 8);
      break;
    }
    case 'chorus': {
      const depth = p.depth ?? 0.5;
      const rate = p.rate ?? 0.8;
      for (let k = 0; k < 4; k++) {
        glowLine(g, hue + k * 18, k ? 1.4 : 2.2, k ? 60 : 72);
        g.globalAlpha = k ? 0.65 : 1;
        const ph = Math.sin(t * rate * 2 + k * 1.7) * depth * 1.5;
        wave(g, w, h, cy, h * 0.3 * (0.6 + 0.4 * L), (x) => Math.sin(x * 16 + ph + t * 2) * (1 - k * 0.12));
      }
      g.globalAlpha = 1; noGlow(g);
      break;
    }
    case 'phaser': {
      const rate = p.rate ?? 0.5;
      const cx = w / 2, y0 = h * 0.5;
      for (let k = 0; k < 6; k++) {
        const rr = (h * 0.12) + k * h * 0.06;
        glowLine(g, hue + k * 12, 1.6, 55 + k * 3);
        g.globalAlpha = 0.9 - k * 0.12;
        const a = t * rate * TAU * (k % 2 ? -1 : 1) * 0.6 + k;
        g.beginPath(); g.ellipse(cx, y0, rr * 2.2, rr, 0, a, a + Math.PI * (0.6 + (p.depth ?? 0.7) * 0.9)); g.stroke();
      }
      g.globalAlpha = 1; noGlow(g);
      g.fillStyle = neon(hue, 75); g.beginPath(); g.arc(cx, y0, 3 + 4 * L, 0, TAU); g.fill();
      break;
    }
    case 'delay': {
      // a pulse and its echoes, fading and (in ping-pong) bouncing left/right
      const fb = p.feedback ?? 0.35;
      const period = 1.2;
      const ph = (t % period) / period;
      const n = 7;
      for (let k = 0; k < n; k++) {
        const amp = Math.pow(Math.max(0.05, fb), k) * (0.4 + 0.6 * L);
        if (amp < 0.04) break;
        const x = w * 0.08 + ((k + ph) / n) * w * 0.86;
        const side = +p.pingpong ? (k % 2 ? 1 : -1) : 0;
        const y = cy + side * h * 0.16;
        g.fillStyle = neon(hue, 65, Math.min(1, amp + 0.1));
        g.shadowColor = neon(hue, 60); g.shadowBlur = 14 * amp;
        g.beginPath(); g.arc(x, y, 3 + amp * h * 0.16, 0, TAU); g.fill();
      }
      noGlow(g);
      g.strokeStyle = neon(hue, 60, 0.3); g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, cy); g.lineTo(w, cy); g.stroke();
      break;
    }
    case 'reverb': {
      // rings expanding outward into a big space; bigger size = longer, wider rings
      const size = Math.min(1, (p.size ?? 2.2) / 8);
      const damp = p.damping ?? 0.5;
      const cx = w / 2, y0 = h * 0.55;
      for (let k = 0; k < 7; k++) {
        const f = ((t * 0.45 + k / 7) % 1);
        const rr = f * w * (0.35 + size * 0.45);
        const a = (1 - f) * (0.25 + 0.75 * L) * (1 - damp * f * 0.6);
        g.strokeStyle = neon(hue + f * 40, 65 - damp * 15 * f, a);
        g.lineWidth = 2 - f;
        g.shadowColor = neon(hue, 60); g.shadowBlur = 10 * a;
        g.beginPath(); g.ellipse(cx, y0, Math.max(0.1, rr), Math.max(0.1, rr * 0.42), 0, 0, TAU); g.stroke();
      }
      noGlow(g);
      g.fillStyle = neon(hue, 80); g.beginPath(); g.arc(cx, y0, 2.5 + 3 * L, 0, TAU); g.fill();
      break;
    }
    case 'tremolo': {
      const depth = p.depth ?? 0.6;
      const rate = Math.min(8, p.rate ?? 5) * 0.4;
      if ((p.mode || 'trem') === 'pan') {
        const x = w / 2 + Math.sin(t * rate * TAU) * w * 0.38 * depth;
        g.strokeStyle = neon(hue, 60, 0.35); g.lineWidth = 1;
        g.beginPath(); g.moveTo(w * 0.1, cy); g.lineTo(w * 0.9, cy); g.stroke();
        g.fillStyle = neon(hue, 70); g.shadowColor = neon(hue, 60); g.shadowBlur = 16;
        g.beginPath(); g.arc(x, cy, 5 + 5 * L, 0, TAU); g.fill();
        noGlow(g);
        g.fillStyle = neon(hue, 75, 0.7); g.font = '700 10px system-ui'; g.fillText('L', 6, cy + 4); g.fillText('R', w - 12, cy + 4);
      } else {
        glowLine(g, hue, 1.6);
        wave(g, w, h, cy, h * 0.36, (x) => Math.sin(x * 90) * (1 - depth / 2 + (depth / 2) * Math.sin(x * TAU * 3 - t * rate * TAU)) * (0.5 + 0.5 * L));
        noGlow(g);
      }
      break;
    }
    default:
      glowLine(g, hue, 2);
      wave(g, w, h, cy, h * 0.3, (x) => Math.sin(x * 12 + t * 3));
      noGlow(g);
  }
  g.restore();
  if (!on) { g.fillStyle = 'rgba(8,10,14,0.65)'; g.fillRect(0, 0, w, h); g.fillStyle = '#9aa6b2'; g.font = '700 11px system-ui'; g.fillText('BYPASSED', w / 2 - 30, h / 2 + 4); }
  // scanlines for a screen feel
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
}

/** A canvas that keeps itself crisp on high-DPI screens. */
export function vizCanvas(w, h, cls = 'fx-viz') {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  c.style.width = `${w}px`; c.style.height = `${h}px`;
  c.className = cls;
  c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  c._w = w; c._h = h;
  return c;
}

/**
 * One animation loop for a set of canvases. items: [{ canvas, type, params(), level(), on() }].
 * Stops by itself once none of its canvases are on the page.
 */
export function animate(items) {
  const t0 = performance.now();
  let raf = 0;
  const tick = (now) => {
    const live = items.filter((it) => it.canvas.isConnected);
    if (!live.length) return;
    const t = Math.max(0, (now - t0) / 1000);
    for (const it of live) {
      if (!it.canvas.offsetParent) continue; // hidden tab: skip drawing
      try { drawFx(it.type, it.canvas.getContext('2d'), it.canvas._w, it.canvas._h, t, it.params(), it.level(), it.on ? it.on() : true); } catch (e) { /* one bad frame shouldn't stop the others */ }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
