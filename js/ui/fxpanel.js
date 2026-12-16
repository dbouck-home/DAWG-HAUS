// Effects tab: insert effects for the selected track or the master bus.
import { FX_TYPES, FX_ORDER, fxDefaults } from '../audio/effects.js';
import { AUTO_KEYS } from '../automation.js';
import { colorForTrack } from '../audio/presets.js';
import { uid } from '../project.js';
import { h, openModal } from './dom.js';
import { FX_INFO, vizCanvas, animate } from './fxviz.js';

const toSlider = (d, v) => (d.log ? (Math.log(v / d.min) / Math.log(d.max / d.min)) * 1000 : v);
const fromSlider = (d, s) => (d.log ? d.min * Math.pow(d.max / d.min, s / 1000) : s);
export function fmtParam(d, v) {
  if (d.type === 'select') return '';
  if (d.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`;
  if (d.unit === 's') return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
  if (d.unit === 'ms') return `${Math.round(v)} ms`;
  if (d.unit === 'dB') return `${v > 0 ? '+' : ''}${(+v).toFixed(1)} dB`;
  if (d.unit === ':1') return `${(+v).toFixed(1)}:1`;
  if (d.max <= 1 && d.min >= 0) return `${Math.round(v * 100)}%`;
  return (+v).toFixed(2);
}

export class FxPanel {
  constructor({ store, root, onAutomate, engine }) {
    this.store = store;
    this.engine = engine;
    this.root = root;
    this.onAutomate = onAutomate;
    this.target = 'track'; // 'track' | 'master' | 'bus:<id>'
  }

  list(p = this.store.project) {
    if (this.target === 'master') return p.masterFx || (p.masterFx = []);
    if (this.target.startsWith('bus:')) {
      const b = (p.buses || []).find((x) => x.id === this.target.slice(4));
      if (!b) { this.target = 'track'; return this.list(p); }
      return b.fx || (b.fx = []);
    }
    const t = p.tracks.find((x) => x.id === this.store.ui.selectedTrackId);
    if (!t) return null;
    if (!t.fx) t.fx = [];
    return t.fx;
  }

  edit(fn, opts) {
    this.store.mutate((p) => { const l = this.list(p); if (l) fn(l, p); }, opts);
  }

  /** How loud the sound going through this chain is right now (drives the animations). */
  level() {
    const e = this.engine;
    if (!e?.playing) return 0.12; // idle: a slow, calm animation
    const v = this.target === 'master' ? e.masterPeak?.() : this.target.startsWith('bus:') ? e.trackPeak?.(this.target.slice(4)) : e.trackPeak?.(this.store.ui.selectedTrackId);
    return Math.max(0.12, Math.min(1, Math.sqrt(v || 0) * 1.5));
  }

  /** The nicer "add an effect" window: a grid of animated cards. */
  openPicker() {
    const items = [];
    let close;
    const body = h('div', { class: 'fx-pick-grid' }, FX_ORDER.map((type) => {
      const c = vizCanvas(212, 92, 'fx-viz');
      const defaults = fxDefaults(type);
      // a gentle fake "music" pulse so every picture moves
      items.push({ canvas: c, type, params: () => defaults, level: () => 0.45 + 0.4 * Math.abs(Math.sin(performance.now() / 600 + type.length)) });
      return h('button', {
        class: 'fx-pick', style: { '--fxh': FX_INFO[type]?.hue ?? 200 },
        onclick: () => { this.edit((l) => { l.push({ id: uid('fx'), type, on: true, params: fxDefaults(type) }); }); close(); },
      }, h('div', { class: 'fx-pick-screen' }, c, h('span', { class: 'fx-pick-tag' }, FX_INFO[type]?.group || '')),
      h('div', { class: 'fx-pick-txt' }, h('b', {}, FX_TYPES[type].name), h('small', {}, FX_INFO[type]?.blurb || '')));
    }));
    close = openModal({ title: 'Add an effect', body, width: '760px', buttons: [{ label: 'Cancel' }] });
    animate(items);
  }

  render() {
    this.root.innerHTML = '';
    this.vizItems = [];
    const t = this.store.selectedTrack();
    const list = this.list();
    const tabs = h('div', { class: 'pgroup' },
      h('button', { class: `pbtn ${this.target === 'track' ? 'active' : ''}`, onclick: () => { this.target = 'track'; this.render(); } },
        t ? h('span', {}, h('span', { class: 'dot', style: { background: colorForTrack(t) } }), t.name) : 'Track'),
      ...(this.store.project.buses || []).map((b) => h('button', { class: `pbtn ${this.target === `bus:${b.id}` ? 'active' : ''}`, title: 'Shared effect bus — tracks send to it from the Mixer', onclick: () => { this.target = `bus:${b.id}`; this.render(); } }, `${b.name} bus`)),
      h('button', { class: `pbtn ${this.target === 'master' ? 'active' : ''}`, onclick: () => { this.target = 'master'; this.render(); } }, 'Master'));
    const addSel = h('button', { class: 'add-fx', title: 'Pick an effect to add', onclick: () => this.openPicker() }, '＋ Add effect');
    this.root.append(h('div', { class: 'inst-head' }, h('b', {}, 'Effects for '), tabs, h('div', { class: 'spacer' }), list ? addSel : null));

    if (!list) { this.root.append(h('div', { class: 'pane-empty' }, 'Select a track to add effects.')); return; }
    const chain = h('div', { class: 'fx-chain' });
    if (!list.length) {
      chain.append(h('div', { class: 'pane-empty' }, `No effects yet. Use “+ Add effect” — they run left to right, in order. ${this.target === 'master' ? 'Master effects apply to the whole song.' : this.target.startsWith('bus:') ? 'This bus is shared: every track that sends to it (Mixer → send knobs) goes through these effects. Keep their mix at 100% wet.' : ''}`));
    }
    list.forEach((fx, i) => chain.append(this.card(fx, i, list.length, t)));
    this.root.append(chain);
    animate(this.vizItems);
  }

  card(fx, i, n, track) {
    const def = FX_TYPES[fx.type];
    const params = { ...fxDefaults(fx.type), ...(fx.params || {}) };
    const autoKeys = new Set(AUTO_KEYS[fx.type] || []);
    const rows = def.params.map((d) => {
      const v = params[d.key];
      let input;
      const label = h('span', { class: 'pval' }, fmtParam(d, v));
      if (d.type === 'select') {
        input = h('select', {
          onchange: (e) => this.edit((l) => { l[i].params = { ...l[i].params, [d.key]: e.target.value }; }),
        }, d.options.map(([val, lab]) => h('option', { value: val, selected: String(v) === val }, lab)));
      } else {
        input = h('input', {
          type: 'range', min: d.log ? 0 : d.min, max: d.log ? 1000 : d.max, step: d.log ? 1 : d.step, value: toSlider(d, v),
          title: 'Double-click to reset',
          oninput: (e) => {
            let nv = fromSlider(d, +e.target.value);
            if (!d.log) nv = Math.round(nv / d.step) * d.step;
            label.textContent = fmtParam(d, nv);
            this.edit((l) => { l[i].params = { ...l[i].params, [d.key]: nv }; }, { merge: `fx:${fx.id}:${d.key}`, silent: true });
          },
          ondblclick: () => this.edit((l) => { l[i].params = { ...l[i].params, [d.key]: d.def }; }),
        });
      }
      const auto = this.target === 'track' && autoKeys.has(d.key)
        ? h('button', { class: 'auto-btn', title: 'Automate this over time', onclick: () => this.onAutomate?.(track.id, `fx:${fx.id}:${d.key}`) }, '⤴')
        : h('span');
      return h('div', { class: 'fx-row' }, h('span', { class: 'plabel' }, d.label), input, label, auto);
    });
    const viz = vizCanvas(248, 78, 'fx-viz');
    const live = () => (this.list() || []).find((x) => x.id === fx.id);
    this.vizItems.push({
      canvas: viz, type: fx.type,
      params: () => ({ ...fxDefaults(fx.type), ...(live()?.params || {}) }),
      level: () => this.level(),
      on: () => live()?.on !== false,
    });
    return h('div', { class: `fx-card ${fx.on === false ? 'off' : ''}`, style: { '--fxh': FX_INFO[fx.type]?.hue ?? 200 } },
      h('div', { class: 'fx-head' },
        h('button', { class: `fx-power ${fx.on === false ? '' : 'on'}`, title: fx.on === false ? 'Turn on' : 'Bypass', onclick: () => this.edit((l) => { l[i].on = l[i].on === false; }) }, '⏻'),
        h('b', {}, def.name),
        h('div', { class: 'spacer' }),
        h('button', { class: 'sb', title: 'Move earlier', disabled: i === 0, onclick: () => this.edit((l) => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; }) }, '◀'),
        h('button', { class: 'sb', title: 'Move later', disabled: i === n - 1, onclick: () => this.edit((l) => { [l[i + 1], l[i]] = [l[i], l[i + 1]]; }) }, '▶'),
        h('button', {
          class: 'sb del', title: 'Remove',
          onclick: () => this.store.mutate((p) => {
            const l = this.list(p);
            const removed = l.splice(i, 1)[0];
            // drop automation lanes that pointed at the removed effect
            for (const tr of p.tracks) tr.automation = (tr.automation || []).filter((a) => !a.target.startsWith(`fx:${removed.id}:`));
          }),
        }, '✕')),
      h('div', { class: 'fx-screen' }, viz),
      h('div', { class: 'fx-body' }, rows));
  }
}
