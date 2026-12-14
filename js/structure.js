// Song structure: labelled sections (Intro, Verse, Chorus…) and whole-song time edits that act on every
// track at once — insert empty bars, delete a stretch, copy or move a section (clips, automation, tempo).
import { splitClip, uid } from './project.js';
import { TempoMap } from './timing.js';

export const SECTION_NAMES = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Post-Chorus', 'Bridge', 'Solo', 'Breakdown', 'Build', 'Drop', 'Hook', 'Interlude', 'Outro'];
const SECTION_COLORS = {
  Intro: '#6b8fb3', Verse: '#4f9d69', 'Pre-Chorus': '#8a9a3c', Chorus: '#c0563f', 'Post-Chorus': '#b5713a', Bridge: '#8a5fb8',
  Solo: '#c79a2e', Breakdown: '#4a8a96', Build: '#a0783a', Drop: '#c43f6e', Hook: '#c0563f', Interlude: '#5b7d8c', Outro: '#6b7383',
};

export function sectionColor(name) {
  const base = String(name || '').replace(/\s*\d+$/, '');
  if (SECTION_COLORS[base]) return SECTION_COLORS[base];
  let hsh = 0;
  for (const ch of String(name)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${hsh % 360}, 45%, 48%)`;
}

/** "Verse" → "Verse 2" when a Verse already exists. */
export function nextSectionName(p, base) {
  const same = (p.sections || []).filter((s) => s.name.replace(/\s*\d+$/, '') === base).length;
  return same ? `${base} ${same + 1}` : base;
}

export function addSection(p, start, end, name) {
  p.sections = (p.sections || []).filter((s) => s.end <= start || s.start >= end); // replace what it covers
  const s = { id: uid('sec'), name, start, end };
  p.sections.push(s);
  p.sections.sort((a, b) => a.start - b.start);
  return s;
}

// ---------- helpers ----------
const secAt = (p) => { const tm = new TempoMap(p.tempos); return (t) => tm.tickToSec(t); };

/** Split every clip that crosses `at`, so nothing straddles that point. */
function cutAt(p, at) {
  const f = secAt(p);
  for (const t of p.tracks) {
    const out = [];
    for (const c of t.clips) {
      if (c.start < at && c.start + c.length > at) out.push(...(splitClip(c, at, f) || [c]));
      else out.push(c);
    }
    t.clips = out;
  }
}

const pointLists = (p) => {
  const lists = [];
  for (const t of p.tracks) for (const a of t.automation || []) if (a.points) lists.push(a.points);
  if (p.tuning?.points) lists.push(p.tuning.points);
  return lists;
};

/** Value of a point lane at tick (step between points is fine for the boundary points we add). */
function laneValue(points, tick) {
  if (!points.length) return null;
  const s = [...points].sort((a, b) => a.t - b.t);
  if (tick <= s[0].t) return s[0].v;
  for (let i = 1; i < s.length; i++) {
    if (tick <= s[i].t) { const a = s[i - 1], b = s[i]; return a.v + ((b.v - a.v) * (tick - a.t)) / Math.max(1, b.t - a.t); }
  }
  return s[s.length - 1].v;
}

// ---------- time edits ----------
/** Push everything at or after `at` later by `len` ticks (empty bars appear at `at`). */
export function insertTime(p, at, len) {
  if (len <= 0) return;
  cutAt(p, at);
  for (const t of p.tracks) for (const c of t.clips) if (c.start >= at) c.start += len;
  for (const pts of pointLists(p)) {
    const v = laneValue(pts, at);
    for (const pt of pts) if (pt.t >= at) pt.t += len;
    // hold the value across the gap
    if (v != null && pts.some((pt) => pt.t >= at + len) && pts.some((pt) => pt.t < at)) pts.push({ t: at, v }, { t: at + len - 1, v });
    pts.sort((a, b) => a.t - b.t);
  }
  for (const tp of p.tempos) if (tp.tick >= at && tp.tick > 0) tp.tick += len;
  for (const s of p.sections || []) {
    if (s.start >= at) { s.start += len; s.end += len; } else if (s.end > at) s.end += len;
  }
  if (p.loop) { if (p.loop.start >= at) { p.loop.start += len; p.loop.end += len; } else if (p.loop.end > at) p.loop.end += len; }
}

/** Remove the stretch [a, b) from the whole song and close the gap. */
export function deleteTime(p, a, b) {
  if (b <= a) return;
  const len = b - a;
  cutAt(p, a); cutAt(p, b);
  for (const t of p.tracks) {
    t.clips = t.clips.filter((c) => c.start < a || c.start >= b);
    for (const c of t.clips) if (c.start >= b) c.start -= len;
  }
  for (const pts of pointLists(p)) {
    const vb = laneValue(pts, b);
    const keep = pts.filter((pt) => pt.t < a || pt.t >= b);
    for (const pt of keep) if (pt.t >= b) pt.t -= len;
    if (vb != null && keep.length !== pts.length) keep.push({ t: a, v: vb });
    pts.length = 0; pts.push(...keep.sort((x, y) => x.t - y.t));
  }
  const tm = new TempoMap(p.tempos);
  const bpmB = tm.bpmAt(b);
  const hadInside = p.tempos.some((tp) => tp.tick > a && tp.tick < b);
  p.tempos = p.tempos.filter((tp) => tp.tick <= a || tp.tick >= b);
  for (const tp of p.tempos) if (tp.tick >= b) tp.tick -= len;
  if (hadInside && !p.tempos.some((tp) => tp.tick === a)) p.tempos.push({ tick: a, bpm: bpmB });
  p.tempos.sort((x, y) => x.tick - y.tick);
  p.sections = (p.sections || []).filter((s) => !(s.start >= a && s.end <= b));
  for (const s of p.sections) {
    const map = (t) => (t <= a ? t : t >= b ? t - len : a);
    s.start = map(s.start); s.end = map(s.end);
  }
  p.sections = p.sections.filter((s) => s.end > s.start);
  if (p.loop) { const map = (t) => (t <= a ? t : t >= b ? t - len : a); p.loop.start = map(p.loop.start); p.loop.end = map(p.loop.end); }
}

/** Copies of everything in [a, b), with times relative to a. */
function grab(p, a, b) {
  const q = JSON.parse(JSON.stringify(p));
  cutAt(q, a); cutAt(q, b);
  const clips = new Map();
  for (const t of q.tracks) clips.set(t.id, t.clips.filter((c) => c.start >= a && c.start < b).map((c) => ({ ...c, start: c.start - a })));
  const auto = new Map();
  for (const t of q.tracks) {
    for (const ln of t.automation || []) {
      const pts = ln.points.filter((pt) => pt.t >= a && pt.t < b).map((pt) => ({ ...pt, t: pt.t - a }));
      const v0 = laneValue(ln.points, a);
      if (ln.points.length && v0 != null) pts.unshift({ t: 0, v: v0 });
      auto.set(ln.id, pts);
    }
  }
  const tm = new TempoMap(p.tempos);
  const tempos = [{ tick: 0, bpm: tm.bpmAt(a) }, ...p.tempos.filter((tp) => tp.tick > a && tp.tick < b).map((tp) => ({ ...tp, tick: tp.tick - a }))];
  return { clips, auto, tempos, len: b - a };
}

/**
 * Copy the song between a and b to `to` (every track), pushing later music right to make room.
 * Returns the new section's range.
 */
export function copyTime(p, a, b, to) {
  const g = grab(p, a, b);
  const bpmAfter = new TempoMap(p.tempos).bpmAt(to);
  insertTime(p, to, g.len);
  for (const t of p.tracks) for (const c of g.clips.get(t.id) || []) t.clips.push({ ...JSON.parse(JSON.stringify(c)), id: uid('clp'), start: c.start + to });
  for (const t of p.tracks) {
    for (const ln of t.automation || []) {
      const pts = g.auto.get(ln.id);
      if (!pts?.length) continue;
      const vEnd = laneValue(ln.points, to + g.len);
      ln.points = ln.points.filter((pt) => pt.t < to || pt.t >= to + g.len).concat(pts.map((pt) => ({ ...pt, t: pt.t + to })));
      if (vEnd != null) ln.points.push({ t: to + g.len, v: vEnd });
      ln.points.sort((x, y) => x.t - y.t);
    }
  }
  // tempo inside the copy follows the original; afterwards it goes back to what it was
  if (g.tempos.some((tp) => tp.bpm !== bpmAfter) || p.tempos.length > 1) {
    p.tempos = p.tempos.filter((tp) => tp.tick < to || tp.tick >= to + g.len);
    for (const tp of g.tempos) p.tempos.push({ ...tp, tick: tp.tick + to });
    if (!p.tempos.some((tp) => tp.tick === to + g.len)) p.tempos.push({ tick: to + g.len, bpm: bpmAfter });
    p.tempos.sort((x, y) => x.tick - y.tick);
    // drop redundant points (same bpm as the one before)
    p.tempos = p.tempos.filter((tp, i, arr) => i === 0 || tp.bpm !== arr[i - 1].bpm || tp.ramp);
  }
  for (const t of p.tracks) t.clips.sort((x, y) => x.start - y.start);
  return { start: to, end: to + g.len };
}

/** Move the song between a and b so it starts at `to` (measured in the song before the move). */
export function moveTime(p, a, b, to) {
  if (to >= a && to <= b) return { start: a, end: b };
  const len = b - a;
  const r = copyTime(p, a, b, to);
  // the original slid right by len if the copy went in before it
  if (to < a) { deleteTime(p, a + len, b + len); return r; }
  deleteTime(p, a, b);
  return { start: r.start - len, end: r.end - len };
}
