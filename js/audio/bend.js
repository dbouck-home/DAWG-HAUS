// Pitch bend + global tuning shared by the melodic instruments.
// Song tuning (A4 ≠ 440) is set on each voice when it starts. Pitch bend is one ConstantSource per
// instrument (offset in cents) wired into every sounding voice's detune, so the wheel, the arrow keys
// and recorded/drawn "Pitch bend" automation all move notes that are already playing.

export function detuneNow(inst) {
  return inst.tuning?.cents || 0;
}

/** The instrument's bend source (cents), made on first use. */
export function bendParam(inst) {
  if (!inst.bendSrc) {
    const src = inst.ctx.createConstantSource();
    src.offset.value = 0;
    src.start();
    inst.bendSrc = src;
  }
  return inst.bendSrc.offset;
}

/** Wire a new voice's detune params to the bend source; unwire when the voice's source ends. */
export function trackDetune(inst, voice, params, endedNode) {
  bendParam(inst);
  for (const d of params) inst.bendSrc.connect(d.param);
  const node = endedNode || params[0]?.node;
  node?.addEventListener?.('ended', () => { for (const d of params) { try { inst.bendSrc.disconnect(d.param); } catch { /* gone */ } } });
}

export function applyBend(inst, cents, time = inst.ctx.currentTime) {
  const p = bendParam(inst);
  p.cancelScheduledValues(time);
  p.setTargetAtTime(cents, time, 0.006);
}

export function disposeBend(inst) {
  try { inst.bendSrc?.stop(); inst.bendSrc?.disconnect(); } catch { /* ignore */ }
  inst.bendSrc = null;
}
