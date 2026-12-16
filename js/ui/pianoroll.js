import { createBendWheel } from './bendwheel.js';
// Piano roll editor for MIDI clips.
// Double-click empty space to add a note, drag notes to move them, drag a note's right edge to resize,
// double-click or right-click a note to delete it, drag on empty space to box-select (Shift adds).
import { PPQ, MeterMap, NOTE_GRIDS, noteName } from '../timing.js';
import { colorForTrack } from '../audio/presets.js';
import { h, openModal, toast, popupMenu, promptText } from './dom.js';
import { shade } from './timeline.js';
import { patternLength } from '../project.js';
import { songKey, diatonic, keyName } from './chords.js';
import { TempoMap } from '../timing.js';

const KEYS_W = 46;
const VEL_H = 74;
const RULER_H = 22;
const BLACK = new Set([1, 3, 6, 8, 10]);
let noteSeq = 1;
const newId = () => `n${Date.now().toString(36)}${(noteSeq++).toString(36)}`;

export function ensureNoteIds(clip) {
  for (const n of clip.notes) if (!n.id) n.id = newId();
}

export class PianoRoll {
  constructor({ store, engine, root }) {
    this.store = store;
    this.engine = engine;
    this.root = root;
    this.clipId = null;
    this.grid = PPQ / 4;
    this.noteLen = 'last'; // new notes copy the length of the last note placed or touched
    this.newVel = 100;
    this.pxPerQuarter = 96;
    this.rowH = 9; // height of one note row (vertical zoom)
    this.sel = new Set();
    this.work = null; // notes being edited during a drag
    this.box = null;
    this.active = false;
    this.lastLen = null;
    this.litKeys = new Set(); // pitches being played right now (keys + matching notes light up)
    engine.on('live', (p, on, trackId) => { if (trackId && trackId !== this.track?.id) return; if (on) this.litKeys.add(p); else this.litKeys.delete(p); if (this.clip) this.draw(); });
    this.quant = { grid: PPQ / 4, strength: 100, swing: 0, ends: false };
    this.scaleOn = true; // shade the rows that are in the song's key
    this.keySnap = false; // new / moved notes land only on notes in the key
    this.chordMode = 'off'; // double-click adds a chord built from the key
    this.arp = { mode: 'up', rate: PPQ / 4, octaves: 1, gate: 80 };
    this.human = { ms: 12, vel: 10 };
    this.build();
  }

  // ---------- data helpers ----------
  get found() { return this.clipId ? this.store.findClip(this.clipId) : null; }
  get clip() { return this.found?.clip || null; }
  get track() { return this.found?.track || null; }
  get notes() { return this.work || this.clip?.notes || []; }
  get ppt() { return this.pxPerQuarter / PPQ; }
  get meter() { return new MeterMap(this.store.project.meters); }

  open(clipId) {
    this.clipId = clipId;
    this.sel.clear();
    const c = this.clip;
    if (c) {
      ensureNoteIds(c);
      // scroll to the notes (or middle C)
      requestAnimationFrame(() => {
        const ps = c.notes.map((n) => n.p);
        const center = ps.length ? (Math.max(...ps) + Math.min(...ps)) / 2 : 60;
        this.scroll.scrollTop = Math.max(0, (127 - center) * this.rowH - this.scroll.clientHeight / 2);
        this.scroll.scrollLeft = 0;
        this.draw();
      });
    }
    this.refresh();
  }

