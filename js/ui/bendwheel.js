// Pitch-bend wheel widget (Keyboard tab and piano roll). Drag it, or hold ↑ / ↓; it springs back to the middle.
import { h } from './dom.js';

/**
 * @param store, engine
 * @param liveTrack  () => track id the wheel bends
 */
export function createBendWheel({ store, engine, liveTrack, compact = false }) {
  const range = () => store.ui.bendRange || 2;
  const knob = h('div', { class: 'bend-knob' });
  const slot = h('div', { class: 'bend-slot', title: 'Pitch bend — drag up or down, or hold the ↑ / ↓ arrow keys; it springs back when you let go' }, h('div', { class: 'bend-mid' }), knob);
  const readout = h('div', { class: 'bend-val' }, '0');
  const show = (v) => {
    knob.style.top = `${50 - v * 42}%`;
    readout.textContent = v === 0 ? '0' : `${v > 0 ? '+' : ''}${(v * range()).toFixed(1)}`;
  };
  // every wheel follows the bend, wherever it comes from (mouse, arrow keys, MIDI keyboard)
  let seen = false;
  const onBend = (v, src) => {
    if (slot.isConnected) seen = true;
    else if (seen) { engine.off('bend', onBend); return; } // this wheel was re-drawn away
    if (src !== slot) show(v);
  };
  engine.on('bend', onBend);
  const apply = (v) => {
    const id = liveTrack();
    if (id) engine.liveBend(id, v * range());
    show(v);
    engine.emit('bend', v, slot);
  };
  let dragging = false;
  const fromY = (y) => { const r = slot.getBoundingClientRect(); return Math.max(-1, Math.min(1, ((r.top + r.height / 2) - y) / (r.height * 0.42))); };
  slot.addEventListener('pointerdown', (e) => { dragging = true; slot.setPointerCapture(e.pointerId); apply(fromY(e.clientY)); });
  slot.addEventListener('pointermove', (e) => { if (dragging) apply(fromY(e.clientY)); });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    knob.classList.add('spring');
    apply(0);
    setTimeout(() => knob.classList.remove('spring'), 160);
  };
  slot.addEventListener('pointerup', release);
  slot.addEventListener('pointercancel', release);
  const rangeSel = h('select', { class: 'bend-range', title: 'How far the wheel bends (semitones)', onchange: (e) => { store.ui.bendRange = +e.target.value; } },
    [1, 2, 7, 12].map((n) => h('option', { value: n, selected: n === range() }, `±${n}`)));
  show(0);
  return h('div', { class: `bend ${compact ? 'compact' : ''}` }, h('div', { class: 'bend-label' }, 'Bend'), slot, readout, rangeSel);
}

/**
 * Arrow keys ↑ / ↓ push the wheel: it moves smoothly while held and springs back on release.
 * Returns { down(e), up(e) } → true when the key was used.
 */
export function arrowBend({ store, engine, liveTrack }) {
  let target = 0;
  let value = 0;
  let raf = 0;
  const held = new Set();
  const step = () => {
    const speed = target === 0 ? 0.35 : 0.12; // glide out, snap back
    value += (target - value) * speed;
    if (Math.abs(target - value) < 0.01) value = target;
    const id = liveTrack();
    if (id) engine.liveBend(id, value * (store.ui.bendRange || 2));
    engine.emit('bend', value);
    raf = value !== target ? requestAnimationFrame(step) : 0;
  };
  const update = () => {
    target = held.has('ArrowUp') && !held.has('ArrowDown') ? 1 : held.has('ArrowDown') && !held.has('ArrowUp') ? -1 : 0;
    if (!raf) raf = requestAnimationFrame(step);
  };
  return {
    down(e) {
      if (e.code !== 'ArrowUp' && e.code !== 'ArrowDown') return false;
      if (!liveTrack()) return false;
      e.preventDefault();
      if (!e.repeat) { held.add(e.code); update(); }
      return true;
    },
    up(e) {
      if (!held.has(e.code)) return false;
      held.delete(e.code);
      update();
      return true;
    },
  };
}
