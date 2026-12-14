// Track headers (left column) and mixer strips.
import { PRESETS, colorForTrack, CATEGORY_COLORS, TRACK_COLORS } from '../audio/presets.js';
import { h, confirmBox } from './dom.js';
import { KITS } from '../audio/drums.js';
import { targetsFor, activeLane } from '../automation.js';
import { uid } from '../project.js';

export const fmtDb = (db) => (db <= -60 ? '-∞ dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`);
const fmtPan = (p) => (Math.abs(p) < 0.01 ? 'C' : p < 0 ? `L${Math.round(-p * 100)}` : `R${Math.round(p * 100)}`);

function instrumentSelect(track, onChange) {
  const sel = h('select', { title: 'Instrument', onchange: (e) => onChange(e.target.value), onpointerdown: (e) => e.stopPropagation() });
  const cats = [...new Set(PRESETS.map((p) => p.category))];
  for (const cat of cats) {
    const og = h('optgroup', { label: cat });
    for (const p of PRESETS.filter((x) => x.category === cat)) {
      og.append(h('option', { value: p.id, selected: track.instrument?.preset === p.id }, p.name));
    }
    sel.append(og);
  }
  return sel;
}

export class TrackHeaders {
  constructor({ store, engine, onShowFx, onShowInstrument, onMenu }) {
    this.onMenu = onMenu;
    this.store = store;
    this.engine = engine;
    this.onShowFx = onShowFx;
    this.onShowInstrument = onShowInstrument;
    this.el = document.getElementById('track-headers');
    this.meters = new Map();
  }

  /** Show automation lanes for a track (adding a lane for `target` if given). */
  showAutomation(trackId, target) {
    this.store.mutate((p) => {
      const t = p.tracks.find((x) => x.id === trackId);
      if (!t) return;
      t.automation ||= [];
      if (target && !t.automation.some((a) => a.target === target)) t.automation.push({ id: uid('au'), target, points: [] });
      if (!t.automation.length) t.automation.push({ id: uid('au'), target: 'volume', points: [] });
      t.showAuto = true;
    });
  }

  autoHeader(t, lane) {
    const targets = targetsFor(t);
    const used = new Set((t.automation || []).map((a) => a.target));
    const sel = h('select', {
      title: 'What this lane controls',
      onchange: (e) => this.store.mutate((p) => {
        const a = p.tracks.find((x) => x.id === t.id).automation.find((x) => x.id === lane.id);
        a.target = e.target.value;
        a.points = [];
      }),
    }, targets.map((tg) => h('option', { value: tg.key, selected: tg.key === lane.target, disabled: tg.key !== lane.target && used.has(tg.key) }, tg.label)));
    const unused = targets.find((tg) => !used.has(tg.key));
    return h('div', { class: 'ah', 'data-track': t.id },
      h('div', { class: 'row' }, sel,
        h('button', {
          class: 'sb', title: 'Clear all points in this lane',
          onclick: () => this.store.mutate((p) => { p.tracks.find((x) => x.id === t.id).automation.find((x) => x.id === lane.id).points = []; }),
        }, '⌫'),
        h('button', {
          class: 'sb del', title: 'Remove this lane (and its automation)',
          onclick: () => this.store.mutate((p) => {
            const x = p.tracks.find((y) => y.id === t.id);
            x.automation = x.automation.filter((a) => a.id !== lane.id);
            if (!x.automation.length) x.showAuto = false;
          }),
        }, '✕')),
      h('div', { class: 'row' },
        h('span', { class: 'alabel' }, lane.points.length ? `${lane.points.length} point${lane.points.length === 1 ? '' : 's'}` : 'click the lane to add points'),
        h('div', { class: 'spacer' }),
        unused ? h('button', { class: 'pbtn', title: 'Add another automation lane', onclick: () => this.showAutomation(t.id, unused.key) }, '+ Lane') : null));
  }

  render() {
    const { project, ui } = this.store;
    this.el.innerHTML = '';
    this.meters.clear();
    if (ui.showTempo) {
      const n = project.tempos.length;
      this.el.append(h('div', { class: 'ah tempo' },
        h('div', { class: 'row' }, h('b', {}, '⏱ Tempo'), h('div', { class: 'spacer' }),
          h('button', { class: 'sb', title: 'Remove tempo changes (keep the starting tempo)', onclick: () => this.store.mutate((p) => { p.tempos = [{ tick: 0, bpm: p.tempos[0].bpm }]; }) }, '⌫')),
        h('span', { class: 'alabel' }, n > 1 ? `${n} tempo points — the song speeds up / slows down` : 'click the lane to add tempo changes')));
    }
    if (ui.showTuning) {
      const n = project.tuning?.points?.length || 0;
      this.el.append(h('div', { class: 'ah tempo' },
        h('div', { class: 'row' }, h('b', {}, '𝄞 Tuning'), h('div', { class: 'spacer' }),
          h('button', { class: 'sb', title: 'Remove tuning changes (keep A4 = the song tuning)', onclick: () => this.store.mutate((p) => { p.tuning = { ...(p.tuning || {}), points: [] }; }) }, '⌫')),
        h('span', { class: 'alabel' }, n ? `${n} tuning points (A4 in Hz)` : `A4 = ${(project.tuning?.a4 || 440)} Hz — click the lane to bend the whole song's pitch`)));
    }
    project.tracks.forEach((t) => {
      const selected = t.id === ui.selectedTrackId;
      const nameEl = h('div', {
        class: `name ${t.customName ? 'custom' : ''}`,
        title: t.customName ? 'Custom name — double-click to rename (clear it to go back to automatic naming)' : 'Named automatically after its instrument — double-click to rename',
        ondblclick: (e) => { e.stopPropagation(); this.rename(t, nameEl); },
      }, t.name);
      const meter = h('i');
      this.meters.set(t.id, meter);
      const volLabel = h('span', { class: 'vol-label' }, fmtDb(t.volume));
      const row2 = t.type === 'instrument'
        ? instrumentSelect(t, (v) => this.store.mutate((p) => { p.tracks.find((x) => x.id === t.id).instrument = { preset: v, params: {} }; }))
        : t.type === 'drums'
          ? h('select', {
            class: 'kit', title: 'Drum kit', onpointerdown: (e) => e.stopPropagation(),
            onchange: (e) => this.store.mutate((p) => { p.tracks.find((x) => x.id === t.id).drums = { ...(p.tracks.find((x) => x.id === t.id).drums || {}), kit: e.target.value, pads: {} }; }),
          }, KITS.map((k) => h('option', { value: k.id, selected: k.id === t.drums.kit }, k.name)))
          : t.type === 'sampler'
            ? h('button', { class: 'pbtn smp-btn', title: 'Open the sampler settings', onclick: (e) => { e.stopPropagation(); this.onShowInstrument?.(t.id); } },
              t.sampler?.audioId ? `🎛 ${t.sampler.name || 'Sample'} — edit` : '🎛 Load a sound…')
            : h('span', { class: 'type-tag' },
            h('button', {
              class: `sb mon ${t.input?.monitor ? 'active' : ''}`, title: 'Monitoring: hear yourself through this track (use headphones)',
              onclick: (e) => { e.stopPropagation(); this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === t.id); x.input = { ...(x.input || {}), monitor: !x.input?.monitor }; }); },
            }, '🎧'),
            h('button', {
              class: `sb arm ${t.armed ? 'active' : ''}`, title: 'Arm for recording: every armed track records at once (each from its own input) when you press ● or R',
              onclick: (e) => {
                e.stopPropagation();
                this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === t.id); x.armed = !x.armed; });
                // open the track's input now so its level shows and monitoring works before recording
                if (!t.armed) this.engine.inputFor(t.input?.deviceId, t.input?.channel || 'both').then(() => this.engine.syncInput()).catch(() => {});
              },
            }, '●'),
            ` ${t.armed ? `armed${t.input?.channel && t.input.channel !== 'both' ? ` · in ${t.input.channel}` : ''}` : t.clips.length ? `${t.clips.length} take${t.clips.length === 1 ? '' : 's'}` : 'select + R to record'}`);
      const el = h('div', {
        class: `th ${selected ? 'selected' : ''}`,
        'data-track': t.id,
        onpointerdown: (e) => { if (e.button === 2 && this.multi().includes(t.id)) return; this.pick(e, t.id); },
        oncontextmenu: (e) => { e.preventDefault(); if (!this.multi().includes(t.id)) this.pick({}, t.id); this.onMenu?.(e, this.multi()); },
      },
      h('div', { class: 'color', title: 'Track color — click to change', style: { background: colorForTrack(t) }, onclick: (e) => this.colorPicker(e, t) }),
      h('div', { class: 'body' },
        h('div', { class: 'row' },
          nameEl,
          this.engine.isLoading(t.id) ? h('span', { class: 'loading-tag', title: 'Downloading instrument samples' }, '⏳') : null,
          t.type !== 'audio' ? h('span', { class: 'live-ind', title: 'Your MIDI keyboard and computer keyboard play this track' }, '🎹') : null,
          h('button', { class: `sb m ${t.mute ? 'active' : ''}`, title: 'Mute', onclick: () => this.toggle(t, 'mute') }, 'M'),
          h('button', { class: `sb s ${t.solo ? 'active' : ''}`, title: 'Solo', onclick: () => this.toggle(t, 'solo') }, 'S'),
          h('button', {
            class: `sb fxb ${(t.fx || []).length ? 'active' : ''}`, title: `Effects${(t.fx || []).length ? ` (${t.fx.length})` : ''}`,
            onclick: () => this.onShowFx?.(t.id),
          }, 'FX'),
          h('button', {
            class: `sb a ${t.showAuto ? 'active' : ''}`, title: 'Show / hide automation lanes',
            onclick: () => { if (t.showAuto) this.store.mutate((p) => { p.tracks.find((x) => x.id === t.id).showAuto = false; }); else this.showAutomation(t.id); },
          }, 'A'),
          h('button', { class: 'sb del', title: 'Delete track', onclick: () => this.remove(t) }, '✕')),
        h('div', { class: 'row' }, row2),
        h('div', { class: 'row' },
          h('input', {
            type: 'range', min: -60, max: 6, step: 0.1, value: t.volume,
            title: activeLane(t, 'volume') ? 'Volume is automated — edit its lane (this level is used when there are no points)' : 'Volume (double-click to reset)',
            oninput: (e) => { const v = +e.target.value; volLabel.textContent = fmtDb(v); this.setVol(t, v); },
            onchange: () => this.store.emit('project'),
            ondblclick: () => { this.setVol(t, 0); this.store.emit('project'); },
          }),
          volLabel)),
      h('div', { class: 'hmeter' }, meter));
      this.el.append(el);
      if (t.showAuto) for (const lane of t.automation || []) this.el.append(this.autoHeader(t, lane));
    });
  }

  colorPicker(e, t) {
    e.stopPropagation();
    document.querySelector('.popmenu')?.remove();
    const set = (c) => { menu.remove(); this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === t.id); if (c) x.color = c; else delete x.color; }); };
    const cur = colorForTrack(t);
    const menu = h('div', { class: 'popmenu colorpop' },
      h('div', { class: 'swatches' }, TRACK_COLORS.map((c) => h('button', { class: `swatch ${c === cur ? 'on' : ''}`, style: { background: c }, title: c, onclick: () => set(c) }))),
      h('label', { class: 'popitem custom-color' }, 'Custom…', h('input', { type: 'color', value: cur, onchange: (ev) => set(ev.target.value) })),
      h('button', { class: 'popitem', onclick: () => set(null) }, 'Automatic', h('small', {}, 'by instrument type')));
    document.body.append(menu);
    const r = e.target.getBoundingClientRect();
    menu.style.left = `${r.right + 6}px`;
    menu.style.top = `${Math.min(r.top, window.innerHeight - menu.getBoundingClientRect().height - 8)}px`;
    const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
    setTimeout(() => document.addEventListener('pointerdown', close, true), 0);
  }

  /** Selected tracks, in song order (Ctrl/Shift-click selects several). */
  multi() {
    const ui = this.store.ui;
    const ids = new Set(ui.selectedTrackIds || []);
    if (ui.selectedTrackId) ids.add(ui.selectedTrackId);
    return this.store.project.tracks.filter((t) => ids.has(t.id)).map((t) => t.id);
  }

  pick(e, id) {
    const ui = this.store.ui;
    ui.focus = 'track';
    if (e.ctrlKey || e.metaKey) {
      const cur = new Set(this.multi());
      if (cur.has(id) && cur.size > 1) { cur.delete(id); if (ui.selectedTrackId === id) ui.selectedTrackId = [...cur][0]; } else { cur.add(id); ui.selectedTrackId = id; }
      ui.selectedTrackIds = [...cur];
    } else if (e.shiftKey && ui.selectedTrackId) {
      const ids = this.store.project.tracks.map((t) => t.id);
      const a = ids.indexOf(ui.selectedTrackId); const b = ids.indexOf(id);
      ui.selectedTrackIds = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
    } else {
      ui.selectedTrackIds = [id];
      if (ui.selectedTrackId === id) { this.updateSelection(); return; }
      ui.selectedTrackId = id;
    }
    this.store.emit('selection');
    this.store.emit('ui');
  }

  updateSelection() {
    const id = this.store.ui.selectedTrackId;
    const multi = new Set(this.multi());
    this.el.querySelectorAll('.th').forEach((e) => {
      e.classList.toggle('selected', e.dataset.track === id);
      e.classList.toggle('multi', multi.size > 1 && multi.has(e.dataset.track));
    });
  }

  setVol(t, v) {
    this.store.mutate((p) => { p.tracks.find((x) => x.id === t.id).volume = v; }, { merge: `vol:${t.id}`, silent: true });
  }

  toggle(t, key) {
    this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === t.id); x[key] = !x[key]; });
  }

  async remove(t) {
    const hasClips = t.clips.length > 0;
    if (hasClips && !(await confirmBox('Delete track?', `"${t.name}" and its ${t.clips.length} clip(s) will be deleted. You can undo this.`, 'Delete', true))) return;
    this.store.mutate((p) => { p.tracks = p.tracks.filter((x) => x.id !== t.id); });
    this.store.fixSelection();
    this.store.emit('project');
  }

  rename(t, nameEl) {
    const input = h('input', { type: 'text', value: t.name, maxlength: 60 });
    nameEl.innerHTML = '';
    nameEl.append(input);
    input.focus(); input.select();
    let done = false;
    const finish = (save) => {
      if (done) return; done = true;
      if (!save) { this.render(); return; }
      const v = input.value.trim();
      this.store.mutate((p) => {
        const x = p.tracks.find((y) => y.id === t.id);
        if (v) { x.name = v; x.customName = true; } else { x.customName = false; }
      });
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  updateMeters() {
    if (this.lufsEl) {
      const l = this.engine.masterLufs?.() ?? -Infinity;
      this.lufsEl.textContent = Number.isFinite(l) && l > -60 ? `${l.toFixed(1)} LUFS` : '— LUFS';
      this.lufsEl.classList.toggle('hot', l > -8);
    }
    for (const [id, el] of this.meters) {
      const pk = this.engine.trackPeak(id);
      el.style.height = `${Math.min(100, Math.sqrt(pk) * 100)}%`;
    }
  }
}

export class Mixer {
  constructor({ store, engine, onBusFx, onPump }) {
    this.store = store;
    this.engine = engine;
    this.onBusFx = onBusFx;
    this.onPump = onPump;
    this.el = document.getElementById('mixer-strips');
    this.meters = new Map();
  }

  render() {
    const { project, ui } = this.store;
    this.el.innerHTML = '';
    this.meters.clear();
    for (const t of project.tracks) {
      this.el.append(this.strip({
        id: t.id,
        name: t.name,
        color: colorForTrack(t),
        volume: t.volume,
        pan: t.pan,
        selected: t.id === ui.selectedTrackId,
        track: t,
      }));
    }
    for (const b of project.buses || []) {
      this.el.append(this.strip({ id: b.id, name: `${b.name} bus`, color: '#5b6b7c', volume: b.volume || 0, bus: b }));
    }
    this.el.append(this.strip({ id: 'master', name: 'Master', color: CATEGORY_COLORS.Brass, volume: project.masterVolume, master: true }));
  }

  /** A little "send" slider: how much of this track goes to a shared reverb/delay bus. */
  sendRow(track, bus) {
    const v = track.sends?.[bus.id] || 0;
    const lab = h('span', { class: 'sendv' }, `${Math.round(v * 100)}`);
    return h('label', { class: 'send', title: `Send to the ${bus.name} bus — 0 = dry, 100 = lots of ${bus.name.toLowerCase()} (double-click for none)` },
      h('span', { class: 'sendn' }, bus.name.slice(0, 3)),
      h('input', {
        type: 'range', min: 0, max: 1, step: 0.01, value: v,
        oninput: (e) => {
          const x = +e.target.value; lab.textContent = `${Math.round(x * 100)}`;
          this.store.mutate((p) => { const t = p.tracks.find((y) => y.id === track.id); t.sends = { ...(t.sends || {}), [bus.id]: x }; }, { merge: `send:${track.id}:${bus.id}`, silent: true });
        },
        onchange: () => this.store.emit('project'),
        ondblclick: () => this.store.mutate((p) => { const t = p.tracks.find((y) => y.id === track.id); t.sends = { ...(t.sends || {}), [bus.id]: 0 }; }),
      }), lab);
  }

  strip({ id, name, color, volume, pan, selected, master, track, bus }) {
    const meter = h('i');
    this.meters.set(id, meter);
    const db = h('div', { class: 'db' }, fmtDb(volume));
    const setVol = (v) => {
      db.textContent = fmtDb(v);
      this.store.mutate((p) => {
        if (master) p.masterVolume = v;
        else if (bus) p.buses.find((x) => x.id === id).volume = v;
        else p.tracks.find((x) => x.id === id).volume = v;
      }, { merge: `vol:${id}`, silent: true });
    };
    const fader = h('input', {
      class: 'fader', type: 'range', min: -60, max: 6, step: 0.1, value: volume, title: 'Volume (double-click to reset)',
      oninput: (e) => setVol(+e.target.value),
      onchange: () => this.store.emit('project'),
      ondblclick: () => { setVol(0); this.store.emit('project'); },
    });
    const kids = [
      h('div', { class: 'sname', style: { background: color }, title: name }, name),
      h('div', { class: 'fader-wrap' }, fader, h('div', { class: 'vmeter' }, meter)),
      db,
    ];
    if (bus) {
      kids.push(h('div', { class: 'btns' },
        h('button', { class: `sb m ${bus.mute ? 'active' : ''}`, title: 'Mute this bus', onclick: () => this.store.mutate((p) => { const x = p.buses.find((y) => y.id === id); x.mute = !x.mute; }) }, 'M')),
      h('button', { class: 'sb wide', title: 'Edit the effects on this shared bus', onclick: () => this.onBusFx?.(id) }, 'FX…'));
    } else if (master) {
      const lufs = h('div', { class: 'lufs', title: 'Short-term loudness of the mix. Streaming services play songs at about −14 LUFS.' }, '— LUFS');
      this.lufsEl = lufs;
      const boostLab = h('div', { class: 'plabel' }, `Loudness +${(this.store.project.masterBoost || 0).toFixed(1)} dB`);
      kids.push(h('input', {
        class: 'pan', type: 'range', min: 0, max: 12, step: 0.5, value: this.store.project.masterBoost || 0,
        title: 'Push the whole mix into the limiter: louder, without clipping (too much squashes the punch). Double-click for 0.',
        oninput: (e) => {
          const v = +e.target.value; boostLab.textContent = `Loudness +${v.toFixed(1)} dB`;
          this.store.mutate((p) => { p.masterBoost = v; }, { merge: 'boost', silent: true });
        },
        onchange: () => this.store.emit('project'),
        ondblclick: () => this.store.mutate((p) => { p.masterBoost = 0; }),
      }), boostLab, lufs);
    } else {
      const plabel = h('div', { class: 'plabel' }, `Pan ${fmtPan(pan)}`);
      kids.push(h('input', {
        class: 'pan', type: 'range', min: -1, max: 1, step: 0.01, value: pan, title: 'Pan (double-click to center)',
        oninput: (e) => {
          const v = +e.target.value; plabel.textContent = `Pan ${fmtPan(v)}`;
          this.store.mutate((p) => { p.tracks.find((x) => x.id === id).pan = v; }, { merge: `pan:${id}`, silent: true });
        },
        onchange: () => this.store.emit('project'),
        ondblclick: () => this.store.mutate((p) => { p.tracks.find((x) => x.id === id).pan = 0; }),
      }), plabel);
      kids.push(h('div', { class: 'btns' },
        h('button', { class: `sb m ${track.mute ? 'active' : ''}`, onclick: () => this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === id); x.mute = !x.mute; }) }, 'M'),
        h('button', { class: `sb s ${track.solo ? 'active' : ''}`, onclick: () => this.store.mutate((p) => { const x = p.tracks.find((y) => y.id === id); x.solo = !x.solo; }) }, 'S')));
      for (const b of this.store.project.buses || []) kids.push(this.sendRow(track, b));
      const src = track.duck?.source && this.store.project.tracks.find((x) => x.id === track.duck.source);
      kids.push(h('button', {
        class: `sb wide ${src && !track.duck.off ? 'active' : ''}`,
        title: src ? `Pumps (ducks) whenever ${src.name} hits. Click to change.` : 'Sidechain pump: duck this track every time another track (like the kick) hits',
        onclick: () => this.onPump?.(id),
      }, src && !track.duck.off ? `Pump ← ${src.name}` : 'Pump…'));
    }
    return h('div', {
      class: `strip ${master ? 'master' : ''} ${bus ? 'bus' : ''} ${selected ? 'selected' : ''}`,
      'data-track': id,
      onpointerdown: () => { if (!master && !bus && this.store.ui.selectedTrackId !== id) this.store.setUI({ selectedTrackId: id }); },
    }, ...kids);
  }

  updateSelection() {
    const id = this.store.ui.selectedTrackId;
    this.el.querySelectorAll('.strip').forEach((e) => e.classList.toggle('selected', e.dataset.track === id));
  }

  updateMeters() {
    if (this.lufsEl) {
      const l = this.engine.masterLufs?.() ?? -Infinity;
      this.lufsEl.textContent = Number.isFinite(l) && l > -60 ? `${l.toFixed(1)} LUFS` : '— LUFS';
      this.lufsEl.classList.toggle('hot', l > -8);
    }
    for (const [id, el] of this.meters) {
      const pk = id === 'master' ? this.engine.masterPeak() : this.engine.trackPeak(id);
      el.style.height = `${Math.min(100, Math.sqrt(pk) * 100)}%`;
    }
  }
}