  // ---------- DOM ----------
  build() {
    const gridSel = h('select', { title: 'Grid / snap', onchange: (e) => { this.grid = e.target.value === 'off' ? 'off' : +e.target.value; this.draw(); e.target.blur(); } },
      NOTE_GRIDS.map((g) => h('option', { value: String(g.value), selected: g.value === this.grid }, g.label)));
    const lenSel = h('select', { title: 'Length of new notes', onchange: (e) => { this.noteLen = e.target.value === 'grid' ? 'grid' : e.target.value === 'last' ? 'last' : +e.target.value; e.target.blur(); } },
      h('option', { value: 'last', selected: true }, 'Last note'), h('option', { value: 'grid' }, '= Grid'),
      NOTE_GRIDS.filter((g) => g.value !== 'off').map((g) => h('option', { value: String(g.value) }, g.label)));
    const velIn = h('input', { type: 'number', min: 1, max: 127, value: this.newVel, title: 'Velocity of new notes', onchange: (e) => { this.newVel = Math.max(1, Math.min(127, +e.target.value || 100)); e.target.value = this.newVel; } });
    velIn.addEventListener('keydown', (e) => e.stopPropagation());
    this.title = h('div', { class: 'pr-title' });
    const toolbar = h('div', { class: 'pr-toolbar' },
      this.title,
      h('span', { class: 'pr-hint', title: 'Double-click empty space to add a note · drag a note to move it · drag its right edge to resize · drag empty space to select · double-click or right-click a note to delete it' }, 'Double-click to add notes'),
      h('label', { class: 'pfield' }, 'Grid', gridSel),
      h('label', { class: 'pfield' }, 'Length', lenSel),
      h('label', { class: 'pfield' }, 'Velocity', velIn),
      h('div', { class: 'pgroup' },
        this.scaleBtn = h('button', { class: 'pbtn active', title: 'Highlight the notes in the song\'s key (set the key in the Chords tab or Find tempo & key)', onclick: () => { this.scaleOn = !this.scaleOn; this.refreshKeyBtns(); this.draw(); } }, 'Key'),
        this.snapBtn = h('button', { class: 'pbtn', title: 'Snap to key: new and moved notes only land on notes in the key — no wrong notes', onclick: () => { this.keySnap = !this.keySnap; this.refreshKeyBtns(); } }, 'Snap to key')),
      h('label', { class: 'pfield', title: 'Double-click to add a whole chord from the song\'s key instead of one note' }, 'Add',
        this.chordSel = h('select', { onchange: (e) => { this.chordMode = e.target.value; e.target.blur(); } },
          h('option', { value: 'off' }, 'Single notes'),
          h('option', { value: 'triad' }, 'Chords (3 notes)'),
          h('option', { value: 'seventh' }, '7th chords (4 notes)'),
          h('option', { value: 'add9' }, 'add9 chords'),
          h('option', { value: 'power' }, 'Power chords'),
          h('option', { value: 'octave' }, 'Octaves'))),
      h('div', { class: 'pgroup' },
        h('button', { class: 'pbtn', title: 'Humanize, arpeggiate, strum, legato, fit to key…', onclick: (e) => this.toolsMenu(e) }, 'Tools ▾'),
        h('button', { class: 'pbtn accent', title: 'Quantize the selected notes (or all notes) — Q', onclick: () => this.quantizeDialog() }, 'Quantize…'),
        h('button', { class: 'pbtn', title: 'Transpose down a semitone (↓, Shift = octave)', onclick: () => this.transpose(-1) }, '♭'),
        h('button', { class: 'pbtn', title: 'Transpose up a semitone (↑, Shift = octave)', onclick: () => this.transpose(1) }, '♯'),
        h('button', { class: 'pbtn', title: 'Select all (Ctrl+A)', onclick: () => this.selectAll() }, 'All'),
        h('button', { class: 'pbtn', title: 'Delete selected notes (Del)', onclick: () => this.deleteSelected() }, 'Delete')),
      h('div', { class: 'spacer' }),
      h('div', { class: 'pgroup' },
        h('button', { class: 'pbtn', title: 'Shorter rows — fit more octaves (Shift + Ctrl + scroll)', onclick: () => this.vzoom(-1) }, '↕−'),
        h('button', { class: 'pbtn', title: 'Taller rows (Shift + Ctrl + scroll)', onclick: () => this.vzoom(1) }, '↕+'),
        h('button', { class: 'pbtn', title: 'Zoom out in time (Ctrl + scroll)', onclick: () => this.zoom(1 / 1.25) }, '↔−'),
        h('button', { class: 'pbtn', title: 'Zoom in in time (Ctrl + scroll)', onclick: () => this.zoom(1.25) }, '↔+')));

    this.rulerCanvas = h('canvas', { class: 'pr-ruler' });
    this.keysCanvas = h('canvas', { class: 'pr-keys' });
    this.gridCanvas = h('canvas', { class: 'pr-grid' });
    this.spacer = h('div', { class: 'pr-spacer' }, this.gridCanvas);
    this.scroll = h('div', { class: 'pr-scroll' }, this.spacer);
    this.velCanvas = h('canvas', { class: 'pr-vel' });
    this.empty = h('div', { class: 'pr-empty' }, 'Double-click a clip in the timeline to edit its notes here. (Double-click an empty spot in a lane to make a new clip.)');
    this.body = h('div', { class: 'pr-body' },
      h('div', { class: 'pr-corner' }),
      h('div', { class: 'pr-ruler-wrap' }, this.rulerCanvas),
      h('div', { class: 'pr-keys-wrap' }, this.keysCanvas),
      this.scroll,
      h('div', { class: 'pr-vel-label', title: 'Velocity' }, 'Vel'),
      h('div', { class: 'pr-vel-wrap' }, this.velCanvas));
    // pitch-bend wheel beside the keys: bends the clip's instrument (and records into its Pitch bend lane)
    this.wheel = createBendWheel({ store: this.store, engine: this.engine, liveTrack: () => this.track?.id || null, compact: true });
    this.root.append(h('div', { class: 'pr' }, toolbar, h('div', { class: 'pr-main' }, this.wheel, this.body), this.empty));

    this.scroll.addEventListener('scroll', () => this.draw());
    this.scroll.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.shiftKey) this.vzoom(e.deltaY < 0 ? 1 : -1, e.clientY);
      else this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX);
    }, { passive: false });
    new ResizeObserver(() => this.draw()).observe(this.scroll);
    this.root.addEventListener('pointerdown', () => { this.active = true; }, true);
    this.bindGrid();
    this.bindKeys();
    this.bindVelocity();
  }

  refresh() {
    const c = this.clip;
    this.empty.hidden = !!c;
    this.body.style.visibility = c ? 'visible' : 'hidden';
    if (!c) { this.title.textContent = 'Piano Roll'; return; }
    this.refreshKeyBtns();
    ensureNoteIds(c);
    for (const id of [...this.sel]) if (!c.notes.some((n) => n.id === id)) this.sel.delete(id);
    const bar = Math.floor(this.meter.tickToBar(c.start)) + 1;
    this.title.innerHTML = '';
    this.title.append(h('span', { class: 'dot', style: { background: colorForTrack(this.track) } }), h('b', {}, this.track.name), h('small', {}, ` · clip at bar ${bar} · ${c.notes.length} notes`));
    this.draw();
  }

  zoom(f, clientX) {
    const rect = this.scroll.getBoundingClientRect();
    const xIn = clientX != null ? clientX - rect.left : this.scroll.clientWidth / 2;
    const tick = (this.scroll.scrollLeft + xIn) / this.ppt;
    this.pxPerQuarter = Math.max(12, Math.min(800, this.pxPerQuarter * f));
    this.draw();
    this.scroll.scrollLeft = Math.max(0, tick * this.ppt - xIn);
    this.draw();
  }

  /** Change row height, keeping the pitch under the pointer (or the middle) in place. */
  vzoom(dir, clientY) {
    const rect = this.scroll.getBoundingClientRect();
    const yIn = clientY != null ? clientY - rect.top : this.scroll.clientHeight / 2;
    const pitchRow = (this.scroll.scrollTop + yIn) / this.rowH;
    this.rowH = Math.max(5, Math.min(24, this.rowH + dir * (this.rowH >= 12 ? 2 : 1)));
    this.draw();
    this.scroll.scrollTop = Math.max(0, pitchRow * this.rowH - yIn);
    this.draw();
  }

  contentTicks() {
    const c = this.clip;
    if (!c) return PPQ * 16;
    let end = patternLength(c);
    for (const n of this.notes) end = Math.max(end, n.t + n.d);
    return end + PPQ * 16;
  }

  // ---------- drawing ----------
  draw() {
    const c = this.clip;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = this.scroll.clientWidth;
    const H = this.scroll.clientHeight;
    if (!W || !H) return;
    const x0 = this.scroll.scrollLeft;
    const y0 = this.scroll.scrollTop;
    const ppt = this.ppt;
    const totalW = Math.ceil(this.contentTicks() * ppt);
    this.spacer.style.width = `${totalW}px`;
    this.spacer.style.height = `${128 * this.rowH}px`;
    const m = this.meter;
    const color = colorForTrack(this.track);

    // grid canvas
    const g = setup(this.gridCanvas, W, H, dpr);
    this.gridCanvas.style.left = `${x0}px`;
    this.gridCanvas.style.top = `${y0}px`;
    const firstRow = Math.floor(y0 / this.rowH);
    const lastRow = Math.ceil((y0 + H) / this.rowH);
    const scale = this.scaleOn ? this.scalePcs() : null;
    const tonic = scale ? scale[0] : -1;
    for (let r = firstRow; r <= lastRow && r < 128; r++) {
      const p = 127 - r;
      const y = r * this.rowH - y0;
      if (scale) g.fillStyle = p % 12 === tonic ? '#1f2c3a' : scale.includes(p % 12) ? '#14202e' : '#0a0f17';
      else g.fillStyle = BLACK.has(p % 12) ? '#0e141e' : '#121b28';
      g.fillRect(0, y, W, this.rowH);
      g.fillStyle = p % 12 === 0 ? '#223348' : '#152030';
      g.fillRect(0, y + this.rowH - 1, W, 1);
    }
    // time lines
    const t0 = x0 / ppt;
    const t1 = (x0 + W) / ppt;
    this.drawTimeLines(g, m, c.start, t0, t1, x0, ppt, H, true);
    // area past the clip end
    const endX = patternLength(c) * ppt - x0;
    if (endX < W) {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(Math.max(0, endX), 0, W, H);
      g.fillStyle = color;
      g.fillRect(endX - 1, 0, 2, H);
    }
    // notes
    const notes = this.notes;
    g.font = '10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (const n of notes) {
      const x = n.t * ppt - x0;
      const w = Math.max(3, n.d * ppt);
      const y = (127 - n.p) * this.rowH - y0;
      if (x > W || x + w < 0 || y > H || y + this.rowH < 0) continue;
      const sel = this.sel.has(n.id);
      const a = 0.45 + 0.55 * (n.v / 127);
      const lit = this.litKeys.has(n.p);
      if (lit) { g.shadowColor = '#e6f2fa'; g.shadowBlur = 8; }
      g.fillStyle = lit ? '#e6f2fa' : sel ? shade(color, 1.45) : shade(color, 0.55 + 0.6 * a);
      g.strokeStyle = sel ? '#ffffff' : 'rgba(0,0,0,0.55)';
      g.lineWidth = sel ? 1.5 : 1;
      if (n.b?.length) {
        // a bent note slants up or down with its pitch (one row per semitone)
        const pts = [...n.b].sort((p1, p2) => p1[0] - p2[0]);
        if (pts[0][0] > 0) pts.unshift([0, 0]);
        if (pts[pts.length - 1][0] < 1) pts.push([1, pts[pts.length - 1][1]]);
        const px = (f) => x + 0.5 + f * (w - 1);
        const py = (semis) => y + 1 - semis * this.rowH;
        g.beginPath();
        pts.forEach(([f, sm], i) => (i ? g.lineTo(px(f), py(sm)) : g.moveTo(px(f), py(sm))));
        for (let i = pts.length - 1; i >= 0; i--) g.lineTo(px(pts[i][0]), py(pts[i][1]) + this.rowH - 2);
        g.closePath();
        g.fill();
        g.shadowBlur = 0;
        g.stroke();
        // faint outline of where the note started, so the written pitch is still clear
        g.strokeStyle = 'rgba(150,210,255,0.18)';
        g.setLineDash([2, 3]);
        g.strokeRect(x + 0.5, y + 1, w - 1, this.rowH - 2);
        g.setLineDash([]);
      } else {
        g.fillRect(x + 0.5, y + 1, w - 1, this.rowH - 2);
        g.shadowBlur = 0;
        g.strokeRect(x + 0.5, y + 1, w - 1, this.rowH - 2);
      }
      if (w > 30 && this.rowH >= 10) {
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.fillText(noteName(n.p), x + 4, y + this.rowH / 2 + 0.5);
      }
    }
    // playhead
    const ph = (this.engine.currentTick() - c.start) * ppt - x0;
    if (ph >= 0 && ph <= W) { g.fillStyle = '#7bafd4'; g.fillRect(ph, 0, 2, H); }
    // selection box
    if (this.box) {
      const bx = Math.min(this.box.x1, this.box.x2) - x0;
      const by = Math.min(this.box.y1, this.box.y2) - y0;
      g.fillStyle = 'rgba(79,140,255,0.15)';
      g.strokeStyle = '#4f8cff';
      g.fillRect(bx, by, Math.abs(this.box.x2 - this.box.x1), Math.abs(this.box.y2 - this.box.y1));
      g.strokeRect(bx + 0.5, by + 0.5, Math.abs(this.box.x2 - this.box.x1), Math.abs(this.box.y2 - this.box.y1));
    }

    // ruler
    const r = setup(this.rulerCanvas, W, RULER_H, dpr);
    r.fillStyle = '#101826'; r.fillRect(0, 0, W, RULER_H);
    this.drawTimeLines(r, m, c.start, t0, t1, x0, ppt, RULER_H, false);
    if (endX < W) { r.fillStyle = 'rgba(0,0,0,0.35)'; r.fillRect(Math.max(0, endX), 0, W, RULER_H); }

    // keys
    const k = setup(this.keysCanvas, KEYS_W, H, dpr);
    k.font = `${Math.min(10, Math.max(7, this.rowH - 1))}px system-ui, sans-serif`;
    k.textBaseline = 'middle';
    for (let row = firstRow; row <= lastRow && row < 128; row++) {
      const p = 127 - row;
      const y = row * this.rowH - y0;
      const black = BLACK.has(p % 12);
      const lit = this.litKeys.has(p);
      k.fillStyle = lit ? '#7bafd4' : black ? '#16212f' : '#d9dde4';
      k.fillRect(0, y, KEYS_W, this.rowH);
      if (black && !lit) { k.fillStyle = '#d9dde4'; k.fillRect(KEYS_W - 12, y, 12, this.rowH); k.fillStyle = '#16212f'; k.fillRect(0, y + 1, KEYS_W - 12, this.rowH - 2); }
      k.fillStyle = 'rgba(0,0,0,0.25)'; k.fillRect(0, y + this.rowH - 1, KEYS_W, 1);
      if (p % 12 === 0) { k.fillStyle = '#24324a'; k.fillText(noteName(p), 4, y + this.rowH / 2); }
      if (scale?.includes(p % 12) && this.rowH >= 6) {
        k.fillStyle = p % 12 === tonic ? '#2f7fc0' : '#7bafd4';
        k.beginPath(); k.arc(KEYS_W - 5, y + this.rowH / 2, Math.min(2.5, this.rowH / 3), 0, Math.PI * 2); k.fill();
      }
    }

    // velocity lane
    const v = setup(this.velCanvas, W, VEL_H, dpr);
    v.fillStyle = '#0d131d'; v.fillRect(0, 0, W, VEL_H);
    v.fillStyle = '#152030';
    for (const f of [0.25, 0.5, 0.75]) v.fillRect(0, Math.round(VEL_H * f), W, 1);
    for (const n of notes) {
      const x = n.t * ppt - x0;
      if (x < -6 || x > W + 6) continue;
      const hgt = (n.v / 127) * (VEL_H - 6);
      const sel = this.sel.has(n.id);
      v.fillStyle = sel ? '#ffffff' : shade(color, 1.1);
      v.fillRect(x, VEL_H - hgt, 3, hgt);
      v.beginPath(); v.arc(x + 1.5, VEL_H - hgt, 3, 0, Math.PI * 2); v.fill();
    }
  }

  drawTimeLines(g, m, clipStart, t0, t1, x0, ppt, H, full) {
    const abs0 = clipStart + Math.max(0, t0);
    const abs1 = clipStart + t1;
    let bar = Math.max(0, Math.floor(m.tickToBar(abs0)));
    g.font = '11px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let guard = 0; guard < 2000; guard++, bar++) {
      const seg = m.meterAtBar(bar);
      const bs = m.barToTick(bar);
      if (bs > abs1) break;
      const bx = (bs - clipStart) * ppt - x0;
      // fine grid
      if (full && this.grid !== 'off' && this.grid * ppt >= 5) {
        g.fillStyle = 'rgba(150,210,255,0.035)';
        for (let t = this.grid; t < seg.barTicks - 1; t += this.grid) g.fillRect(Math.round(bx + t * ppt), 0, 1, H);
      }
      if (seg.beatTicks * ppt >= 6) {
        g.fillStyle = full ? 'rgba(150,210,255,0.08)' : '#29394f';
        for (let b = 1; b < seg.num; b++) {
          const x = Math.round(bx + b * seg.beatTicks * ppt);
          if (full) g.fillRect(x, 0, 1, H); else g.fillRect(x, H - 6, 1, 6);
        }
      }
      g.fillStyle = full ? 'rgba(255,255,255,0.2)' : '#5a6270';
      g.fillRect(Math.round(bx), 0, 1, H);
      if (!full) { g.fillStyle = '#c9ced8'; g.fillText(`${bar + 1}`, bx + 4, H / 2); }
    }
  }

  // ---------- hit testing ----------
  toContent(e) {
    const rect = this.scroll.getBoundingClientRect();
    return { x: e.clientX - rect.left + this.scroll.scrollLeft, y: e.clientY - rect.top + this.scroll.scrollTop };
  }

  noteAt(x, y) {
    const p = 127 - Math.floor(y / this.rowH);
    const t = x / this.ppt;
    const list = this.notes;
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i];
      if (n.p === p && t >= n.t && t <= n.t + n.d) {
        const xEnd = (n.t + n.d) * this.ppt;
        const edge = xEnd - x <= Math.min(7, (n.d * this.ppt) / 3);
        return { note: n, edge };
      }
    }
    return null;
  }

  snapRel(t, mode = 'round') {
    const c = this.clip;
    if (this.grid === 'off') return Math.max(0, Math.round(t));
    return Math.max(0, this.meter.snap(c.start + t, this.grid, mode) - c.start);
  }

  gridLen() { return this.grid === 'off' ? PPQ / 4 : this.grid; }

  newNoteLen() {
    if (this.noteLen === 'grid') return this.gridLen();
    if (this.noteLen === 'last') return this.lastLen || this.gridLen();
    return this.noteLen;
  }

  // ---------- editing ----------
  beginWork() { this.work = this.clip.notes.map((n) => ({ ...n })); }

  commit(label) {
    const work = this.work;
    this.work = null;
    if (!work) return;
    const clipId = this.clipId;
    const meter = this.meter;
    this.store.mutate((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clipId);
        if (!c) continue;
        c.notes = work.filter((n) => n.d > 0).sort((a, b) => a.t - b.t || a.p - b.p);
        // grow the clip to fit notes drawn past its end
        const end = Math.max(0, ...c.notes.map((n) => n.t + n.d));
        if (end > patternLength(c)) {
          const endBar = Math.ceil(meter.tickToBar(c.start + end) - 1e-9);
          const newLen = meter.barToTick(endBar) - c.start;
          // a repeating clip grows its pattern; a plain clip just gets longer
          if (c.loop) { c.loop = newLen; c.length = Math.max(c.length, newLen); } else c.length = newLen;
        }
      }
    });
    if (label) toast(label);
  }

  audition(p, v = 100) {
    if (!this.track) return;
    this.engine.preview(this.track.id, p, v, 0.3);
  }

  bindGrid() {
    const el = this.scroll;
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const { x, y } = this.toContent(e);
      const hit = this.noteAt(x, y);
      if (!hit) return;
      // right-click a note: bend it, or delete it
      const ids = this.sel.has(hit.note.id) && this.sel.size > 1 ? [...this.sel] : [hit.note.id];
      const many = ids.length > 1 ? ` (${ids.length} notes)` : '';
      const setBend = (fn) => {
        this.beginWork();
        for (const n of this.work) if (ids.includes(n.id)) { const b = fn(n); if (b) n.b = b; else delete n.b; }
        this.commit();
      };
      popupMenu(e.clientX, e.clientY, [
        { label: `Bend up a whole step${many}`, hint: '+2', onClick: () => setBend(() => [[0, 0], [0.35, 0], [0.75, 2]]) },
        { label: `Bend up a half step${many}`, hint: '+1', onClick: () => setBend(() => [[0, 0], [0.35, 0], [0.7, 1]]) },
        { label: `Bend down a half step${many}`, hint: '−1', onClick: () => setBend(() => [[0, 0], [0.35, 0], [0.7, -1]]) },
        { label: `Scoop up into the note${many}`, hint: 'from −1', onClick: () => setBend(() => [[0, -1], [0.2, 0]]) },
        { label: `Fall off at the end${many}`, hint: '−5', onClick: () => setBend(() => [[0, 0], [0.6, 0], [1, -5]]) },
        { label: `Bend up and back${many}`, hint: '+2 → 0', onClick: () => setBend(() => [[0, 0], [0.3, 2], [0.65, 2], [0.95, 0]]) },
        { label: 'Custom bend…', onClick: async () => {
          const v = await promptText('Bend the end of the note by how many semitones? (e.g. 2, -1, 0.5)', String(hit.note.b?.length ? hit.note.b[hit.note.b.length - 1][1] : 2), 'Semitones');
          const semis = parseFloat(v);
          if (Number.isFinite(semis)) setBend(() => (semis ? [[0, 0], [0.35, 0], [0.75, Math.max(-12, Math.min(12, semis))]] : null));
        } },
        { label: `Remove bend${many}`, disabled: !ids.some((id) => this.notes.find((n) => n.id === id)?.b), onClick: () => setBend(() => null) },
        '-',
        { label: `Delete${many}`, hint: 'Del', onClick: () => { this.beginWork(); this.work = this.work.filter((n) => !ids.includes(n.id)); ids.forEach((id) => this.sel.delete(id)); this.commit(); } },
      ]);
    });
    el.addEventListener('dblclick', (e) => {
      if (!this.clip) return;
      const { x, y } = this.toContent(e);
      const hit = this.noteAt(x, y);
      if (hit) {
        // double-click a note to delete it
        this.beginWork(); this.work = this.work.filter((n) => n.id !== hit.note.id); this.sel.delete(hit.note.id); this.commit();
        return;
      }
      // double-click empty space to add a note
      let p = 127 - Math.floor(y / this.rowH);
      if (p < 0 || p > 127) return;
      if (this.keySnap || this.chordMode !== 'off') p = this.snapPitch(p, true);
      const t = this.snapRel(x / this.ppt, 'floor');
      this.beginWork();
      const d = this.newNoteLen();
      const pitches = this.chordFrom(p).filter((q) => q >= 0 && q <= 127);
      const added = pitches.map((q) => ({ id: newId(), t, d, p: q, v: this.newVel }));
      this.lastLen = d;
      this.work.push(...added);
      this.sel = new Set(added.map((n) => n.id));
      for (const q of pitches) this.audition(q, this.newVel);
      this.commit();
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.clip) return;
      // ignore clicks on the scrollbars
      if (e.offsetX > el.clientWidth || e.offsetY > el.clientHeight) return;
      const { x, y } = this.toContent(e);
      const hit = this.noteAt(x, y);
      const ppt = this.ppt;
      el.setPointerCapture(e.pointerId);
      let moveFn = null;

      if (hit) {
        const n = hit.note;
        this.lastLen = n.d;
        if (e.shiftKey) { if (this.sel.has(n.id)) this.sel.delete(n.id); else this.sel.add(n.id); }
        else if (!this.sel.has(n.id)) { this.sel.clear(); this.sel.add(n.id); }
        this.beginWork();
        const ids = new Set(this.sel);
        const orig = new Map(this.work.filter((w) => ids.has(w.id)).map((w) => [w.id, { ...w }]));
        const anchor = orig.get(n.id) || { ...n };
        if (!hit.edge) this.audition(n.p, n.v);
        let lastPitch = n.p;
        if (hit.edge) {
          moveFn = (ev) => {
            const cx = this.toContent(ev).x;
            const endT = ev.altKey ? cx / ppt : this.snapRel(cx / ppt);
            const delta = endT - (anchor.t + anchor.d);
            for (const w of this.work) {
              const o = orig.get(w.id);
              if (o) w.d = Math.max(this.grid === 'off' || ev.altKey ? 15 : Math.min(this.gridLen(), o.d), o.d + delta);
            }
            this.lastLen = this.work.find((w) => w.id === n.id)?.d;
          };
        } else {
          moveFn = (ev) => {
            const c2 = this.toContent(ev);
            const dt = (c2.x - x) / ppt;
            let newStart = ev.altKey ? anchor.t + dt : this.snapRel(anchor.t + dt);
            const minT = Math.min(...[...orig.values()].map((o) => o.t));
            let shift = newStart - anchor.t;
            if (minT + shift < 0) shift = -minT;
            const dp = Math.round((y - c2.y) / this.rowH);
            for (const w of this.work) {
              const o = orig.get(w.id);
              if (o) { w.t = Math.max(0, o.t + shift); w.p = this.snapPitch(Math.max(0, Math.min(127, o.p + dp)), this.keySnap); }
            }
            const np = this.snapPitch(Math.max(0, Math.min(127, anchor.p + dp)), this.keySnap);
            if (np !== lastPitch) { lastPitch = np; this.audition(np, n.v); }
          };
        }
      } else {
        // drag on empty space selects notes with a box (double-click adds a note)
        if (!e.shiftKey) this.sel.clear();
        const before = new Set(this.sel);
        this.box = { x1: x, y1: y, x2: x, y2: y };
        moveFn = (ev) => {
          const c2 = this.toContent(ev);
          this.box.x2 = c2.x; this.box.y2 = c2.y;
          const tx1 = Math.min(x, c2.x) / ppt; const tx2 = Math.max(x, c2.x) / ppt;
          const pHi = 127 - Math.floor(Math.min(y, c2.y) / this.rowH);
          const pLo = 127 - Math.floor(Math.max(y, c2.y) / this.rowH);
          this.sel = new Set(before);
          for (const n of this.clip.notes) if (n.t + n.d >= tx1 && n.t <= tx2 && n.p >= pLo && n.p <= pHi) this.sel.add(n.id);
        };
      }
      this.draw();
      const onMove = (ev) => { moveFn?.(ev); this.draw(); };
      const onUp = () => {
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        if (this.box) { this.box = null; this.draw(); return; }
        // skip committing a click that changed nothing
        if (this.work && JSON.stringify(this.work) === JSON.stringify(this.clip.notes)) { this.work = null; this.draw(); return; }
        this.commit();
      };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const { x, y } = this.toContent(e);
      const hit = this.noteAt(x, y);
      el.style.cursor = hit ? (hit.edge ? 'ew-resize' : 'grab') : 'default';
    });
  }

  bindKeys() {
    const c = this.keysCanvas;
    let held = null;
    const pitchAt = (e) => {
      const rect = c.getBoundingClientRect();
      return 127 - Math.floor((e.clientY - rect.top + this.scroll.scrollTop) / this.rowH);
    };
    const on = (p) => { held = p; if (this.track) this.engine.liveNoteOn(this.track.id, p, 100); else { this.litKeys.add(p); } this.draw(); };
    const off = () => { if (held != null && this.track) this.engine.liveNoteOff(this.track.id, held); this.litKeys.delete(held); held = null; this.draw(); };
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); on(pitchAt(e)); });
    c.addEventListener('pointermove', (e) => { if (held == null) return; const p = pitchAt(e); if (p !== held) { off(); on(p); } });
    c.addEventListener('pointerup', off);
    c.addEventListener('pointercancel', off);
    c.addEventListener('wheel', (e) => { this.scroll.scrollTop += e.deltaY; e.preventDefault(); }, { passive: false });
  }

  bindVelocity() {
    const c = this.velCanvas;
    c.addEventListener('pointerdown', (e) => {
      if (!this.clip) return;
      c.setPointerCapture(e.pointerId);
      this.beginWork();
      const rect = c.getBoundingClientRect();
      const onlySel = this.sel.size > 0;
      let lastX = e.clientX - rect.left;
      const apply = (ev) => {
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        const v = Math.max(1, Math.min(127, Math.round((1 - (y - 3) / (VEL_H - 6)) * 127)));
        const a = Math.min(lastX, x) - 4; const b = Math.max(lastX, x) + 4;
        for (const n of this.work) {
          if (onlySel && !this.sel.has(n.id)) continue;
          const nx = n.t * this.ppt - this.scroll.scrollLeft;
          if (nx >= a && nx <= b) n.v = v;
        }
        lastX = x;
        this.draw();
      };
      apply(e);
      const move = (ev) => apply(ev);
      const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); this.commit(); };
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
    });
  }

  // ---------- commands ----------
  targets() {
    const notes = this.work || this.clip.notes;
    return this.sel.size ? notes.filter((n) => this.sel.has(n.id)) : notes;
  }

  selectAll() { if (!this.clip) return; this.sel = new Set(this.clip.notes.map((n) => n.id)); this.draw(); }

  deleteSelected() {
    if (!this.clip || !this.sel.size) return;
    this.beginWork();
    this.work = this.work.filter((n) => !this.sel.has(n.id));
    this.sel.clear();
    this.commit();
  }

  transpose(semis) {
    if (!this.clip) return;
    this.beginWork();
    for (const n of this.targets()) n.p = Math.max(0, Math.min(127, n.p + semis));
    this.commit();
  }

  nudge(dir) {
    if (!this.clip || !this.sel.size) return;
    this.beginWork();
    const step = this.gridLen();
    const tg = this.targets();
    const minT = Math.min(...tg.map((n) => n.t));
    const shift = dir < 0 ? -Math.min(step, minT) : step;
    for (const n of tg) n.t += shift;
    this.commit();
  }

  duplicate() {
    if (!this.clip || !this.sel.size) return;
    this.beginWork();
    const tg = this.targets();
    const start = Math.min(...tg.map((n) => n.t));
    const end = Math.max(...tg.map((n) => n.t + n.d));
    const span = this.snapRel(end - start) || this.gridLen();
    const copies = tg.map((n) => ({ ...n, id: newId(), t: n.t + span }));
    this.work.push(...copies);
    this.sel = new Set(copies.map((n) => n.id));
    this.commit();
  }

  copy() {
    if (!this.clip || !this.sel.size) return;
    const tg = this.clip.notes.filter((n) => this.sel.has(n.id));
    const start = Math.min(...tg.map((n) => n.t));
    this.clipboard = tg.map((n) => ({ ...n, t: n.t - start }));
    toast(`Copied ${tg.length} note${tg.length === 1 ? '' : 's'}.`);
  }

  paste() {
    if (!this.clip || !this.clipboard?.length) return;
    // paste at the playhead if it's inside this clip, otherwise right after the selection
    const c = this.clip;
    let at = this.engine.currentTick() - c.start;
    if (at < 0 || at > patternLength(c)) {
      const sel = c.notes.filter((n) => this.sel.has(n.id));
      at = sel.length ? Math.max(...sel.map((n) => n.t + n.d)) : 0;
    }
    at = this.snapRel(at);
    this.beginWork();
    const copies = this.clipboard.map((n) => ({ ...n, id: newId(), t: n.t + at }));
    this.work.push(...copies);
    this.sel = new Set(copies.map((n) => n.id));
    this.commit();
  }

  quantize({ grid, strength, swing, ends }) {
    if (!this.clip) return;
    const c = this.clip;
    const m = this.meter;
    this.beginWork();
    const tg = this.targets();
    const s = strength / 100;
    for (const n of tg) {
      const abs = c.start + n.t;
      let target = m.snap(abs, grid);
      if (swing && m.gridIndexInBar(target, grid) % 2 === 1) target += (swing / 100) * (grid / 3);
      const oldEnd = n.t + n.d;
      const newT = Math.max(0, n.t + (target - c.start - n.t) * s);
      n.t = Math.round(newT);
      if (ends) {
        const endTarget = m.snap(c.start + oldEnd, grid) - c.start;
        const newEnd = oldEnd + (endTarget - oldEnd) * s;
        n.d = Math.max(Math.round(grid / 4), Math.round(newEnd - n.t));
      }
      // without "note ends", notes keep their length and just move
    }
    this.commit(`Quantized ${tg.length} note${tg.length === 1 ? '' : 's'}.`);
  }

  // ---------- key, chords and writing tools ----------
  /** Pitch classes of the song's key, tonic first. */
  scalePcs() { return diatonic(songKey(this.store.project)).map((c) => c.root); }

  refreshKeyBtns() {
    this.scaleBtn.classList.toggle('active', this.scaleOn);
    this.snapBtn.classList.toggle('active', this.keySnap);
    const k = keyName(songKey(this.store.project));
    this.scaleBtn.textContent = `Key: ${k}`;
    this.snapBtn.title = `Snap to key: new and moved notes only land on notes in ${k} — no wrong notes`;
  }

  /** Nearest pitch that's in the key (ties go up). */
  snapPitch(p, on = true) {
    if (!on) return p;
    const sc = this.scalePcs();
    for (let d = 0; d < 7; d++) {
      if (sc.includes((((p + d) % 12) + 12) % 12) && p + d <= 127) return p + d;
      if (sc.includes((((p - d) % 12) + 12) % 12) && p - d >= 0) return p - d;
    }
    return p;
  }

  /** The notes to add for one double-click: a single note, or a chord stacked in the key from p. */
  chordFrom(p) {
    if (this.chordMode === 'off') return [p];
    if (this.chordMode === 'power') return [p, p + 7, p + 12];
    if (this.chordMode === 'octave') return [p, p + 12];
    const sc = this.scalePcs();
    const deg = sc.indexOf(((p % 12) + 12) % 12);
    if (deg < 0) return [p];
    // walk up the scale: the 3rd, 5th, 7th (and 9th) above the root
    const up = (steps) => {
      let q = p; let d = deg;
      for (let i = 0; i < steps; i++) { const next = sc[(d + 1) % 7]; q += ((next - sc[d % 7]) + 12) % 12; d = (d + 1) % 7; }
      return q;
    };
    const iv = this.chordMode === 'seventh' ? [0, 2, 4, 6] : this.chordMode === 'add9' ? [0, 2, 4, 8] : [0, 2, 4];
    return iv.map(up);
  }

  /** Notes grouped into chords: notes that start together (within a 1/64) form one group. */
  chordGroups(notes) {
    const sorted = [...notes].sort((a, b) => a.t - b.t || a.p - b.p);
    const groups = [];
    for (const n of sorted) {
      const g = groups[groups.length - 1];
      if (g && n.t - g[0].t <= PPQ / 16) g.push(n); else groups.push([n]);
    }
    return groups;
  }

  toolsMenu(e) {
    if (!this.clip) return;
    const r = e.currentTarget.getBoundingClientRect();
    const what = this.sel.size ? `${this.sel.size} selected` : 'all notes';
    popupMenu(r.left, r.bottom + 2, [
      { label: 'Humanize…', hint: what, onClick: () => this.humanizeDialog() },
      { label: 'Arpeggiate chords…', hint: what, onClick: () => this.arpDialog() },
      { label: 'Strum down', hint: 'low → high, like a guitar', onClick: () => this.strum(1) },
      { label: 'Strum up', hint: 'high → low', onClick: () => this.strum(-1) },
      { label: 'Legato', hint: 'stretch notes to the next one', onClick: () => this.legato() },
      { label: 'Fit notes to key', hint: keyName(songKey(this.store.project)), onClick: () => this.fitToKey() },
    ]);
  }

  ticksPerMs() {
    const bpm = new TempoMap(this.store.project.tempos).bpmAt(this.clip.start);
    return (bpm / 60) * PPQ / 1000;
  }

  /** Small random shifts in timing and velocity so programmed parts feel played. */
  humanize({ ms, vel }, seed = Date.now()) {
    let x = seed % 2147483647 || 1;
    const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    const bell = () => (rnd() + rnd() + rnd()) / 1.5 - 1; // -1..1, most values near 0
    const maxT = ms * this.ticksPerMs();
    this.beginWork();
    const tg = this.targets();
    for (const n of tg) {
      if (maxT) { const nt = Math.max(0, Math.round(n.t + bell() * maxT)); n.d = Math.max(15, n.d - (nt - n.t)); n.t = nt; }
      if (vel) n.v = Math.max(1, Math.min(127, Math.round(n.v + bell() * vel)));
    }
    this.commit(`Humanized ${tg.length} note${tg.length === 1 ? '' : 's'}.`);
  }

  humanizeDialog() {
    const ms = h('input', { type: 'range', min: 0, max: 40, step: 1, value: this.human.ms });
    const msL = h('span', { class: 'qv' }, `±${this.human.ms} ms`);
    ms.oninput = () => { msL.textContent = `±${ms.value} ms`; };
    const vel = h('input', { type: 'range', min: 0, max: 40, step: 1, value: this.human.vel });
    const velL = h('span', { class: 'qv' }, `±${this.human.vel}`);
    vel.oninput = () => { velL.textContent = `±${vel.value}`; };
    openModal({
      title: `Humanize ${this.sel.size ? 'selected notes' : 'all notes'}`,
      body: h('div', {},
        h('label', { class: 'row' }, h('span', {}, 'Timing'), ms, msL),
        h('label', { class: 'row' }, h('span', {}, 'Velocity'), vel, velL),
        h('div', { class: 'hint' }, 'Nudges each note a little early or late and a little softer or harder — most notes only a tiny bit, the way a real player drifts. 5–15 ms sounds natural; more sounds sloppy.')),
      buttons: [{ label: 'Cancel' }, { label: 'Humanize', kind: 'primary', onClick: () => { this.human = { ms: +ms.value, vel: +vel.value }; this.humanize(this.human); } }],
    });
  }

  /** Turn held chords into arpeggios. */
  arpeggiate({ mode, rate, octaves, gate }, seed = 12345) {
    let x = seed;
    const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    this.beginWork();
    const tg = this.targets();
    const ids = new Set(tg.map((n) => n.id));
    const out = [];
    let made = 0;
    for (const g of this.chordGroups(tg)) {
      if (g.length < 2 && octaves < 2) { out.push(...g); continue; }
      const base = [...new Set(g.map((n) => n.p))].sort((a, b) => a - b);
      let seq = [];
      for (let o = 0; o < octaves; o++) seq.push(...base.map((p) => p + 12 * o));
      seq = seq.filter((p) => p <= 127);
      if (mode === 'down') seq.reverse();
      else if (mode === 'updown') seq = seq.concat(seq.slice(1, -1).reverse());
      else if (mode === 'downup') { const d = [...seq].reverse(); seq = d.concat(d.slice(1, -1).reverse()); }
      else if (mode === 'played') seq = g.map((n) => n.p);
      const start = g[0].t;
      const end = Math.max(...g.map((n) => n.t + n.d));
      const v = Math.round(g.reduce((a, n) => a + n.v, 0) / g.length);
      let i = 0;
      for (let t = start; t < end - 1; t += rate, i++) {
        const p = mode === 'random' ? seq[Math.floor(rnd() * seq.length)] : seq[i % seq.length];
        out.push({ id: newId(), t: Math.round(t), d: Math.max(15, Math.round(Math.min(rate * gate / 100, end - t))), p, v });
      }
      made++;
    }
    this.work = this.work.filter((n) => !ids.has(n.id)).concat(out);
    this.sel = new Set(out.map((n) => n.id));
    this.commit(made ? `Arpeggiated ${made} chord${made === 1 ? '' : 's'}.` : 'Nothing to arpeggiate — select some chords (notes that start together) first.');
  }

  arpDialog() {
    const a = this.arp;
    const modeSel = h('select', {}, [['up', 'Up'], ['down', 'Down'], ['updown', 'Up and down'], ['downup', 'Down and up'], ['random', 'Random'], ['played', 'In the order played']]
      .map(([v, l]) => h('option', { value: v, selected: v === a.mode }, l)));
    const rateSel = h('select', {}, NOTE_GRIDS.filter((g) => g.value !== 'off' && g.value <= PPQ).map((g) => h('option', { value: String(g.value), selected: Math.abs(g.value - a.rate) < 0.01 }, g.label)));
    const octSel = h('select', {}, [1, 2, 3].map((o) => h('option', { value: String(o), selected: o === a.octaves }, `${o} octave${o > 1 ? 's' : ''}`)));
    const gate = h('input', { type: 'range', min: 10, max: 100, step: 5, value: a.gate });
    const gateL = h('span', { class: 'qv' }, `${a.gate}%`);
    gate.oninput = () => { gateL.textContent = `${gate.value}%`; };
    openModal({
      title: 'Arpeggiate chords',
      body: h('div', {},
        h('label', { class: 'row' }, h('span', {}, 'Pattern'), modeSel),
        h('label', { class: 'row' }, h('span', {}, 'Speed'), rateSel),
        h('label', { class: 'row' }, h('span', {}, 'Range'), octSel),
        h('label', { class: 'row' }, h('span', {}, 'Note length'), gate, gateL),
        h('div', { class: 'hint' }, 'Every chord (notes that start together) becomes a run of single notes that lasts as long as the chord did. Tip: add chords with Add → Chords, then arpeggiate them. Undo brings the chords back.')),
      buttons: [{ label: 'Cancel' }, {
        label: 'Arpeggiate', kind: 'primary',
        onClick: () => { this.arp = { mode: modeSel.value, rate: +rateSel.value, octaves: +octSel.value, gate: +gate.value }; this.arpeggiate(this.arp); },
      }],
    });
  }

  /** Spread each chord's notes out a little, like a strum. dir 1 = low to high. */
  strum(dir) {
    this.beginWork();
    const step = Math.round(18 * this.ticksPerMs()); // ~18 ms between strings
    let made = 0;
    for (const g of this.chordGroups(this.targets())) {
      if (g.length < 2) continue;
      const order = [...g].sort((a, b) => (a.p - b.p) * dir);
      const t0 = Math.min(...g.map((n) => n.t));
      order.forEach((n, i) => { const end = n.t + n.d; n.t = t0 + i * step; n.d = Math.max(15, end - n.t); });
      made++;
    }
    this.commit(made ? `Strummed ${made} chord${made === 1 ? '' : 's'}.` : 'Nothing to strum — select some chords first.');
  }

  /** Each note lasts until the next note starts. */
  legato() {
    this.beginWork();
    const groups = this.chordGroups(this.targets());
    for (let i = 0; i < groups.length - 1; i++) for (const n of groups[i]) n.d = Math.max(15, groups[i + 1][0].t - n.t);
    this.commit('Notes stretched to the next note.');
  }

  fitToKey() {
    this.beginWork();
    let moved = 0;
    for (const n of this.targets()) { const q = this.snapPitch(n.p); if (q !== n.p) { n.p = q; moved++; } }
    this.commit(moved ? `Moved ${moved} note${moved === 1 ? '' : 's'} into ${keyName(songKey(this.store.project))}.` : 'Every note is already in the key.');
  }

  quantizeDialog() {
    if (!this.clip) return;
    const q = this.quant;
    const gridSel = h('select', {}, NOTE_GRIDS.filter((g) => g.value !== 'off').map((g) => h('option', { value: String(g.value), selected: Math.abs(g.value - q.grid) < 0.01 }, g.label)));
    const str = h('input', { type: 'range', min: 0, max: 100, step: 1, value: q.strength });
    const strL = h('span', { class: 'qv' }, `${q.strength}%`);
    str.oninput = () => { strL.textContent = `${str.value}%`; };
    const sw = h('input', { type: 'range', min: 0, max: 100, step: 1, value: q.swing });
    const swL = h('span', { class: 'qv' }, `${q.swing}%`);
    sw.oninput = () => { swL.textContent = `${sw.value}%`; };
    const ends = h('input', { type: 'checkbox', checked: q.ends });
    const count = this.sel.size || this.clip.notes.length;
    openModal({
      title: `Quantize ${this.sel.size ? `${count} selected` : `all ${count}`} note${count === 1 ? '' : 's'}`,
      body: h('div', {},
        h('label', { class: 'row' }, h('span', {}, 'Grid'), gridSel),
        h('label', { class: 'row' }, h('span', {}, 'Strength'), str, strL),
        h('label', { class: 'row' }, h('span', {}, 'Swing'), sw, swL),
        h('label', { class: 'row' }, h('span', {}, 'Note ends'), h('span', { class: 'chk' }, ends, ' also snap note lengths')),
        h('div', { class: 'hint' }, 'Strength below 100% moves notes only part of the way to the grid, keeping some human feel. Swing delays every second grid step (100% = triplet shuffle). Press Q to quantize again with these settings.')),
      buttons: [{ label: 'Cancel' }, {
        label: 'Quantize', kind: 'primary',
        onClick: () => {
          this.quant = { grid: +gridSel.value, strength: +str.value, swing: +sw.value, ends: ends.checked };
          this.quantize(this.quant);
        },
      }],
    });
  }

  /** Keyboard shortcuts while the piano roll is in use. Returns true when handled. */
  handleKey(e) {
    if (!this.clip || !this.active) return false;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyA') { this.selectAll(); return true; }
    if (ctrl && e.code === 'KeyC') { this.copy(); return true; }
    if (ctrl && e.code === 'KeyV') { this.paste(); return true; }
    if (ctrl && e.code === 'KeyD') { this.duplicate(); return true; }
    if (ctrl) return false;
    if (e.code === 'Delete' || e.code === 'Backspace') { this.deleteSelected(); return true; }
    // ↑ / ↓ move selected notes; with nothing selected they push the pitch-bend wheel
    if (e.code === 'ArrowUp' && this.sel.size) { this.transpose(e.shiftKey ? 12 : 1); return true; }
    if (e.code === 'ArrowDown' && this.sel.size) { this.transpose(e.shiftKey ? -12 : -1); return true; }
    if (e.code === 'ArrowLeft') { this.nudge(-1); return true; }
    if (e.code === 'ArrowRight') { this.nudge(1); return true; }
    if (e.code === 'KeyQ') { this.quantize(this.quant); return true; }
    if (e.code === 'Escape') { this.sel.clear(); this.draw(); return true; }
    return false;
  }
}

export function setup(canvas, w, hgt, dpr) {
  const W = Math.max(1, Math.floor(w * dpr));
  const H = Math.max(1, Math.floor(hgt * dpr));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${hgt}px`;
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, hgt);
  return g;
}
