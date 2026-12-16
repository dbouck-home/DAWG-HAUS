// DAWG HAUS — app entry point. Wires the store, audio engine and UI together.
import { MeterMap, TempoMap, SNAP_OPTIONS, VALID_DENOMINATORS, formatTime, parseGrouping, PPQ } from './timing.js';
import { Store } from './store.js';
import { Engine, CLICK_SOUNDS } from './audio/engine.js';
import { PRESETS, CATEGORY_COLORS } from './audio/presets.js';
import { growl } from './audio/growl.js';
import { PianoRoll } from './ui/pianoroll.js';
import { Dock, InstrumentPanel, OnscreenKeyboard } from './ui/dock.js';
import { BeatEditor } from './ui/drumeditor.js';
import { FxPanel } from './ui/fxpanel.js';
import { buildMidiFile, midiTrackCount } from './midifile.js';
import { renderSong, encodeWav, encodeMp3, normalize, download, songEndTick, peakOf } from './export.js';
import { integratedLufs, applyGain, limit } from './loudness.js';
import { makeZip } from './zip.js';
import { settings, saveSettings, freshProject, DEFAULTS } from './settings.js';
import { snapshot, writeSongToFolder, syncFolder, folderState, folderHandle, pickFolder, reconnectFolder, forgetFolder, folderSupported, folderSongDeleted, deviceName } from './backup.js';
import { LICENSE_MODE, TRIAL_DAYS, currentLicense, registerKey, removeKey, allowed, shouldNag, trialDaysLeft } from './license.js';
import { openHelp, startTour } from './ui/help.js';
import { listVersions, loadVersion, countAllVersions, projectFileText, fileNameFor } from './storage.js';
import { parseMidi, midiParts, keyFromSig } from './midiimport.js';
import { melodyToNotes } from './audio/melody.js';
import { songKey, diatonic } from './ui/chords.js';
import { SECTION_NAMES, nextSectionName, addSection, insertTime, deleteTime, copyTime, moveTime } from './structure.js';
import { KITS, getKit, kitFor } from './audio/drums.js';
import { audition, stopAudition } from './audio/audition.js';
import { searchBox } from './ui/dock.js';
import { openTuner } from './ui/tuner.js';
import { arrowBend } from './ui/bendwheel.js';
import { ChordPad, keyName, NOTE_NAMES } from './ui/chords.js';
import { analyzeAudio, keyFromNotes, detectDrumHits } from './audio/analyze.js';
import { reverse, normalize as normalizeData, soundRegions, timeStretch, pitchShift } from './audio/audioedit.js';
import { AUDIO_KINDS, demoProject, newProject, newTrack, newClip, migrateProject, splitClip, uid } from './project.js';
import { updateProjectMeta, savedFolders, setSavedFolders, imageToCover, loadProject, lastProjectId, listProjects, deleteProject, exportProjectFile, pickProjectFile, saveProject, importEmbeddedAudio, saveAudio } from './storage.js';
import { MidiInput, KEYMAP } from './midi.js';
import { Timeline } from './ui/timeline.js';
import { TrackHeaders, Mixer } from './ui/tracks.js';
import { h, openModal, promptText, confirmBox, toast, isModalOpen, popupMenu } from './ui/dom.js';

const $ = (id) => document.getElementById(id);

async function boot() {
  let project = null;
  // start on an empty, unsaved song and show the Songs list, so you pick what to open
  project = freshProject();
  const store = new Store(project);
  store.unsavedBlank = true;
  const engine = new Engine(() => store.project);
  // after every save: keep an automatic backup now and then, and copy the song to the sync folder
  const rawSave = store.saveNow.bind(store);
  let folderTimer = null;
  store.saveNow = async () => {
    await rawSave();
    if (store.saveStatus !== 'saved' || store.unsavedBlank) return;
    const p = store.project;
    snapshot(p).catch((e) => console.warn('backup failed', e));
    clearTimeout(folderTimer);
    folderTimer = setTimeout(() => { if (store.project.id === p.id) writeSongToFolder(store.project).then(updateSyncBadge); }, 15000);
  };
  Object.assign(store.ui, { dockOpen: false, dockTab: 'pianoroll', dockHeight: 340 });
  Object.assign(store.ui, { octave: settings.octave, kbVelocity: settings.kbVelocity, bendRange: settings.bendRange, snap: settings.snap, pxPerQuarter: settings.zoom });
  const timeline = new Timeline({
    store, engine, onEditMeter: (bar) => meterDialog(bar), onOpenClip: (id) => openClip(id),
    onSectionMenu: (sec, e) => sectionMenu(sec, e),
    onNewSection: (a, b, e) => newSectionMenu(a, b, e),
  });
  const headers = new TrackHeaders({
    store, engine,
    onMenu: (e, ids) => trackMenu(e, ids),
    onShowFx: (id) => { store.setUI({ selectedTrackId: id }); fxPanel.target = 'track'; dock.show('effects'); },
    onShowInstrument: (id) => { store.setUI({ selectedTrackId: id }); dock.show('instrument'); },
  });
  const mixer = new Mixer({
    store, engine,
    onBusFx: (busId) => { fxPanel.target = `bus:${busId}`; dock.show('effects'); fxPanel.render(); },
    onPump: (id) => pumpDialog(id),
  });
  const pianoRoll = new PianoRoll({ store, engine, root: $('pr-root') });
  const beatEditor = new BeatEditor({ store, engine, root: $('beat-root') });
  let editorMode = 'piano'; // 'piano' | 'beat'
  const editor = () => (editorMode === 'beat' ? beatEditor : pianoRoll);
  function setEditorMode(mode) {
    editorMode = mode;
    $('pr-root').hidden = mode !== 'piano';
    $('beat-root').hidden = mode !== 'beat';
  }
  const instPanel = new InstrumentPanel({ store, engine, root: $('inst-root') });
  instPanel.onShowEffects = () => dock.show('effects');
  const fxPanel = new FxPanel({ store, engine, root: $('fx-root'), onAutomate: (trackId, target) => { headers.showAutomation(trackId, target); } });
  Object.assign(store.ui, { showTempo: false });
  const liveTrackId = () => { const t = store.selectedTrack(); return t && t.type !== 'audio' ? t.id : null; };
  const onscreenKb = new OnscreenKeyboard({ store, engine, root: $('kb-root'), liveTrack: liveTrackId });
  // ↑ / ↓ arrow keys = pitch-bend wheel for the instrument you're playing
  const arrows = arrowBend({ store, engine, liveTrack: () => { const t = store.selectedTrack(); return t && (t.type === 'instrument' || t.type === 'sampler') ? t.id : null; } });
  const chordPad = new ChordPad({ store, engine, root: $('chord-root'), liveTrack: () => { const t = store.selectedTrack(); return t && (t.type === 'instrument' || t.type === 'sampler') ? t.id : null; } });
  const dock = new Dock({ store, onChange: () => { renderDock(); renderTransportFields(); timeline.layout(); } });

  function renderDock() {
    if (!dock.open) return;
    if (dock.tab === 'pianoroll') editor().refresh();
    if (dock.tab === 'instrument') instPanel.render();
    if (dock.tab === 'effects') fxPanel.render();
    if (dock.tab === 'mixer') mixer.render();
    if (dock.tab === 'keyboard') onscreenKb.render();
    if (dock.tab === 'chords') chordPad.render();
  }

  function openClip(id) {
    const f = store.findClip(id);
    if (!f) return;
    if (f.track.type === 'audio') { store.setUI({ selectedTrackId: f.track.id, selectedClipId: id }); dock.show('instrument'); return; }
    store.ui.selectedClipId = id;
    store.ui.selectedTrackId = f.track.id;
    store.emit('selection');
    setEditorMode(f.track.type === 'drums' ? 'beat' : 'piano');
    editor().open(id);
    dock.show('pianoroll');
    editor().active = true;
  }
  window.dawgHaus = { store, engine, renderAll, timeline }; // handy for debugging
  let lastMeterLabel = null;

  // ---------- rendering ----------
  function renderAll() {
    const p = store.project;
    $('project-name').textContent = p.name;
    $('project-cover').hidden = !p.cover;
    if (p.cover) $('project-cover').style.backgroundImage = `url(${p.cover})`;
    document.title = `${p.name} — DAWG HAUS`;
    headers.render();
    timeline.render();
    renderDock();
    renderTransportFields();
    $('btn-undo').disabled = !store.canUndo();
    $('btn-redo').disabled = !store.canRedo();
    $('btn-back').disabled = !store.canUndo();
    $('btn-fwd').disabled = !store.canRedo();
  }

  function renderTransportFields() {
    const p = store.project;
    const bpmInput = $('inp-bpm');
    if (document.activeElement !== bpmInput) bpmInput.value = +p.tempos[0].bpm.toFixed(2);
    $('btn-loop').classList.toggle('active', p.loop.enabled);
    const ci = p.countIn || 0;
    $('btn-countin').textContent = ci ? `Count-in: ${ci} bar${ci > 1 ? 's' : ''}` : 'Count-in: off';
    $('btn-countin').classList.toggle('active', ci > 0);
    $('btn-punch').classList.toggle('active', !!store.ui.punch);
    $('btn-metro').classList.toggle('active', p.metronome.enabled);
    $('inp-click-vol').value = p.metronome.volume;
    $('sel-click-sound').value = p.metronome.sound || 'beep';
    { const a4 = p.tuning?.a4 || 440; const auto = p.tuning?.points?.length;
      $('btn-tuning').textContent = auto ? 'A4 ~' : `A ${+a4.toFixed(1)}`;
      $('btn-tuning').classList.toggle('active', a4 !== 440 || !!auto || !!store.ui.showTuning); }
    // ▶ turns into ⏸ while playing
    $('btn-play').textContent = engine.playing ? '⏸' : '▶';
    $('btn-play').title = engine.playing ? 'Pause (Space)' : 'Play (Space)';
    $('btn-play').classList.toggle('playing', engine.playing);
    $('btn-record').classList.toggle('active', engine.recording);
    for (const tab of ['pianoroll', 'instrument', 'effects', 'mixer', 'keyboard', 'chords']) $(`btn-tab-${tab}`).classList.toggle('active', dock.open && dock.tab === tab);
    $('btn-tempo-lane').classList.toggle('active', !!store.ui.showTempo);
    $('btn-panels').classList.toggle('active', dock.open);
    bpmInput.title = p.tempos.length > 1 ? 'The tempo changes during this song — typing here sets the tempo point at the playhead (or double-click a point in the Tempo lane)' : 'Tempo in beats (quarter notes) per minute';
    $('sel-snap').value = String(store.ui.snap);
    lastMeterLabel = null;
  }

  function renderStatus() {
    const oct = store.ui.octave;
    $('status-kb').innerHTML = `Computer keyboard: <kbd>A</kbd>–<kbd>K</kbd> play notes · <kbd>Z</kbd>/<kbd>X</kbd> octave (C${oct}) · <kbd>C</kbd>/<kbd>V</kbd> velocity (${store.ui.kbVelocity}) · <kbd>Space</kbd> play · <kbd>R</kbd> record · <kbd>Ctrl</kbd>+<kbd>S</kbd> split at playhead · <kbd>Del</kbd> delete · double-click a clip to edit notes · click the dog house 🐕`;
  }

  function renderSave() {
    const el = $('save-status');
    const s = store.saveStatus;
    el.className = `save-status ${s}`;
    el.textContent = s === 'saved' ? 'Saved' : s === 'saving' ? 'Saving…' : s === 'error' ? 'Save failed' : 'Unsaved changes';
  }

  store.subscribe((kind) => {
    if (kind === 'project' || kind === 'load') { engine.sync(); renderAll(); }
    if (kind !== 'save') engine.syncInput(store.ui.selectedTrackId);
    else if (kind === 'silent') { engine.sync(); }
    else if (kind === 'ui' || kind === 'selection') {
      headers.updateSelection(); mixer.updateSelection(); timeline.updateSelection();
      if (dock.open && (dock.tab === 'instrument' || dock.tab === 'keyboard' || dock.tab === 'effects' || dock.tab === 'chords')) renderDock();
      renderTransportFields(); renderStatus(); timeline.drawStatic();
    } else if (kind === 'save') renderSave();
    if (kind === 'project' || kind === 'silent' || kind === 'load') {
      $('btn-undo').disabled = !store.canUndo();
      $('btn-redo').disabled = !store.canRedo();
      $('btn-back').disabled = !store.canUndo();
      $('btn-fwd').disabled = !store.canRedo();
    $('btn-fwd').disabled = !store.canRedo();
    }
  });
  engine.on('transport', renderTransportFields);
  engine.on('audio-loaded', () => timeline.render());
  engine.on('audio-recorded', async (ev) => {
    let { trackId, startTick, data, sampleRate, peak, inputLabel, channel } = ev;
    const pr = ev.punch || lastPunch;
    let punchFade = false;
    if (pr) {
      // keep only the punch-in region of the take
      const tmp = new TempoMap(store.project.tempos);
      const s0 = tmp.tickToSec(startTick);
      const a = Math.max(0, Math.round((tmp.tickToSec(pr.start) - s0) * sampleRate));
      const b = Math.min(data.length, Math.round((tmp.tickToSec(pr.end) - s0) * sampleRate));
      if (b - a < sampleRate * 0.05) { toast('Punch-in: nothing was recorded inside the punch bars.'); return; }
      data = data.slice(a, b);
      startTick = Math.max(startTick, pr.start);
      punchFade = true;
      peak = 0; for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
    }
    if (peak != null && peak < 0.003) {
      setTimeout(() => openModal({
        title: 'That take is silent',
        width: '500px',
        body: h('div', {},
          h('p', {}, `Nothing came in on “${inputLabel}”${channel && channel !== 'both' ? ` (Input ${channel} only)` : ''} while "${store.track(trackId)?.name}" was recording.`),
          h('ul', {},
            h('li', {}, 'Open this track’s Instrument tab and play: the Input 1 and Input 2 meters show which socket your bass or mic is on. “🔎 Find my instrument” picks it for you.'),
            h('li', {}, 'Check the interface’s gain knob for that input is turned up, and its Direct Monitor / Mix knob isn’t only on “Direct”.'),
            h('li', {}, 'Make sure the interface (not “Default”) is chosen as the Input device.'))),
        buttons: [{ label: 'OK', kind: 'primary', onClick: () => { store.setUI({ selectedTrackId: trackId }); dock.show('instrument'); } }],
      }), 400);
    }
    const audioId = `aud_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    try { await saveAudio({ id: audioId, sampleRate, data }); } catch (e) { toast(`Could not save the recording: ${e.message}`); return; }
    const buf = engine.ctx.createBuffer(1, data.length, sampleRate);
    buf.copyToChannel(data, 0);
    engine.audioBuffers.set(audioId, buf);
    const tm = new TempoMap(store.project.tempos);
    const endTick = Math.round(tm.secToTick(tm.tickToSec(startTick) + data.length / sampleRate));
    const tr = store.track(trackId);
    // number takes per track, counting every take ever recorded there (alternate takes included)
    const n = Math.max(tr?.takeCount || 0, tr?.clips.reduce((m, c) => m + (c.takes?.length || 1), 0) || 0) + 1;
    const clip = { ...newClip(startTick, endTick - startTick, []), audioId, srcOffset: 0, name: `Take ${n}` };
    if (punchFade) { clip.fadeIn = 0.008; clip.fadeOut = 0.008; }
    store.mutate((p) => {
      const t = p.tracks.find((x) => x.id === trackId);
      if (!t) return;
      // recording over an earlier take keeps it as an alternate take of the new clip (right-click → Takes)
      const takes = [{ audioId, srcOffset: 0, name: clip.name }];
      const keep = [];
      for (const c of t.clips) {
        const cEnd = c.start + c.length;
        const overlaps = c.audioId && !(c.loop && c.loop < c.length) && c.start < endTick && cEnd > startTick;
        if (!overlaps) { keep.push(c); continue; }
        if (c.start <= startTick + 1) {
          const shift = tm.tickToSec(startTick) - tm.tickToSec(c.start);
          for (const tk of c.takes || [{ audioId: c.audioId, srcOffset: c.srcOffset || 0, name: c.name }]) {
            if (!takes.some((x) => x.audioId === tk.audioId)) takes.push({ ...tk, srcOffset: (tk.srcOffset || 0) + shift });
          }
        }
        // what's left of the old clip before and after the new take stays where it was
        if (c.start < startTick) keep.push({ ...c, length: startTick - c.start, fadeOut: 0 });
        if (cEnd > endTick) keep.push({ ...c, id: uid('clp'), start: endTick, length: cEnd - endTick, fadeIn: 0, srcOffset: (c.srcOffset || 0) + tm.tickToSec(endTick) - tm.tickToSec(c.start), takes: undefined });
      }
      if (takes.length > 1) clip.takes = takes;
      t.clips = [...keep, clip];
      t.takeCount = n;
    });
    if (clip.takes) toast(`Saved Take ${n} — it has ${clip.takes.length} takes now. Right-click it to switch between them.`, 6000);
    store.ui.selectedClipId = clip.id;
    timeline.updateSelection();
    if (!clip.takes) toast(`Saved Take ${n} (${(data.length / sampleRate).toFixed(1)} s).`);
  });
  engine.on('loading', () => { headers.render(); if (dock.open && dock.tab === 'instrument') instPanel.render(); });

  // ---------- transport ----------
  const snapSel = $('sel-snap');
  for (const o of SNAP_OPTIONS) snapSel.append(h('option', { value: String(o.value) }, o.label));
  snapSel.addEventListener('change', () => {
    const v = snapSel.value;
    store.setUI({ snap: Number.isNaN(+v) ? v : +v });
    snapSel.blur();
  });

  const togglePlay = () => {
    engine.ensureContext();
    if (engine.playing) engine.stop(); else engine.play();
  };
  $('btn-play').onclick = togglePlay;
  $('btn-stop').onclick = () => { engine.stop(); };
  $('btn-home').onclick = () => { engine.setPosition(0); timeline.arrange.scrollLeft = 0; };
  $('btn-record').onclick = () => toggleRecord();
  $('btn-countin').onclick = () => store.mutate((p) => { p.countIn = ((p.countIn || 0) + 1) % 3; });
  $('btn-punch').onclick = () => {
    const lp = store.project.loop;
    if (!store.ui.punch && !(lp.end > lp.start)) { toast('Set the punch-in bars first: drag across the top strip of the ruler (the loop strip), then turn Punch on.', 6000); return; }
    store.ui.punch = !store.ui.punch;
    renderTransportFields();
    if (store.ui.punch) {
      const m = new MeterMap(store.project.meters);
      toast(`Punch-in on: recording will only replace bars ${+(m.tickToBar(lp.start) + 1).toFixed(2)}–${+(m.tickToBar(lp.end) + 1).toFixed(2)}. Press ● — playback starts a bar early.`, 6000);
    }
  };
  $('btn-loop').onclick = () => store.mutate((p) => { p.loop.enabled = !p.loop.enabled; });
  $('btn-metro').onclick = () => { engine.ensureContext(); store.mutate((p) => { p.metronome.enabled = !p.metronome.enabled; }); };
  $('inp-click-vol').oninput = (e) => store.mutate((p) => { p.metronome.volume = +e.target.value; }, { merge: 'clickvol', silent: true });
  $('btn-zoom-in').onclick = () => timeline.zoom(1.3);
  $('btn-zoom-out').onclick = () => timeline.zoom(1 / 1.3);
  $('btn-panels').onclick = () => { if (dock.open) dock.close(); else dock.show(dock.tab); };
  $('btn-tempo-lane').onclick = () => { store.ui.showTempo = !store.ui.showTempo; renderAll(); };
  for (const tab of ['pianoroll', 'instrument', 'effects', 'mixer', 'keyboard', 'chords']) {
    $(`btn-tab-${tab}`).onclick = () => {
      if (tab === 'pianoroll' && !editor().clipId && store.ui.selectedClipId) { openClip(store.ui.selectedClipId); return; }
      dock.toggle(tab);
    };
  }
  $('arrange').addEventListener('pointerdown', () => { pianoRoll.active = false; beatEditor.active = false; }, true);
  $('logo').onclick = () => {
    const ctx = engine.ensureContext();
    growl(ctx);
    const logo = $('logo');
    logo.classList.add('growling');
    setTimeout(() => logo.classList.remove('growling'), 1300);
  };
  $('btn-undo').onclick = () => store.undo();
  $('btn-back').onclick = () => store.undo();
  $('btn-fwd').onclick = () => store.redo();
  // after picking from a drop-down, give the keyboard back to the app (so ↑ / ↓ bend instead of changing the menu)
  document.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' && !e.target.closest('.modal')) setTimeout(() => e.target.blur(), 0); });
  // mouse back/forward buttons = undo/redo (and never navigate away from the song)
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); if (!isModalOpen()) store.undo(); }
    if (e.button === 4) { e.preventDefault(); if (!isModalOpen()) store.redo(); }
  });
  window.addEventListener('mousedown', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
  $('btn-redo').onclick = () => store.redo();
  /** Set the tempo: the song tempo, or — when the tempo is automated — the tempo point in effect at the playhead. */
  function setTempo(v, { quiet = false } = {}) {
    v = Math.round(Math.min(400, Math.max(20, v)) * 10) / 10;
    const at = engine.currentTick();
    let i = 0;
    store.project.tempos.forEach((x, j) => { if (x.tick <= at) i = j; });
    store.mutate((p) => { p.tempos[i].bpm = v; }, { merge: 'tempo-set' });
    if (store.project.tempos.length > 1 && !quiet) {
      const bar = new MeterMap(store.project.meters).tickToBBT(store.project.tempos[i].tick).bar;
      toast(`Set the tempo point at bar ${bar} to ${v} BPM.`);
    }
    $('inp-bpm').value = v;
  }
  $('inp-bpm').addEventListener('change', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) setTempo(v);
    e.target.blur();
  });
  // tap tempo
  let taps = [];
  $('btn-tap').onclick = () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    if (taps.length > 8) taps.shift();
    const btn = $('btn-tap');
    btn.classList.add('active');
    setTimeout(() => btn.classList.remove('active'), 90);
    if (taps.length < 3) { btn.textContent = `Tap ${taps.length}`; return; }
    const gaps = taps.slice(1).map((t, i) => t - taps[i]);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const bpm = Math.round(60000 / avg * 10) / 10;
    btn.textContent = `${Math.round(bpm)}`;
    setTempo(bpm, { quiet: true });
    clearTimeout(btn._reset);
    btn._reset = setTimeout(() => { btn.textContent = 'Tap'; }, 2500);
  };
  // metronome sound
  for (const [id, name] of CLICK_SOUNDS) $('sel-click-sound').append(h('option', { value: id }, name));
  $('sel-click-sound').onchange = (e) => {
    store.mutate((p) => { p.metronome.sound = e.target.value; });
    engine.ensureContext();
    engine.click(engine.ctx.currentTime + 0.02, 2);
    engine.click(engine.ctx.currentTime + 0.35, 0);
  };
  $('inp-bpm').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); });
  $('btn-meter').onclick = () => {
    const m = new MeterMap(store.project.meters);
    meterDialog(m.tickToBBT(engine.currentTick()).bar);
  };

  let punch = null; // { start, end, loopWas } while a punch-in pass is running
  let lastPunch = null; // the range of the pass whose takes are still arriving
  const endPunch = () => {
    if (!punch) return;
    if (punch.loopWas) store.project.loop.enabled = true;
    timeline.drawStatic();
  };
  engine.on('transport', () => {
    if (punch && (engine.recording || engine.audioRec)) lastPunch = punch;
    if (punch && !engine.recording && !engine.audioRec && punch.started) { endPunch(); punch = null; setTimeout(() => { if (!punch) lastPunch = null; }, 3000); }
    if (punch && (engine.recording || engine.audioRec)) punch.started = true;
  });

  async function toggleRecord() {
    engine.ensureContext();
    if (engine.audioRec) { engine.stopAudioRecording(); return; }
    if (engine.recording) { engine.stopRecording(); return; }
    const t = store.selectedTrack();
    if (!t) { toast('Select a track to record onto.'); return; }
    // punch-in: play from a bar before the region, record the region only, with the loop paused
    punch = null;
    if (store.ui.punch && store.project.loop.end > store.project.loop.start) {
      const lp = store.project.loop;
      const m = new MeterMap(store.project.meters);
      punch = { start: lp.start, end: lp.end, loopWas: lp.enabled };
      lp.enabled = false;
      if (engine.playing) engine.stop();
      engine.setPosition(Math.max(0, m.barToTick(Math.floor(m.tickToBar(lp.start) + 1e-9) - 1)));
    }
    const armed = store.project.tracks.filter((x) => x.type === 'audio' && x.armed);
    if (t.type === 'audio' || armed.length) {
      // multitrack: every armed audio track records from its own input; otherwise just the selected one
      // the selected audio track always records too, even if it isn't armed
      const list = t.type === 'audio' && !armed.includes(t) ? [t, ...armed] : armed.length ? armed : [t];
      const takes = [];
      try {
        if (t.type === 'audio') await engine.openInput(t.input?.deviceId, t.input?.channel || 'both');
        for (const x of list) takes.push({ trackId: x.id, input: await engine.inputFor(x.input?.deviceId, x.input?.channel || 'both') });
      } catch (e) {
        toast('The microphone is blocked — allow it in Chrome (the camera/mic icon in the address bar).');
        return;
      }
      engine.syncInput(t.type === 'audio' ? t.id : undefined);
      if (!engine.playing) engine.play(engine.positionTick, { countInBars: store.project.countIn || 0 });
      engine.startAudioRecording(takes);
      toast(list.length > 1 ? `Recording ${list.length} tracks at once (${list.map((x) => x.name).join(', ')}) — press ● or R again to stop.` : `Recording audio on "${list[0].name}" — press ● or R again to stop.`);
      if (dock.open && dock.tab === 'instrument') instPanel.render();
      return;
    }
    if (!engine.playing) engine.play(engine.positionTick, { countInBars: store.project.countIn || 0 });
    engine.startRecording(t.id);
    toast(`Recording on "${t.name}" — play your MIDI or computer keyboard.`);
  }

  engine.on('recorded', ({ trackId, notes, bends = [], endTick }) => {
    notes = [...notes];
    if (bends.length) {
      // thin the wheel movement (keep turns and every return to centre) and add it to the Pitch bend lane
      const pts = [];
      for (const b of bends) {
        const last = pts[pts.length - 1];
        if (last && b.t - last.t < 20 && Math.abs(b.v - last.v) < 0.15 && b.v !== 0) continue;
        pts.push(b);
      }
      const from = bends[0].t;
      const to = Math.max(endTick || 0, bends[bends.length - 1].t);
      store.mutate((p) => {
        const t = p.tracks.find((x) => x.id === trackId);
        if (!t) return;
        t.automation ||= [];
        let lane = t.automation.find((a) => a.target === 'bend');
        if (!lane) { lane = { id: uid('au'), target: 'bend', points: [] }; t.automation.push(lane); }
        lane.points = [...lane.points.filter((q) => q.t < from - 1 || q.t > to), { t: Math.max(0, from - 1), v: 0 }, ...pts, { t: to, v: 0 }]
          .sort((a, b) => a.t - b.t);
        t.showAuto = true;
      });
      if (!notes.length) { toast('Recorded the pitch-bend wheel into the Pitch bend lane.'); return; }
    }
    const pr = lastPunch;
    if (pr) {
      notes = notes.filter((n) => n.tick >= pr.start - 20 && n.tick < pr.end).map((n) => ({ ...n, tick: Math.max(n.tick, pr.start), d: Math.min(n.d, pr.end - Math.max(n.tick, pr.start)) }));
      if (!notes.length) { toast('Punch-in: no notes were played inside the punch bars.'); return; }
      const nc = newClip(pr.start, pr.end - pr.start, notes.map((n) => ({ t: n.tick - pr.start, d: n.d, p: n.p, v: n.v, ...(n.b ? { b: n.b } : {}) })));
      nc.name = 'Punch-in';
      store.mutate((p) => {
        const t = p.tracks.find((x) => x.id === trackId);
        if (!t) return;
        // notes that started inside the punch bars are replaced; everything else stays
        for (const c of t.clips) {
          if (c.loop && c.loop < c.length) continue;
          c.notes = c.notes.filter((n) => { const at = c.start + n.t; return at < pr.start || at >= pr.end; });
        }
        t.clips.push(nc);
      });
      store.ui.selectedClipId = nc.id;
      timeline.updateSelection();
      toast(`Punched in ${notes.length} note${notes.length === 1 ? '' : 's'}.`);
      return;
    }
    const m = new MeterMap(store.project.meters);
    const first = Math.min(...notes.map((n) => n.tick));
    const last = Math.max(...notes.map((n) => n.tick + n.d));
    const start = m.snap(first, 'bar', 'floor');
    let end = m.snap(last, 'bar', 'floor');
    if (end < last) end = m.barToTick(Math.round(m.tickToBar(end)) + 1);
    const clip = newClip(start, Math.max(end - start, 1), notes.map((n) => ({ t: n.tick - start, d: n.d, p: n.p, v: n.v, ...(n.b ? { b: n.b } : {}) })));
    store.mutate((p) => { p.tracks.find((t) => t.id === trackId)?.clips.push(clip); });
    store.ui.selectedClipId = clip.id;
    timeline.updateSelection();
    if (dock.open && dock.tab === 'pianoroll') openClip(clip.id);
    toast(`Recorded ${notes.length} note${notes.length === 1 ? '' : 's'}.`);
  });

  // ---------- time signature dialog ----------
  function meterDialog(bar) {
    const p = store.project;
    const m = new MeterMap(p.meters);
    const cur = m.meterAtBar(bar);
    const existing = p.meters.find((x) => x.bar === bar);
    const barIn = h('input', { type: 'number', min: 1, max: 9999, value: bar + 1 });
    const numIn = h('input', { type: 'number', min: 1, max: 99, value: cur.num });
    const denSel = h('select', {}, VALID_DENOMINATORS.map((d) => h('option', { value: d, selected: d === cur.den }, String(d))));
    const grpIn = h('input', { type: 'text', value: cur.group || '', placeholder: 'e.g. 4+4+4+5 (optional)' });
    const err = h('div', { class: 'err' });
    const body = h('div', {},
      h('label', { class: 'row' }, h('span', {}, 'Starting at bar'), barIn),
      h('label', { class: 'row' }, h('span', {}, 'Beats per bar'), numIn),
      h('label', { class: 'row' }, h('span', {}, 'Beat unit'), denSel),
      h('label', { class: 'row' }, h('span', {}, 'Beat grouping'), grpIn),
      h('div', { class: 'hint' }, 'Any number of beats works — 4/4, 7/8, 11/8, 17/16, 13/32… Grouping sets where the metronome accents fall (17/16 as 4+4+4+5, 7/8 as 2+2+3). The change applies from that bar until the next change.'),
      err);
    const buttons = [{ label: 'Cancel' }];
    if (existing && bar > 0) {
      buttons.unshift({
        label: 'Remove change', kind: 'danger', left: true,
        onClick: () => store.mutate((pp) => { pp.meters = pp.meters.filter((x) => x.bar !== bar); }),
      });
    }
    buttons.push({
      label: 'Apply', kind: 'primary',
      onClick: () => {
        const b = Math.max(1, Math.floor(+barIn.value || 1)) - 1;
        const num = Math.floor(+numIn.value);
        const den = +denSel.value;
        const group = grpIn.value.replace(/\s+/g, '');
        if (!(num >= 1 && num <= 99)) { err.textContent = 'Beats per bar must be between 1 and 99.'; return false; }
        if (group && !parseGrouping(group, num)) { err.textContent = `Grouping must add up to ${num} (like ${suggestGroup(num)}).`; return false; }
        store.mutate((pp) => {
          pp.meters = pp.meters.filter((x) => x.bar !== b);
          pp.meters.push({ bar: b, num, den, group });
          pp.meters.sort((x, y) => x.bar - y.bar);
          // drop a redundant change identical to the one before it
          pp.meters = pp.meters.filter((x, i, arr) => i === 0 || !(arr[i - 1].num === x.num && arr[i - 1].den === x.den && (arr[i - 1].group || '') === (x.group || '')));
        });
        return true;
      },
    });
    openModal({ title: 'Time signature', body, buttons });
  }

  function suggestGroup(n) {
    const parts = [];
    let left = n;
    while (left > 4) { parts.push(left === 5 ? 3 : 4); left -= parts[parts.length - 1]; }
    if (left) parts.push(left);
    return parts.join('+');
  }

  // ---------- add track ----------
  $('btn-add-track').onclick = () => {
    let closeFn;
    const add = (type, preset) => {
      const t = newTrack(type, preset);
      let clip = null;
      if (type === 'drums') {
        // start drum tracks with an empty 2-bar clip at the playhead's bar, ready to program
        const m = new MeterMap(store.project.meters);
        const bar = m.tickToBBT(engine.currentTick()).bar;
        const start = m.barToTick(bar);
        clip = newClip(start, m.barToTick(bar + 2) - start, []);
        t.clips.push(clip);
      }
      store.mutate((p) => { p.tracks.push(t); });
      store.setUI({ selectedTrackId: t.id, selectedClipId: clip?.id || null });
      closeFn();
      if (clip) openClip(clip.id);
    };
    const body = h('div', {});
    const play = (what) => h('span', {
      class: 'audition', role: 'button', title: 'Hear it',
      onclick: async (e) => {
        e.stopPropagation();
        const el = e.currentTarget;
        body.querySelectorAll('.audition.playing').forEach((x) => x.classList.remove('playing'));
        el.classList.add('playing', 'loading');
        const secs = await audition(engine, what);
        el.classList.remove('loading');
        setTimeout(() => el.classList.remove('playing'), secs * 1000);
      },
    }, '▶');
    for (const cat of [...new Set(PRESETS.map((x) => x.category))]) {
      const g = h('div', { class: 'choice-grid' });
      for (const pr of PRESETS.filter((x) => x.category === cat)) {
        g.append(h('button', { class: 'choice', onclick: () => add('instrument', pr.id) },
          play({ type: 'instrument', preset: pr.id }),
          h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS[pr.category] } }), pr.name),
          h('small', {}, `${pr.kind === 'sample' ? 'sampled' : pr.kind === 'fx' ? 'one effect per key' : pr.kind === 'layer' ? 'layered samples' : 'synth'}${pr.mono ? ' · mono' : ''}`)));
      }
      body.append(h('div', { class: 'section-label' }, cat), g);
    }
    const drumGrid = h('div', { class: 'choice-grid' });
    for (const k of KITS.filter((x) => !x.sampled)) {
      drumGrid.append(h('button', { class: 'choice', onclick: () => add('drums', k.id) },
        play({ type: 'drums', kit: k.id }),
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Drums } }), k.name),
        h('small', {}, `${k.samples ? 'recorded kit' : 'drum machine'} · ${k.pads.length} pads`)));
    }
    const audioGrid = h('div', { class: 'choice-grid' });
    for (const [kind, label, hint] of AUDIO_KINDS) {
      audioGrid.append(h('button', { class: 'choice', onclick: () => add('audio', kind) },
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Audio } }), label),
        h('small', {}, hint)));
    }
    body.prepend(h('div', { class: 'section-label' }, 'Drums'), drumGrid,
      h('div', { class: 'section-label' }, 'Audio (record from a mic or interface)'), audioGrid);
    body.append(h('div', { class: 'section-label' }, 'Import'), h('div', { class: 'choice-grid' },
      h('button', { class: 'choice', onclick: () => { closeFn(); importMidi(); } },
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Keys || '#7bafd4' } }), 'MIDI file (.mid)'),
        h('small', {}, 'every part becomes a track')),
      h('button', { class: 'choice', onclick: () => { closeFn(); toast('Record or import a melody on an audio track, then right-click the clip → "Turn melody into MIDI notes…"', 8000); } },
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Audio } }), 'Melody → notes'),
        h('small', {}, 'sing or play a line, get MIDI'))));
    body.append(h('div', { class: 'section-label' }, 'Sampler'), h('div', { class: 'choice-grid' },
      h('button', { class: 'choice', onclick: () => { add('sampler'); dock.show('instrument'); } },
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Sampler } }), 'Sample Keyboard'),
        h('small', {}, 'record or import one sound, play it on the keys')),
      h('button', { class: 'choice', onclick: () => { add('drums', 'sampled'); dock.show('instrument'); } },
        h('b', {}, h('span', { class: 'dot', style: { background: CATEGORY_COLORS.Drums } }), 'Sample Drum Machine'),
        h('small', {}, 'record up to 16 sounds onto pads, build a beat'))));
    // search across everything in the dialog
    const q = { text: '' };
    const box = searchBox(body, q, 'text', 'Search… (e.g. piano, 808, strings, rain, vocals)', '.choice', '.choice-grid');
    body.prepend(box);
    // hide a section title when its whole grid is hidden
    const syncLabels = () => body.querySelectorAll('.section-label').forEach((l) => { const g = l.nextElementSibling; if (g) l.style.display = g.style.display; });
    box.querySelector('input').addEventListener('input', () => setTimeout(syncLabels, 0));
    closeFn = openModal({ title: 'Add a track', body, buttons: [{ label: 'Cancel' }], width: '760px', onClose: stopAudition });
    setTimeout(() => box.querySelector('input').focus(), 50);
  };

  // ---------- export ----------
  $('btn-export').onclick = async () => {
    const ok = await allowed('export');
    if (ok !== true) { toast(ok, 8000); settingsDialog('license'); return; }
    const p = store.project;
    const hasLoop = p.loop.end > p.loop.start;
    const fmtSel = h('select', {},
      h('option', { value: 'mp3-320' }, 'MP3 · 320 kbps (best quality)'),
      h('option', { value: 'mp3-192', selected: true }, 'MP3 · 192 kbps (smaller file)'),
      h('option', { value: 'mp3-128' }, 'MP3 · 128 kbps (smallest)'),
      h('option', { value: 'wav-16' }, 'WAV · 16-bit (CD quality, large)'),
      h('option', { value: 'wav-24' }, 'WAV · 24-bit (studio, largest)'),
      h('option', { value: 'mid-0' }, `MIDI file (.mid) — the notes of ${midiTrackCount(p)} instrument/drum track${midiTrackCount(p) === 1 ? '' : 's'}, for other apps`));
    // tracks left out by mute/solo
    const anySolo = p.tracks.some((t) => t.solo);
    const silent = p.tracks.filter((t) => t.mute || (anySolo && !t.solo));
    const allChk = h('input', { type: 'checkbox', checked: false });
    const rangeSel = h('select', {},
      h('option', { value: 'song' }, 'Whole song'),
      hasLoop ? h('option', { value: 'loop' }, 'Loop region only') : null);
    const srSel = h('select', {}, h('option', { value: '44100', selected: true }, '44.1 kHz'), h('option', { value: '48000' }, '48 kHz'));
    const tailIn = h('input', { type: 'number', min: 0, max: 15, step: 0.5, value: 2 });
    const loudSel = h('select', {},
      h('option', { value: 'peak', selected: true }, 'Normalize — as loud as possible without clipping'),
      h('option', { value: '-14' }, 'Streaming loudness (−14 LUFS: Spotify, YouTube)'),
      h('option', { value: '-11' }, 'Loud (−11 LUFS)'),
      h('option', { value: '-9' }, 'Very loud (−9 LUFS: club / EDM)'),
      h('option', { value: 'none' }, 'Leave the level as it is'));
    const stemChk = h('input', { type: 'checkbox', checked: false });
    const nameIn = h('input', { type: 'text', value: (p.name || 'song').replace(/[^\w\- ]+/g, '').trim() || 'song' });
    const bar = h('div', { class: 'xbar' }, h('i'));
    const status = h('div', { class: 'hint' }, `Renders every track with its instruments, effects, automation and tempo changes. Length: ${formatTime(new TempoMap(p.tempos).tickToSec(songEndTick(p)))}.`);
    let busy = false;
    openModal({
      title: 'Export song',
      body: h('div', {},
        h('label', { class: 'row' }, h('span', {}, 'File name'), nameIn),
        h('label', { class: 'row' }, h('span', {}, 'Format'), fmtSel),
        h('label', { class: 'row' }, h('span', {}, 'What to export'), rangeSel),
        h('label', { class: 'row' }, h('span', {}, 'Sample rate'), srSel),
        h('label', { class: 'row' }, h('span', {}, 'Ending tail (s)'), tailIn),
        h('label', { class: 'row' }, h('span', {}, 'Loudness'), loudSel),
        h('label', { class: 'row' }, h('span', {}, 'Stems'), h('span', { class: 'chk' }, stemChk, ' one file per track, plus the full mix, in a .zip (WAV/MP3 only)')),
        silent.length ? h('div', { class: 'hint warn' }, `⚠ ${silent.length} track${silent.length === 1 ? ' is' : 's are'} muted or soloed out and won't be heard: ${silent.map((t) => t.name).join(', ')}.`) : null,
        silent.length ? h('label', { class: 'row' }, h('span', {}, ''), h('span', { class: 'chk' }, allChk, ' include them anyway (ignore mute and solo)')) : null,
        bar, status),
      buttons: [
        { label: 'Close' },
        {
          label: 'Export', kind: 'primary',
          onClick: () => {
            if (busy) return false;
            busy = true;
            const [kind, q] = fmtSel.value.split('-');
            const setP = (f, msg) => { bar.firstChild.style.width = `${Math.round(f * 100)}%`; status.textContent = msg; };
            if (kind === 'mid') {
              if (!midiTrackCount(store.project)) { setP(0, 'There are no MIDI notes to export — the MIDI file holds instrument and drum tracks, not recordings.'); busy = false; return false; }
              const fname = `${nameIn.value.trim() || 'song'}.mid`;
              download(buildMidiFile(store.project), fname);
              setP(1, `Done — saved ${fname}. Recorded audio isn't in a MIDI file; use MP3 or WAV for the full mix.`);
              busy = false;
              return false;
            }
            const proj = JSON.parse(JSON.stringify(store.project));
            if (allChk.checked) proj.tracks.forEach((t) => { t.mute = false; t.solo = false; });
            const base = nameIn.value.trim() || 'song';
            const opts = { range: rangeSel.value, sampleRate: +srSel.value, tail: Math.max(0, +tailIn.value || 0) };
            // loudness: one gain for the whole mix, so stems stay in balance with it
            const finish = (buf, gain) => {
              if (gain != null) { applyGain(buf, gain); if (loudSel.value !== 'peak') limit(buf, -1); }
            };
            const encode = async (buf, onP) => (kind === 'wav' ? encodeWav(buf, +q) : encodeMp3(buf, +q, onP));
            const gainFor = (buf) => {
              const v = loudSel.value;
              if (v === 'none') return null;
              if (v === 'peak') { const pk = peakOf(buf); return pk > 0 ? 0.891 / pk : 1; }
              const lu = integratedLufs(buf);
              return Number.isFinite(lu) ? Math.pow(10, (+v - lu) / 20) : 1;
            };
            (async () => {
              try {
                engine.stop();
                setP(0, 'Rendering the song…');
                const stems = stemChk.checked;
                const steps = stems ? proj.tracks.filter((t) => !t.mute && !(proj.tracks.some((x) => x.solo) && !t.solo)).length + 1 : 1;
                const buf = await renderSong(proj, engine, { ...opts, onProgress: (f) => setP(stems ? f / steps * 0.9 : kind === 'mp3' ? f * 0.6 : f * 0.95, `Rendering the mix… ${Math.round(f * 100)}%`) });
                if (buf.failed?.length) toast(`Some instruments couldn't load and are missing from the export: ${buf.failed.join(', ')}. Play the song once while online, then export again.`, 10000);
                const gain = gainFor(buf);
                finish(buf, gain);
                const lufs = integratedLufs(buf);
                const loudMsg = Number.isFinite(lufs) ? ` Loudness: ${lufs.toFixed(1)} LUFS, peak ${(20 * Math.log10(peakOf(buf) || 1e-9)).toFixed(1)} dB.` : '';
                if (!stems) {
                  const blob = await encode(buf, (f) => setP(0.6 + f * 0.4, `Encoding MP3… ${Math.round(f * 100)}%`));
                  const fname = `${base}.${kind}`;
                  download(blob, fname);
                  setP(1, `Done — saved ${fname} (${(blob.size / 1048576).toFixed(1)} MB, ${formatTime(buf.duration)}).${loudMsg} Check your Downloads folder.`);
                } else {
                  const files = [{ name: `${base} - Full Mix.${kind}`, data: new Uint8Array(await (await encode(buf, () => {})).arrayBuffer()) }];
                  const anySolo = proj.tracks.some((t) => t.solo);
                  const live = proj.tracks.filter((t) => !t.mute && !(anySolo && !t.solo));
                  const used = new Set();
                  for (let i = 0; i < live.length; i++) {
                    const t = live[i];
                    const solo = JSON.parse(JSON.stringify(proj));
                    // this track alone (its sends to the shared reverb/delay stay, so the stem keeps its space)
                    solo.tracks.forEach((x) => { x.solo = x.id === t.id; x.mute = false; });
                    setP((i + 1) / steps * 0.9, `Rendering stem ${i + 1} of ${live.length}: ${t.name}…`);
                    const sb = await renderSong(solo, engine, opts);
                    if (gain != null) applyGain(sb, gain);
                    let nm = `${String(i + 1).padStart(2, '0')} ${t.name}`.replace(/[\\/:*?"<>|]+/g, '-');
                    while (used.has(nm)) nm += '+';
                    used.add(nm);
                    files.push({ name: `${nm}.${kind}`, data: new Uint8Array(await (await encode(sb, () => {})).arrayBuffer()) });
                  }
                  setP(0.97, 'Packing the zip…');
                  const blob = makeZip(files);
                  download(blob, `${base} - stems.zip`);
                  setP(1, `Done — saved ${base} - stems.zip: the full mix and ${live.length} stem${live.length === 1 ? '' : 's'} (${(blob.size / 1048576).toFixed(1)} MB).${loudMsg} The stems line up from the same start, so drop them all at bar 1 in another app.`);
                }
              } catch (e) {
                console.error(e);
                setP(0, `Export failed: ${e.message}`);
              }
              busy = false;
            })();
            return false;
          },
        },
      ],
    });
  };

  // ---------- songs (projects) ----------
  $('project-name').onclick = async () => {
    const v = await promptText('Rename song', store.project.name);
    if (v && v.trim()) store.mutate((p) => { p.name = v.trim(); });
  };

  $('btn-projects').onclick = async () => {
    await store.saveNow();
    const list = h('div', { class: 'proj-list' });
    const bar = h('div', { class: 'folder-bar' });
    let closeFn;
    let showFolder = null; // null = all
    const pickCover = (id, isCur) => {
      const inp = h('input', { type: 'file', accept: 'image/*' });
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        try {
          const cover = await imageToCover(f);
          if (isCur) store.mutate((p) => { p.cover = cover; });
          else await updateProjectMeta(id, { cover });
          await store.saveNow();
          refresh();
        } catch (e) { toast(e.message); }
      };
      inp.click();
    };
    const setFolder = async (it, folder) => {
      if (it.id === store.project.id) { store.mutate((p) => { p.folder = folder; }); await store.saveNow(); } else await updateProjectMeta(it.id, { folder });
      if (folder) setSavedFolders([...savedFolders(), folder]);
      refresh();
    };
    const newFolder = async () => {
      const v = await promptText('New folder', '', 'Folder name');
      const name = v?.trim();
      if (name) setSavedFolders([...savedFolders(), name]);
      return name || null;
    };
    const folderMenu = (e, it, folders) => popupMenu(e.clientX, e.clientY, [
      ...folders.map((f) => ({ label: `${f === it.folder ? '✓ ' : ''}${f}`, onClick: () => setFolder(it, f) })),
      folders.length ? '-' : null,
      { label: 'New folder…', onClick: async () => { const f = await newFolder(); if (f) setFolder(it, f); } },
      { label: 'No folder', disabled: !it.folder, onClick: () => setFolder(it, '') },
    ].filter(Boolean));
    const songRow = (it, folders) => {
      const isCur = it.id === store.project.id;
      return h('div', { class: `proj ${isCur ? 'current' : ''}` },
        h('div', {
          class: `cover ${it.cover ? '' : 'empty'}`, title: it.cover ? 'Change the album cover' : 'Add an album cover',
          style: it.cover ? { backgroundImage: `url(${it.cover})` } : null,
          onclick: () => pickCover(it.id, isCur),
        }, it.cover ? '' : '＋'),
        h('div', { class: 'pinfo' }, h('b', {}, it.name), h('small', {}, `${it.tracks} track${it.tracks === 1 ? '' : 's'} · ${new Date(it.modified).toLocaleString()}${isCur ? ' · open now' : ''}`)),
        isCur ? null : h('button', { class: 'btn', onclick: async () => { await openSong(it.id); closeFn(); } }, 'Open'),
        h('button', { class: 'btn', title: 'Put this song in a folder', onclick: (e) => folderMenu(e, it, folders) }, '📁'),
        h('button', {
          class: 'btn danger',
          onclick: async () => {
            if (!(await confirmBox('Delete song?', `"${it.name}" will be permanently deleted from this computer.`, 'Delete', true))) return;
            await deleteProject(it.id);
            folderSongDeleted(it.id).catch(() => {});
            if (isCur) { closeFn(); store.load(freshProject()); return; }
            refresh();
          },
        }, 'Delete'));
    };
    const refresh = async () => {
      list.innerHTML = '';
      bar.innerHTML = '';
      const items = await listProjects();
      const folders = [...new Set([...savedFolders(), ...items.map((x) => x.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
      if (showFolder && !folders.includes(showFolder)) showFolder = null;
      const chip = (label, val, count) => h('button', { class: `fchip ${showFolder === val ? 'active' : ''}`, onclick: () => { showFolder = val; refresh(); } }, label, h('small', {}, ` ${count}`));
      bar.append(chip('All songs', null, items.length));
      for (const f of folders) bar.append(chip(`📁 ${f}`, f, items.filter((x) => x.folder === f).length));
      bar.append(h('button', { class: 'fchip add', onclick: async () => { const f = await newFolder(); if (f) { showFolder = f; refresh(); } } }, '+ Folder'));
      if (showFolder) {
        bar.append(h('button', {
          class: 'fchip', title: 'Delete this folder (its songs are kept, just taken out of the folder)',
          onclick: async () => {
            if (!(await confirmBox('Delete folder?', `The folder "${showFolder}" will be removed. Its songs stay saved.`, 'Delete folder', true))) return;
            for (const it of items.filter((x) => x.folder === showFolder)) await setFolder(it, '');
            setSavedFolders(savedFolders().filter((x) => x !== showFolder));
            showFolder = null;
            refresh();
          },
        }, '🗑'));
      }
      if (!items.length) { list.append(h('div', { class: 'hint' }, 'No saved songs yet.')); return; }
      const shown = showFolder ? items.filter((x) => x.folder === showFolder) : items;
      if (!shown.length) list.append(h('div', { class: 'hint' }, 'This folder is empty — use 📁 on a song to move it here.'));
      if (showFolder) { for (const it of shown) list.append(songRow(it, folders)); return; }
      // all songs: grouped by folder, loose songs last
      for (const f of folders) {
        const inF = shown.filter((x) => x.folder === f);
        if (!inF.length) continue;
        list.append(h('div', { class: 'section-label' }, `📁 ${f}`));
        for (const it of inF) list.append(songRow(it, folders));
      }
      const loose = shown.filter((x) => !x.folder || !folders.includes(x.folder));
      if (loose.length && folders.length) list.append(h('div', { class: 'section-label' }, 'Not in a folder'));
      for (const it of loose) list.append(songRow(it, folders));
    };
    await refresh();
    closeFn = openModal({
      title: 'Songs on this computer',
      body: h('div', {}, bar, list,
        h('div', { class: 'hint', style: { marginTop: '10px' } }, 'Songs are saved automatically on this device. Click a cover square to add album art. Use “Back up to file” to move a song to another computer, then “Open file” there.')),
      buttons: [
        { label: 'Back up to file', left: true, onClick: () => { exportProjectFile(store.project); return false; } },
        { label: 'Open file…', onClick: () => { importSong(); } },
        { label: 'Open MIDI file…', onClick: () => { importMidi(); } },
        { label: 'Demo song', onClick: () => { store.load(demoProject()); } },
        { label: 'New song', kind: 'primary', onClick: () => { newSong(); } },
      ],
      width: '640px',
    });
  };

  async function openSong(id) {
    engine.stop();
    await store.saveNow();
    const p = await loadProject(id);
    if (p) { store.load(migrateProject(p)); snapshot(store.project, 'opened').catch(() => {}); }
  }

  async function newSong() {
    engine.stop();
    await store.saveNow();
    const p = freshProject();
    store.load(p);
    toast('New song created.');
  }

  async function importSong() {
    try {
      const data = await pickProjectFile();
      if (!data) return;
      engine.stop();
      await store.saveNow();
      await importEmbeddedAudio(data);
      const p = migrateProject(data);
      const existing = await loadProject(p.id);
      if (existing) p.id = `${p.id}_copy${Date.now().toString(36)}`;
      store.load(p);
      toast(`Opened "${p.name}".`);
    } catch (e) { toast(e.message); }
  }

  // ---------- live playing: MIDI + computer keyboard ----------
  const held = new Map(); // key -> {pitch, trackId}
  const liveTrack = () => {
    const t = store.selectedTrack();
    return t && t.type !== 'audio' ? t.id : null;
  };
  const midiHeld = new Map();
  const midi = new MidiInput({
    noteOn: (p, v) => { const id = liveTrack(); if (!id) return; midiHeld.set(p, id); engine.liveNoteOn(id, p, v); },
    noteOff: (p) => { const id = midiHeld.get(p) ?? liveTrack(); midiHeld.delete(p); if (id) engine.liveNoteOff(id, p); },
    sustain: (on) => { const id = liveTrack(); if (id) engine.liveSustain(id, on); },
    panic: () => engine.allLiveOff(),
    bend: (v) => { const id = liveTrackId(); if (id) engine.liveBend(id, v * (store.ui.bendRange || 2)); engine.emit('bend', v); },
    status: (text, devices) => {
      const el = $('midi-status');
      el.textContent = text;
      el.classList.toggle('on', devices.length > 0);
      el.title = devices.length ? devices.join('\n') : 'Plug in a USB MIDI keyboard — it will appear here automatically.';
    },
  });
  midi.init();

  // audio interfaces / mics plugged in or removed while the app is open
  let knownInputs = null;
  const scanInputs = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
    const ids = new Map(devs.map((d) => [d.deviceId, d.label || 'audio input']));
    if (knownInputs) {
      for (const [id, label] of ids) if (!knownInputs.has(id)) toast(`New audio input connected: ${label}. Choose it in an audio track's Instrument tab.`);
      for (const [id, label] of knownInputs) if (!ids.has(id)) toast(`Audio input disconnected: ${label}.`);
    }
    knownInputs = ids;
    if (dock.open && dock.tab === 'instrument' && store.selectedTrack()?.type === 'audio') instPanel.render();
  };
  scanInputs();
  navigator.mediaDevices?.addEventListener?.('devicechange', scanInputs);

  const isTyping = (e) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'range';

  document.addEventListener('keydown', (e) => {
    if (isModalOpen()) return;
    // on the Keyboard tab the arrows always bend, even if a drop-down still has the focus
    if (isTyping(e) && !(dock.open && dock.tab === 'keyboard' && e.target.tagName !== 'INPUT' && !e.ctrlKey && arrows.down(e))) {
      if (isTyping(e)) return;
    }
    if (e.defaultPrevented && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) return;
    if (dock.open && dock.tab === 'pianoroll' && editor().handleKey(e)) { e.preventDefault(); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && dock.open && dock.tab === 'chords' && chordPad.handleKey(e, true)) return;
    if (!ctrl && !e.altKey && arrows.down(e)) return;
    if (ctrl && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); return; }
    if (ctrl && e.code === 'KeyY') { e.preventDefault(); store.redo(); return; }
    if (ctrl && e.code === 'KeyS') { e.preventDefault(); splitAtPlayhead(); return; }
    if (ctrl && e.code === 'KeyD') { e.preventDefault(); duplicateClip(); return; }
    if (ctrl && e.code === 'KeyC') { e.preventDefault(); copySelection(); return; }
    if (ctrl && e.code === 'KeyV') { e.preventDefault(); paste(); return; }
    if (ctrl) return;
    if (e.key === '?') { e.preventDefault(); showHelp(); return; }
    if (e.code === 'Space') { e.preventDefault(); if (e.repeat) return; if (document.activeElement?.blur) document.activeElement.blur(); togglePlay(); return; }
    if (e.code === 'Home' || e.code === 'Enter') { e.preventDefault(); engine.setPosition(0); timeline.arrange.scrollLeft = 0; return; }
    if (e.code === 'KeyR') { if (!e.repeat) toggleRecord(); return; }
    if (e.code === 'Delete' || e.code === 'Backspace') { deleteClip(); return; }
    if (e.code === 'KeyZ') { store.ui.octave = Math.max(0, store.ui.octave - 1); store.emit('ui'); return; }
    if (e.code === 'KeyX') { store.ui.octave = Math.min(7, store.ui.octave + 1); store.emit('ui'); return; }
    if (e.code === 'KeyC') { store.ui.kbVelocity = Math.max(10, store.ui.kbVelocity - 10); renderStatus(); return; }
    if (e.code === 'KeyV') { store.ui.kbVelocity = Math.min(127, store.ui.kbVelocity + 10); renderStatus(); return; }
    if (e.code in KEYMAP) {
      e.preventDefault();
      if (e.repeat || held.has(e.code)) return;
      const id = liveTrack();
      if (!id) { toast('Select an instrument or drum track to play it.'); return; }
      const sel = store.track(id);
      let pitch = 12 * (store.ui.octave + 1) + KEYMAP[e.code];
      if (sel.type === 'drums') {
        // computer keys play the kit's pads in order: A = first pad, W = second, ...
        const pad = kitFor(sel).pads[KEYMAP[e.code]];
        if (!pad) return;
        pitch = pad.note;
      }
      held.set(e.code, { pitch, trackId: id });
      engine.liveNoteOn(id, pitch, store.ui.kbVelocity);
    }
  });
  document.addEventListener('keyup', (e) => {
    if (arrows.up(e)) return;
    if (chordPad.handleKey(e, false)) return;
    const n = held.get(e.code);
    if (n) { held.delete(e.code); engine.liveNoteOff(n.trackId, n.pitch); }
  });
  window.addEventListener('blur', () => {
    for (const n of held.values()) engine.liveNoteOff(n.trackId, n.pitch);
    held.clear();
  });

  /** Ctrl+S: cut clips in two at the playhead (the selected clip, or every clip under the playhead on the selected track). */
  function splitAtPlayhead() {
    const at = Math.round(engine.currentTick());
    const sel = store.findClip(store.ui.selectedClipId);
    let targets = [];
    // the selected clip wins, as long as it's on the selected track
    const group = store.clipSelection().map((id) => store.findClip(id)).filter((f) => f && at > f.clip.start && at < f.clip.start + f.clip.length);
    if (group.length > 1) targets = group;
    else if (sel && sel.track.id === store.ui.selectedTrackId && at > sel.clip.start && at < sel.clip.start + sel.clip.length) targets = [{ track: sel.track, clip: sel.clip }];
    else {
      const t = store.selectedTrack();
      if (t) targets = t.clips.filter((c) => at > c.start && at < c.start + c.length).map((c) => ({ track: t, clip: c }));
    }
    if (!targets.length) { toast('Put the playhead over a clip (or select one) to split it with Ctrl+S.'); return; }
    let rightId = null;
    store.mutate((p) => {
      for (const { track, clip } of targets) {
        const tr = p.tracks.find((x) => x.id === track.id);
        const i = tr.clips.findIndex((c) => c.id === clip.id);
        const tm = new TempoMap(p.tempos);
        const parts = splitClip(tr.clips[i], at, (tk) => tm.tickToSec(tk));
        if (!parts) continue;
        tr.clips.splice(i, 1, ...parts);
        rightId = parts[1].id;
      }
    });
    if (rightId) { store.ui.selectedClipId = rightId; timeline.updateSelection(); }
    toast(`Split ${targets.length} clip${targets.length === 1 ? '' : 's'} at the playhead.`);
  }

  // ---------- track menu: merge, copy / paste, duplicate, delete ----------
  let clipboard = null; // { kind: 'tracks', tracks } | { kind: 'clip', trackType, clip }
  const family = (t) => (t.type === 'audio' ? 'audio' : 'notes');

  /** Deep copy of tracks with fresh ids (effects, lanes and clips too). */
  function cloneTracks(tracks) {
    return tracks.map((t) => {
      const c = JSON.parse(JSON.stringify(t));
      c.id = uid('trk');
      const fxMap = {};
      for (const f of c.fx || []) { const nid = uid('fx'); fxMap[f.id] = nid; f.id = nid; }
      for (const a of c.automation || []) {
        a.id = uid('au');
        if (a.target.startsWith('fx:')) { const [, id, k] = a.target.split(':'); a.target = `fx:${fxMap[id] || id}:${k}`; }
      }
      for (const cl of c.clips) cl.id = uid('clp');
      return c;
    });
  }

  function mergeTracks(ids) {
    const tracks = store.project.tracks.filter((t) => ids.includes(t.id));
    if (tracks.length < 2) return;
    if (new Set(tracks.map(family)).size > 1) { toast('Audio tracks can only be merged with other audio tracks.'); return; }
    const target = tracks[0];
    const others = tracks.slice(1).map((t) => t.id);
    let moved = 0;
    store.mutate((p) => {
      const tgt = p.tracks.find((t) => t.id === target.id);
      for (const t of p.tracks.filter((x) => others.includes(x.id))) { tgt.clips.push(...t.clips); moved += t.clips.length; }
      tgt.clips.sort((a, b) => a.start - b.start);
      p.tracks = p.tracks.filter((t) => !others.includes(t.id));
    });
    store.setUI({ selectedTrackId: target.id, selectedTrackIds: [target.id] });
    toast(`Merged ${tracks.length} tracks into "${store.track(target.id).name}" (${moved} clip${moved === 1 ? '' : 's'} moved; it keeps that track's sound and effects).`);
  }

  function copySelection() {
    const group = store.clipSelection();
    if (store.ui.focus === 'clip' && group.length > 1) {
      const items = group.map((id) => store.findClip(id)).filter(Boolean);
      const first = Math.min(...items.map((f) => f.clip.start));
      clipboard = { kind: 'clips', items: items.map((f) => ({ trackId: f.track.id, offset: f.clip.start - first, clip: JSON.parse(JSON.stringify(f.clip)) })) };
      toast(`Copied ${items.length} clips — Ctrl+V pastes them at the playhead on the same tracks.`);
      return;
    }
    if (store.ui.focus === 'clip' && store.ui.selectedClipId) {
      const f = store.findClip(store.ui.selectedClipId);
      if (f) { clipboard = { kind: 'clip', trackType: family(f.track), clip: JSON.parse(JSON.stringify(f.clip)) }; toast('Copied the clip — Ctrl+V pastes it at the playhead on the selected track.'); return; }
    }
    const ids = headers.multi();
    if (!ids.length) return;
    clipboard = { kind: 'tracks', tracks: JSON.parse(JSON.stringify(store.project.tracks.filter((t) => ids.includes(t.id)))) };
    toast(`Copied ${ids.length} track${ids.length === 1 ? '' : 's'} — Ctrl+V pastes ${ids.length === 1 ? 'it' : 'them'} below the selected track.`);
  }

  function paste() {
    if (!clipboard) { toast('Nothing copied yet — select a track (or clip) and press Ctrl+C.'); return; }
    if (clipboard.kind === 'tracks') {
      const copies = cloneTracks(clipboard.tracks);
      store.mutate((p) => {
        const sel = headers.multi();
        const lastSel = sel.length ? Math.max(...sel.map((id) => p.tracks.findIndex((t) => t.id === id))) : p.tracks.length - 1;
        p.tracks.splice(lastSel + 1, 0, ...copies);
      });
      store.setUI({ selectedTrackId: copies[0].id, selectedTrackIds: copies.map((t) => t.id) });
      toast(`Pasted ${copies.length} track${copies.length === 1 ? '' : 's'}.`);
      return;
    }
    if (clipboard.kind === 'clips') {
      const m = new MeterMap(store.project.meters);
      const at = m.snap(engine.currentTick(), store.ui.snap === 'off' ? 'beat' : store.ui.snap);
      const ids = [];
      store.mutate((p) => {
        for (const it of clipboard.items) {
          const tr = p.tracks.find((x) => x.id === it.trackId);
          if (!tr) continue;
          const c = { ...JSON.parse(JSON.stringify(it.clip)), id: uid('clp'), start: at + it.offset };
          tr.clips.push(c);
          ids.push(c.id);
        }
      });
      if (!ids.length) { toast('The tracks those clips came from are gone.'); return; }
      store.ui.selectedClipIds = ids;
      store.ui.selectedClipId = ids[0];
      store.ui.focus = 'clip';
      timeline.updateSelection();
      return;
    }
    const t = store.selectedTrack();
    if (!t || family(t) !== clipboard.trackType) { toast(clipboard.trackType === 'audio' ? 'Select an audio track to paste this clip.' : 'Select an instrument, drum or sampler track to paste this clip.'); return; }
    const m = new MeterMap(store.project.meters);
    const clip = { ...JSON.parse(JSON.stringify(clipboard.clip)), id: uid('clp'), start: m.snap(engine.currentTick(), store.ui.snap === 'off' ? 'beat' : store.ui.snap) };
    store.mutate((p) => { p.tracks.find((x) => x.id === t.id).clips.push(clip); });
    store.ui.selectedClipId = clip.id;
    store.ui.focus = 'clip';
    timeline.updateSelection();
  }

  timeline.onClipMenu = (e) => {
    const clipEl = e.target.closest('.clip');
    if (!clipEl) return;
    e.preventDefault();
    const f = store.findClip(clipEl.dataset.clip);
    if (!f) return;
    const sel = store.clipSelection();
    if (!sel.includes(f.clip.id)) { store.ui.selectedClipId = f.clip.id; store.ui.selectedClipIds = [f.clip.id]; store.ui.selectedTrackId = f.track.id; timeline.updateSelection(); }
    store.ui.focus = 'clip';
    const group = store.clipSelection().map((id) => store.findClip(id)).filter(Boolean);
    const sameTrack = group.filter((g) => g.track.id === f.track.id).map((g) => g.clip);
    const isAudio = f.track.type === 'audio';
    popupMenu(e.clientX, e.clientY, [
      { label: 'Find tempo & key…', onClick: () => analyzeDialog(f.track, sameTrack) },
      ...(isAudio ? [{ label: 'Make MIDI drum track…', hint: f.track.audioKind === 'drums' ? '' : 'for drum recordings', onClick: () => drumsToMidiDialog(f.track, sameTrack) }] : []),
      ...(isAudio ? audioClipItems(f) : []),
      '-',
      { label: group.length > 1 ? `Copy ${group.length} clips` : 'Copy', hint: 'Ctrl+C', onClick: () => copySelection() },
      { label: group.length > 1 ? `Duplicate ${group.length} clips` : 'Duplicate', hint: 'Ctrl+D', onClick: () => duplicateClip() },
      { label: 'Split at playhead', hint: 'Ctrl+S', onClick: () => splitAtPlayhead() },
      { label: group.length > 1 ? `Delete ${group.length} clips` : 'Delete', hint: 'Del', onClick: () => deleteClip() },
    ]);
  };

  /** Seconds of the buffer a recorded clip plays: [from, to]. */
  function clipAudioRange(c) {
    const tm = new TempoMap(store.project.tempos);
    const L = c.loop && c.loop > 0 ? Math.min(c.loop, c.length) : c.length;
    const from = c.srcOffset || 0;
    return [from, from + (tm.tickToSec(c.start + L) - tm.tickToSec(c.start))];
  }

  // ---------- editing recordings ----------
  async function bufFor(id) {
    engine.ensureContext();
    return engine.audioBuffers.get(id) || await engine.loadAudioBuffer(id);
  }

  async function storeAudio(data, sampleRate) {
    const id = `aud_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await saveAudio({ id, sampleRate, data });
    const b = engine.ctx.createBuffer(1, data.length, sampleRate);
    b.copyToChannel(data, 0);
    engine.audioBuffers.set(id, b);
    return id;
  }

  /**
   * Replace a clip's recording with a processed copy. The original is kept (c.orig) so
   * "Restore original recording" can undo every edit, even after the undo history is gone.
   * process(data, sr) → { data, offsetFn?(oldOffsetSec) → newOffsetSec, lengthFactor? }
   */
  async function processClip(f, label, process) {
    const c = f.clip;
    const buf = await bufFor(c.audioId);
    if (!buf) { toast('That recording could not be loaded.'); return; }
    toast(`${label}…`, 60000);
    await new Promise((r) => setTimeout(r, 30));
    const res = process(buf.getChannelData(0), buf.sampleRate);
    const id = await storeAudio(res.data, buf.sampleRate);
    const tm = new TempoMap(store.project.tempos);
    store.mutate(() => {
      const g = store.findClip(c.id);
      if (!g) return;
      const k = g.clip;
      k.orig ||= { audioId: k.audioId, srcOffset: k.srcOffset || 0, length: k.length, loop: k.loop };
      const off = k.srcOffset || 0;
      k.audioId = id;
      k.srcOffset = Math.max(0, res.offsetFn ? res.offsetFn(off) : off);
      if (res.lengthFactor) {
        const s0 = tm.tickToSec(k.start);
        const secs = (tm.tickToSec(k.start + k.length) - s0) * res.lengthFactor;
        const loopSecs = k.loop ? (tm.tickToSec(k.start + k.loop) - s0) * res.lengthFactor : 0;
        k.length = Math.max(1, Math.round(tm.secToTick(s0 + secs) - k.start));
        if (k.loop) k.loop = Math.max(1, Math.round(tm.secToTick(s0 + loopSecs) - k.start));
      }
      delete k.takes; // alternate takes belong to the original timing
    });
    toast(`${label} — done. Right-click → Restore original recording to undo it at any time.`, 5000);
  }

  function clipSecs(c) {
    const tm = new TempoMap(store.project.tempos);
    return tm.tickToSec(c.start + c.length) - tm.tickToSec(c.start);
  }

  function audioClipItems(f) {
    const c = f.clip;
    const items = ['-'];
    if (c.takes?.length > 1) {
      items.push({ label: 'Takes:', disabled: true });
      for (const tk of c.takes) {
        items.push({
          label: `${tk.audioId === c.audioId ? '✓ ' : '   '}${tk.name || 'Take'}`,
          onClick: () => store.mutate(() => { const g = store.findClip(c.id); if (g) { g.clip.audioId = tk.audioId; g.clip.srcOffset = tk.srcOffset || 0; g.clip.name = tk.name; delete g.clip.orig; } }),
        });
      }
      items.push({ label: 'Tip: split the clip (Ctrl+S) and pick a different take for each piece', disabled: true }, '-');
    }
    items.push(
      { label: 'Reverse', onClick: () => processClip(f, 'Reversing', (d, sr) => ({ data: reverse(d), offsetFn: (off) => d.length / sr - (off + clipSecs(c)) })) },
      { label: 'Normalize (make it as loud as possible)', onClick: () => processClip(f, 'Normalizing', (d) => ({ data: normalizeData(d) })) },
      { label: 'Strip silence', hint: 'split at the quiet gaps', onClick: () => stripSilence(f) },
      { label: 'Fit to song tempo…', onClick: () => fitTempoDialog(f) },
      { label: 'Change pitch…', hint: 'keeps the speed', onClick: () => pitchDialog(f) },
      { label: 'Clip volume and fades…', onClick: () => clipGainDialog(f) },
      '-',
      { label: 'Turn melody into MIDI notes…', hint: 'singing, humming, bass, lead', onClick: () => melodyDialog(f) },
    );
    if (c.orig) items.push({ label: 'Restore original recording', onClick: () => store.mutate(() => { const g = store.findClip(c.id); if (g?.clip.orig) { Object.assign(g.clip, g.clip.orig); if (!g.clip.orig.loop) delete g.clip.loop; delete g.clip.orig; } }) });
    return items;
  }

  async function stripSilence(f) {
    const c = f.clip;
    const buf = await bufFor(c.audioId);
    if (!buf) return;
    const tm = new TempoMap(store.project.tempos);
    const [a, b] = clipAudioRange(c);
    const sr = buf.sampleRate;
    const part = buf.getChannelData(0).subarray(Math.floor(a * sr), Math.floor(b * sr));
    const regions = soundRegions(part, sr);
    if (!regions.length) { toast('The whole clip is silent.'); return; }
    if (regions.length === 1 && regions[0].start < 0.05 && regions[0].end > b - a - 0.05) { toast('No silent gaps were found in that clip.'); return; }
    const s0 = tm.tickToSec(c.start);
    store.mutate((p) => {
      const t = p.tracks.find((x) => x.id === f.track.id);
      t.clips = t.clips.filter((x) => x.id !== c.id);
      regions.forEach((r, i) => {
        const st = Math.round(tm.secToTick(s0 + r.start));
        const en = Math.round(tm.secToTick(s0 + r.end));
        const piece = { ...JSON.parse(JSON.stringify(c)), id: uid('clp'), start: st, length: Math.max(1, en - st), srcOffset: a + r.start, name: `${c.name || 'Take'} · ${i + 1}`, fadeIn: 0.005, fadeOut: 0.02 };
        delete piece.loop; delete piece.takes;
        t.clips.push(piece);
      });
    });
    toast(`Split into ${regions.length} pieces with the silences removed.`);
  }

  async function fitTempoDialog(f) {
    const c = f.clip;
    const buf = await bufFor(c.audioId);
    if (!buf) return;
    const [a, b] = clipAudioRange(c);
    const det = analyzeAudio(buf, a, b).tempo;
    const songBpm = Math.round(new TempoMap(store.project.tempos).bpmAt(c.start) * 10) / 10;
    const inp = h('input', { type: 'number', min: 30, max: 300, step: 0.1, value: det ? det.bpm : songBpm, style: { width: '90px' } });
    const info = h('div', { class: 'muted' });
    const upd = () => { const v = +inp.value; info.textContent = v > 0 ? `It will be ${v > songBpm ? 'sped up' : v < songBpm ? 'slowed down' : 'left'} ${v === songBpm ? 'as it is' : `to ${Math.round((songBpm / v) * 100)}% speed`} to match the song's ${songBpm} BPM, without changing its pitch.` : ''; };
    inp.oninput = upd; upd();
    openModal({
      title: 'Fit to song tempo', width: '480px',
      body: h('div', {}, h('label', { class: 'row' }, h('span', {}, 'This recording is at'), inp, h('span', {}, 'BPM')),
        h('div', { class: 'muted', style: { margin: '6px 0' } }, det ? `Detected about ${det.bpm} BPM (could also be ${det.half} or ${det.double}).` : 'No steady beat detected — type its tempo.'),
        info),
      buttons: [{ label: 'Cancel' }, {
        label: 'Stretch it', kind: 'primary',
        onClick: () => {
          const v = +inp.value;
          if (!(v > 0) || Math.abs(v - songBpm) < 0.05) return;
          const factor = v / songBpm; // > 1 = slow it down (longer)
          processClip(f, 'Stretching to the song tempo', (d, sr) => ({ data: timeStretch(d, sr, factor), offsetFn: (off) => off * factor, lengthFactor: factor }));
        },
      }],
    });
  }

  function pitchDialog(f) {
    const inp = h('input', { type: 'number', min: -12, max: 12, step: 1, value: 2, style: { width: '70px' } });
    openModal({
      title: 'Change pitch', width: '420px',
      body: h('div', {}, h('label', { class: 'row' }, h('span', {}, 'Move it by'), inp, h('span', {}, 'semitones (+ up, − down)')),
        h('div', { class: 'muted', style: { marginTop: '6px' } }, 'The timing stays the same. Big moves (more than about 5) start to sound robotic.')),
      buttons: [{ label: 'Cancel' }, {
        label: 'Change pitch', kind: 'primary',
        onClick: () => { const v = Math.round(+inp.value); if (v) processClip(f, `Shifting pitch ${v > 0 ? '+' : ''}${v}`, (d, sr) => ({ data: pitchShift(d, sr, v) })); },
      }],
    });
  }

  // ---------- song sections ----------
  const barOf = (tick) => +(new MeterMap(store.project.meters).tickToBar(tick) + 1).toFixed(2);
  function newSectionMenu(a, b, e) {
    const pick = (base) => {
      store.mutate((p) => { const s = addSection(p, a, b, nextSectionName(p, base)); store.ui.selectedSection = s.id; });
    };
    popupMenu(e.clientX, e.clientY + 6, [
      { label: `New section: bars ${barOf(a)}–${barOf(b)}`, disabled: true },
      ...SECTION_NAMES.map((n) => ({ label: n, onClick: () => pick(n) })),
      { label: 'Other name…', onClick: async () => { const v = await promptText('Section name', ''); if (v?.trim()) pick(v.trim()); } },
    ]);
  }

  function sectionMenu(sec, e) {
    store.ui.selectedSection = sec.id;
    timeline.drawStatic();
    const len = sec.end - sec.start;
    const songEnd = () => Math.max(...store.project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.length)), store.project.sections.reduce((m, s) => Math.max(m, s.end), 0), 0);
    const atBar = async (title) => {
      const m = new MeterMap(store.project.meters);
      const v = await promptText(title, String(Math.round(barOf(sec.end))), 'Bar number');
      const n = parseFloat(v);
      if (!Number.isFinite(n) || n < 1) return null;
      return m.barToTick(Math.round(n) - 1);
    };
    const copyTo = (to, label) => {
      store.mutate((p) => {
        const s = p.sections.find((x) => x.id === sec.id);
        const r = copyTime(p, s.start, s.end, to);
        const ns = addSection(p, r.start, r.end, nextSectionName(p, s.name.replace(/\s*\d+$/, '')));
        store.ui.selectedSection = ns.id;
      });
      toast(label);
    };
    popupMenu(e.clientX, e.clientY + 6, [
      { label: `${sec.name} · bars ${barOf(sec.start)}–${barOf(sec.end)}`, disabled: true },
      { label: 'Play from here', onClick: () => { engine.ensureContext(); engine.setPosition(sec.start); if (!engine.playing) engine.play(); } },
      { label: 'Loop this section', onClick: () => store.mutate((p) => { p.loop = { enabled: true, start: sec.start, end: sec.end }; }) },
      '-',
      { label: 'Repeat it right after', hint: 'copies every track', onClick: () => copyTo(sec.end, `Copied ${sec.name} — everything after it moved ${Math.round(barOf(sec.end) - barOf(sec.start))} bars later.`) },
      { label: 'Copy to the end of the song', onClick: () => { const m = new MeterMap(store.project.meters); copyTo(m.snap(songEnd(), 'bar', 'ceil'), `Copied ${sec.name} to the end of the song.`); } },
      { label: 'Copy to bar…', onClick: async () => { const to = await atBar(`Copy ${sec.name} to start at bar:`); if (to != null) copyTo(to, `Copied ${sec.name} to bar ${barOf(to)} — later music moved over to make room.`); } },
      { label: 'Move to bar…', onClick: async () => {
        const to = await atBar(`Move ${sec.name} so it starts at bar (counting bars as they are now):`);
        if (to == null) return;
        if (to >= sec.start && to <= sec.end) { toast('That bar is inside the section already.'); return; }
        store.mutate((p) => {
          const s = p.sections.find((x) => x.id === sec.id);
          const name = s.name;
          p.sections = p.sections.filter((x) => x.id !== sec.id);
          const r = moveTime(p, sec.start, sec.end, to);
          const ns = addSection(p, r.start, r.end, name);
          store.ui.selectedSection = ns.id;
        });
        toast(`Moved ${sec.name}.`);
      } },
      { label: 'Insert empty bars before…', onClick: async () => {
        const v = await promptText(`How many empty bars before ${sec.name}?`, '4', 'Bars');
        const n = Math.round(parseFloat(v));
        if (!(n > 0)) return;
        const m = new MeterMap(store.project.meters);
        const b0 = Math.floor(m.tickToBar(sec.start) + 1e-9);
        store.mutate((p) => insertTime(p, sec.start, m.barToTick(b0 + n) - m.barToTick(b0)));
      } },
      '-',
      { label: 'Rename…', onClick: async () => { const v = await promptText('Section name', sec.name); if (v?.trim()) store.mutate((p) => { p.sections.find((x) => x.id === sec.id).name = v.trim(); }); } },
      { label: 'Remove the label only', hint: 'music stays', onClick: () => store.mutate((p) => { p.sections = p.sections.filter((x) => x.id !== sec.id); }) },
      { label: `Delete ${sec.name} and its music`, hint: 'closes the gap', onClick: async () => {
        if (!(await confirmBox(`Delete ${sec.name}?`, `Bars ${barOf(sec.start)}–${barOf(sec.end)} are cut out of every track and everything after moves ${Math.round(barOf(sec.end) - barOf(sec.start))} bars earlier. You can undo this.`, 'Delete', true))) return;
        store.mutate((p) => deleteTime(p, sec.start, sec.end));
      } },
    ]);
    void len;
  }

  // ---------- melody → MIDI ----------
  async function melodyDialog(f) {
    const c = f.clip;
    const src = store.track(f.track.id);
    const instSel = h('select', {}, h('option', { value: 'auto' }, 'Pick for me (bass sound if it\'s low)'),
      ...PRESETS.filter((x) => x.kind !== 'fx').map((x) => h('option', { value: x.id }, x.name)));
    const qSel = h('select', {}, h('option', { value: '0' }, 'Off — keep the timing as played'), h('option', { value: String(PPQ / 2) }, '1/8 notes'),
      h('option', { value: String(PPQ / 4), selected: true }, '1/16 notes'), h('option', { value: String(PPQ / 8) }, '1/32 notes'));
    const keyChk = h('input', { type: 'checkbox', checked: false });
    const minIn = h('input', { type: 'number', min: 30, max: 400, step: 10, value: 80 });
    const status = h('div', { class: 'hint' }, 'Works best on one note at a time: a sung or hummed melody, whistling, a bass line or a guitar solo. Chords won\'t come out right.');
    openModal({
      title: `Turn "${c.name || 'recording'}" into notes`,
      body: h('div', {},
        h('label', { class: 'row' }, h('span', {}, 'Play it with'), instSel),
        h('label', { class: 'row' }, h('span', {}, 'Line up to the grid'), qSel),
        h('label', { class: 'row' }, h('span', {}, 'Key'), h('span', { class: 'chk' }, keyChk, ` move notes into ${keyName(songKey(store.project))}`)),
        h('label', { class: 'row' }, h('span', {}, 'Ignore notes shorter than'), minIn, h('span', {}, ' ms')),
        status),
      buttons: [{ label: 'Cancel' }, {
        label: 'Make notes', kind: 'primary',
        onClick: () => {
          (async () => {
            try {
              const buf = await bufFor(c.audioId);
              if (!buf) { toast('That recording couldn\'t be loaded.'); return; }
              const tm = new TempoMap(store.project.tempos);
              const [a, b] = clipAudioRange(c);
              const sr = buf.sampleRate;
              const d = buf.getChannelData(0).slice(Math.floor(a * sr), Math.min(buf.length, Math.ceil(b * sr)));
              const found = melodyToNotes(d, sr, { minNoteMs: Math.max(30, +minIn.value || 80), a4: store.project.tuning?.a4 || 440 });
              if (!found.length) { toast('No clear notes found — is it a single voice or instrument, loud enough, and not a chord?', 7000); return; }
              const t0 = tm.tickToSec(c.start);
              const q = +qSel.value;
              const m = new MeterMap(store.project.meters);
              const sc = keyChk.checked ? diatonic(songKey(store.project)).map((x) => x.root) : null;
              const toKey = (p) => { if (!sc) return p; for (let k = 0; k < 6; k++) { if (sc.includes((p + k) % 12)) return p + k; if (sc.includes(((p - k) % 12 + 12) % 12)) return p - k; } return p; };
              let notes = found.map((n) => {
                let st = Math.round(tm.secToTick(t0 + n.start));
                let en = Math.round(tm.secToTick(t0 + n.end));
                if (q) { st = m.snap(st, q); en = Math.max(st + q, m.snap(en, q)); }
                return { tick: st, d: Math.max(30, en - st), p: toKey(n.p), v: n.v };
              });
              // after snapping, two notes may land on the same spot: keep the first, trim overlaps
              notes.sort((x, y) => x.tick - y.tick);
              notes = notes.filter((n, i) => i === 0 || n.tick > notes[i - 1].tick);
              for (let i = 0; i < notes.length - 1; i++) notes[i].d = Math.min(notes[i].d, notes[i + 1].tick - notes[i].tick);
              const ps = notes.map((n) => n.p).sort((x, y) => x - y);
              const mid = ps[Math.floor(ps.length / 2)];
              const preset = instSel.value === 'auto' ? (mid < 52 ? 'bass-electric' : 'saw-lead') : instSel.value;
              const start = m.snap(notes[0].tick, 'bar', 'floor');
              let end = notes[notes.length - 1].tick + notes[notes.length - 1].d;
              end = m.barToTick(Math.ceil(m.tickToBar(end) - 1e-9));
              const t = newTrack('instrument', preset);
              t.name = `${src?.name || 'Audio'} → notes`; t.customName = true;
              const clip = newClip(start, Math.max(end - start, 1), notes.map((n) => ({ t: n.tick - start, d: n.d, p: n.p, v: n.v })));
              t.clips.push(clip);
              store.mutate((p) => { const i = p.tracks.findIndex((x) => x.id === f.track.id); p.tracks.splice(i + 1, 0, t); });
              store.setUI({ selectedTrackId: t.id, selectedClipId: clip.id });
              openClip(clip.id);
              toast(`Made ${notes.length} notes on a new track — fix any odd ones in the piano roll.`, 6000);
            } catch (e) { console.error(e); toast(`Couldn't turn it into notes: ${e.message}`); }
          })();
        },
      }],
    });
  }

  // ---------- MIDI file import ----------
  // drop a .mid file anywhere on the window
  window.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault(); // don't let the browser open the file instead of the app
    const f = files.find((x) => /\.(mid|midi|kar|rmi)$/i.test(x.name));
    if (!f) { toast('Drop a MIDI file (.mid) here to import it.'); return; }
    importMidi(f);
  });
  function pickMidiFile() {
    return new Promise((res) => {
      const inp = h('input', { type: 'file', accept: '.mid,.midi,.kar,.rmi,audio/midi' });
      inp.onchange = () => res(inp.files[0] || null);
      inp.click();
    });
  }

  async function importMidi(file) {
    file ||= await pickMidiFile();
    if (!file) return;
    let parsed;
    try { parsed = parseMidi(await file.arrayBuffer()); } catch (e) { toast(e.message, 7000); return; }
    const parts = midiParts(parsed);
    if (!parts.length) { toast('That MIDI file has no notes in it.'); return; }
    const title = file.name.replace(/\.(mid|midi|kar|rmi)$/i, '');
    const hasSong = store.project.tracks.length > 0;
    const m0 = new MeterMap(store.project.meters);
    const playBar = m0.tickToBBT(engine.currentTick()).bar;
    const build = (p, at, withTempo) => {
      if (withTempo) {
        if (parsed.tempos.length) {
          p.tempos = parsed.tempos.filter((tp, i, arr) => i === arr.length - 1 || arr[i + 1].tick !== tp.tick).map((tp) => ({ tick: tp.tick, bpm: Math.round(tp.bpm * 100) / 100 }));
          if (p.tempos[0].tick !== 0) p.tempos.unshift({ tick: 0, bpm: p.tempos[0].bpm });
        }
        if (parsed.meters.length) {
          // time-signature changes are stored by bar
          const out = [];
          let bar = 0, lastTick = 0, cur = { num: 4, den: 4 };
          for (const ms of parsed.meters) {
            const barTicks = (cur.num * PPQ * 4) / cur.den;
            bar += Math.round((ms.tick - lastTick) / barTicks);
            lastTick = ms.tick; cur = ms;
            if (ms.num > 0 && [1, 2, 4, 8, 16, 32].includes(ms.den)) { const prev = out.findIndex((x) => x.bar === bar); const v = { bar, num: ms.num, den: ms.den }; if (prev >= 0) out[prev] = v; else out.push(v); }
          }
          if (!out.length || out[0].bar !== 0) out.unshift({ bar: 0, num: 4, den: 4 });
          p.meters = out;
        }
        const k = keyFromSig(parsed.keySig);
        if (k) p.key = k;
      }
      const m = new MeterMap(p.meters);
      const added = [];
      for (const part of parts) {
        const t = newTrack(part.drums ? 'drums' : 'instrument', part.preset || undefined);
        t.name = part.name; t.customName = true;
        const first = part.notes[0].t;
        const lastEnd = Math.max(...part.notes.map((n) => n.t + n.d));
        const cs = m.snap(first + at, 'bar', 'floor');
        const ce = m.barToTick(Math.ceil(m.tickToBar(lastEnd + at) - 1e-9));
        t.clips.push(newClip(cs, Math.max(ce - cs, 1), part.notes.map((n) => ({ t: n.t + at - cs, d: n.d, p: n.p, v: n.v }))));
        p.tracks.push(t);
        added.push(t);
      }
      return added;
    };
    const asNew = async () => {
      engine.stop();
      await store.saveNow();
      const p = freshProject(title);
      build(p, 0, true);
      store.load(p);
      toast(`Opened "${title}": ${parts.length} track${parts.length === 1 ? '' : 's'} from the MIDI file.`, 6000);
    };
    if (!hasSong) { asNew(); return; }
    openModal({
      title: `Import "${title}"`,
      body: h('div', {},
        h('p', {}, `${parts.length} part${parts.length === 1 ? '' : 's'}: ${parts.map((x) => x.name).join(', ')}.`),
        h('div', { class: 'hint' }, 'Each part becomes its own track with the closest-sounding instrument (drums on channel 10 become a drum track). You can change any instrument afterwards.')),
      buttons: [
        { label: 'Cancel', left: true },
        { label: 'Open as a new song', onClick: () => { asNew(); } },
        {
          label: `Add to this song at bar ${playBar + 1}`, kind: 'primary',
          onClick: () => {
            let added;
            store.mutate((p) => { added = build(p, m0.barToTick(playBar), false); });
            if (added?.[0]) store.setUI({ selectedTrackId: added[0].id });
            toast(`Added ${added.length} track${added.length === 1 ? '' : 's'} from ${file.name}. (The song's own tempo is kept.)`, 6000);
          },
        },
      ],
    });
  }

  // ---------- help ----------
  function showHelp() {
    openHelp({ version: APP_VERSION, onTour: () => startTour(), onSettings: () => settingsDialog() });
  }

  // ---------- sync status (top bar) ----------
  async function updateSyncBadge() {
    const el = $('sync-status');
    const st = await folderState();
    if (st === 'none') { el.hidden = true; return; }
    el.hidden = false;
    const h0 = await folderHandle();
    if (st === 'granted') {
      el.textContent = '⟳ Synced';
      el.className = 'sync-status ok';
      el.title = `Songs are copied to the "${h0?.name}" folder. Click to sync now.`;
      el.onclick = async () => { el.textContent = '⟳ Syncing…'; await window.dawgHaus.syncNow(); };
    } else {
      el.textContent = '⟳ Reconnect sync';
      el.className = 'sync-status warn';
      el.title = `Click to let DAWG HAUS use the "${h0?.name}" folder again (Chrome asks after a restart).`;
      el.onclick = async () => { if (await reconnectFolder()) { toast('Sync folder reconnected.'); await window.dawgHaus.syncNow(); } else updateSyncBadge(); };
    }
  }

  // ---------- earlier versions (automatic backups) ----------
  async function versionsDialog(projectId = store.project.id) {
    const list = await listVersions(projectId);
    const name = store.project.id === projectId ? store.project.name : (list[0]?.name || 'this song');
    const reasons = { auto: 'while working', opened: 'when it was opened', manual: 'saved by hand', 'before-restore': 'before a restore' };
    const body = h('div', {},
      h('p', { class: 'muted' }, list.length
        ? `Copies of "${name}" kept automatically every ${settings.backupEveryMin} minutes while you work (up to ${settings.backupsKept}, plus one a day for older days). Opening one doesn't change your song unless you choose Replace.`
        : `No earlier versions of "${name}" yet. They're kept automatically every ${settings.backupEveryMin} minutes while you work.`));
    let closeFn;
    const rows = h('div', { class: 'proj-list' });
    for (const v of list) {
      const when = new Date(v.ts);
      rows.append(h('div', { class: 'proj-row' },
        h('div', { class: 'pinfo' }, h('b', {}, when.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
          h('small', {}, `${v.name} · ${v.tracks} track${v.tracks === 1 ? '' : 's'} · ${reasons[v.reason] || v.reason}`)),
        h('button', { class: 'btn', title: 'Open this version as a separate song, so you can compare', onclick: async () => {
          const rec = await loadVersion(v.id);
          const p = migrateProject(JSON.parse(JSON.stringify(rec.project)));
          p.id = uid('prj'); p.name = `${rec.name} (${when.toLocaleDateString()} ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})`;
          await store.saveNow();
          store.load(p); store.mutate(() => {});
          closeFn(); toast(`Opened the earlier version as "${p.name}". Your current song is unchanged.`, 6000);
        } }, 'Open as a copy'),
        h('button', { class: 'btn danger', title: 'Go back to this version (your current state is backed up first)', onclick: async () => {
          if (!(await confirmBox('Go back to this version?', `"${name}" goes back to how it was on ${when.toLocaleString()}. Your current version is backed up first, so you can come back to it here.`, 'Go back'))) return;
          if (store.project.id === projectId) { await store.saveNow(); await snapshot(store.project, 'before-restore', true); }
          const rec = await loadVersion(v.id);
          const p = migrateProject(JSON.parse(JSON.stringify(rec.project)));
          p.id = projectId;
          store.load(p); store.mutate(() => {});
          closeFn(); toast('Song restored.');
        } }, 'Replace')));
    }
    body.append(rows);
    closeFn = openModal({
      title: `Earlier versions — ${name}`, body, width: '640px',
      buttons: [
        { label: 'Back up now', left: true, onClick: () => { (async () => { await store.saveNow(); await snapshot(store.project, 'manual', true); toast('Backed up.'); versionsDialog(projectId); })(); } },
        { label: 'Close', kind: 'primary' },
      ],
    });
  }

  // ---------- settings ----------
  async function settingsDialog(focus) {
    const s = { ...settings };
    const num = (key, min, max, step = 1, width = '80px') => h('input', { type: 'number', min, max, step, value: s[key], style: { width }, oninput: (e) => { const v = +e.target.value; if (Number.isFinite(v)) s[key] = Math.max(min, Math.min(max, v)); } });
    const chk = (key) => h('input', { type: 'checkbox', checked: !!s[key], onchange: (e) => { s[key] = e.target.checked; } });
    const sel = (key, opts) => h('select', { onchange: (e) => { s[key] = e.target.value; } }, opts.map(([v, l]) => h('option', { value: v, selected: String(s[key]) === String(v) }, l)));
    const row = (label, ...ctl) => h('label', { class: 'row' }, h('span', {}, label), ...ctl);
    const sec = (title, ...kids) => h('div', { class: 'set-sec' }, h('h3', {}, title), ...kids);

    // storage
    const usage = h('span', { class: 'muted' }, '…');
    navigator.storage?.estimate?.().then((est) => { usage.textContent = `${(est.usage / 1048576).toFixed(0)} MB used of about ${(est.quota / 1073741824).toFixed(0)} GB available`; }).catch(() => { usage.textContent = ''; });
    const persisted = h('span', { class: 'muted' }, '');
    navigator.storage?.persisted?.().then((ok) => { persisted.textContent = ok ? '✓ Protected: the browser won’t clear your songs to free up space.' : 'Not protected yet: installing the app (Install app) lets Chrome keep your songs safe from automatic clean-up.'; });
    const nVersions = h('span', { class: 'muted' }, '');
    countAllVersions().then((n) => { nVersions.textContent = `${n} backup${n === 1 ? '' : 's'} kept on this computer.`; });

    // sync folder
    const syncBox = h('div', {});
    const drawSync = async () => {
      const st = await folderState();
      const fh = await folderHandle();
      syncBox.replaceChildren();
      if (!folderSupported()) { syncBox.append(h('p', { class: 'muted' }, 'This browser can’t use folders. Use Chrome or Edge on Windows, or Chrome on a Chromebook.')); return; }
      if (st === 'none') {
        syncBox.append(
          h('p', { class: 'muted' }, 'Pick a folder that your cloud drive keeps in step — on Windows, a folder inside Google Drive, OneDrive or Dropbox; on a Chromebook, a folder under Google Drive in the picker. Do the same on each computer, choosing the same folder, and your songs follow you.'),
          h('button', { class: 'btn primary', onclick: async () => {
            try { await pickFolder(); toast('Sync folder set — copying your songs there…'); await window.dawgHaus.syncNow(); } catch (e) { if (e.name !== 'AbortError') toast(`Couldn't use that folder: ${e.message}`); }
            drawSync(); updateSyncBadge();
          } }, 'Choose a sync & backup folder…'));
        return;
      }
      syncBox.append(
        h('p', {}, h('b', {}, `📁 ${fh.name}`), st === 'granted' ? h('span', { class: 'muted' }, ` — connected. This computer is called “${deviceName()}”.`) : h('span', { class: 'warn-text' }, ' — needs reconnecting (Chrome asks again after a restart).')),
        h('div', { class: 'pgroup wrap' },
          st === 'granted'
            ? h('button', { class: 'btn', onclick: async (e) => { e.target.textContent = 'Syncing…'; await window.dawgHaus.syncNow(); e.target.textContent = 'Sync now'; toast('Sync finished.'); } }, 'Sync now')
            : h('button', { class: 'btn primary', onclick: async () => { if (await reconnectFolder()) { await window.dawgHaus.syncNow(); } drawSync(); updateSyncBadge(); } }, 'Reconnect'),
          h('button', { class: 'btn', onclick: async () => { try { await pickFolder(); await window.dawgHaus.syncNow(); } catch { /* cancelled */ } drawSync(); updateSyncBadge(); } }, 'Change folder…'),
          h('button', { class: 'btn danger', onclick: async () => { await forgetFolder(); drawSync(); updateSyncBadge(); toast('Stopped syncing. The files in the folder are left as they are.'); } }, 'Stop syncing')));
    };
    drawSync();

    // license
    const licBox = h('div', {});
    const drawLic = async () => {
      const lic = await currentLicense();
      licBox.replaceChildren();
      if (lic) {
        licBox.append(h('p', {}, `✓ Registered to ${lic.name}${lic.email ? ` (${lic.email})` : ''} · ${lic.edition} edition · since ${lic.issued}${lic.expires ? ` · until ${lic.expires}` : ''}`),
          h('button', { class: 'btn', onclick: async () => { if (await confirmBox('Remove license key?', 'This computer will go back to being unregistered. Keep a copy of your key so you can enter it again.', 'Remove')) { removeKey(); drawLic(); } } }, 'Remove key from this computer'));
        return;
      }
      const inp = h('textarea', { rows: 3, placeholder: 'Paste your key here (it starts with DH1-)', style: { width: '100%', fontFamily: 'monospace', fontSize: '12px' }, onkeydown: (e) => e.stopPropagation() });
      const msg = h('div', { class: 'muted' }, LICENSE_MODE === 'required' ? (trialDaysLeft() > 0 ? `Free trial: ${trialDaysLeft()} of ${TRIAL_DAYS} days left.` : 'Your free trial has ended — exporting needs a key.') : 'Not registered.');
      licBox.append(msg, inp, h('button', { class: 'btn primary', onclick: async () => {
        const r = await registerKey(inp.value);
        if (r.ok) { toast(`Thanks, ${r.name}! DAWG HAUS is registered.`); drawLic(); } else { msg.textContent = r.why; msg.className = 'warn-text'; }
      } }, 'Register'));
    };
    drawLic();

    const body = h('div', { class: 'settings' },
      sec('New songs',
        row('Tempo', num('bpm', 20, 300, 1), h('span', {}, 'BPM')),
        row('Time signature', num('num', 1, 32, 1, '60px'), h('span', {}, '/'), sel('den', [1, 2, 4, 8, 16, 32].map((d) => [d, String(d)]))),
        row('Click', chk('metronome'), h('span', {}, 'on'), sel('clickSound', CLICK_SOUNDS)),
        row('Count-in', sel('countIn', [[0, 'Off'], [1, '1 bar'], [2, '2 bars']]))),
      sec('Playing and editing',
        row('Computer keyboard starts at', sel('octave', [2, 3, 4, 5].map((o) => [o, `C${o}`]))),
        row('Computer keyboard velocity', num('kbVelocity', 10, 127)),
        row('Pitch-bend range', sel('bendRange', [[1, '±1 semitone'], [2, '±2 semitones'], [3, '±3'], [5, '±5'], [7, '±7'], [12, '±12 (an octave)']])),
        row('Snap clips to', sel('snap', SNAP_OPTIONS.map((o) => [o.value, o.label]))),
        row('Zoom', sel('zoom', [[24, 'Far out'], [36, 'Out'], [48, 'Normal'], [72, 'In'], [96, 'Close in']]))),
      sec('Backups',
        row('Automatic backups', chk('autoBackup'), h('span', {}, 'keep earlier versions of each song')),
        row('Every', num('backupEveryMin', 2, 120), h('span', {}, 'minutes while you work')),
        row('Keep', num('backupsKept', 5, 200), h('span', {}, 'recent versions per song (plus one a day for 2 weeks)')),
        h('div', { class: 'pgroup wrap' },
          h('button', { class: 'btn', onclick: () => { setTimeout(() => versionsDialog(), 50); } }, `Earlier versions of “${store.project.name}”…`),
          h('button', { class: 'btn', onclick: () => exportAllSongs() }, 'Download all songs (.zip)')),
        h('p', {}, nVersions, ' ', usage), h('p', {}, persisted)),
      sec('Sync & backup folder', syncBox),
      sec('License', licBox),
      sec('Help',
        h('div', { class: 'pgroup wrap' },
          h('button', { class: 'btn', onclick: () => { setTimeout(() => startTour(), 80); } }, 'Take the tour again'),
          h('button', { class: 'btn', onclick: () => { setTimeout(showHelp, 80); } }, 'Help and shortcuts'),
          h('button', { class: 'btn', onclick: () => { Object.assign(s, { ...DEFAULTS, tourDone: true }); toast('Settings reset — click Save to keep them.'); } }, 'Reset settings to defaults'))));
    openModal({
      title: '⚙ Settings', body, width: '720px',
      buttons: [{ label: 'Cancel' }, {
        label: 'Save', kind: 'primary',
        onClick: () => {
          for (const k of ['octave', 'kbVelocity', 'bendRange', 'num', 'den', 'countIn', 'zoom']) s[k] = +s[k];
          if (/^\d+$/.test(String(s.snap))) s.snap = +s.snap;
          saveSettings(s);
          Object.assign(store.ui, { octave: s.octave, kbVelocity: s.kbVelocity, bendRange: s.bendRange, snap: s.snap });
          store.emit('ui');
          toast('Settings saved. Tempo, time signature and click settings apply to new songs.');
        },
      }],
    });
    if (focus === 'license') setTimeout(() => licBox.scrollIntoView({ block: 'center' }), 50);
  }

  async function exportAllSongs() {
    const items = await listProjects();
    if (!items.length) { toast('No songs saved yet.'); return; }
    toast(`Packing ${items.length} song${items.length === 1 ? '' : 's'}…`);
    const enc = new TextEncoder();
    const used = new Set();
    const files = [];
    for (const it of items) {
      const p = await loadProject(it.id);
      if (!p) continue;
      let nm = fileNameFor(p);
      while (used.has(nm)) nm = nm.replace(/\.dawghaus$/, ' +.dawghaus');
      used.add(nm);
      files.push({ name: nm, data: enc.encode(await projectFileText(p)) });
    }
    download(makeZip(files), `DAWG HAUS songs ${new Date().toISOString().slice(0, 10)}.zip`);
  }

  /** Sidechain "pumping": this track dips every time another track plays a note (kick only for drums). */
  function pumpDialog(trackId) {
    const t = store.project.tracks.find((x) => x.id === trackId);
    if (!t) return;
    const others = store.project.tracks.filter((x) => x.id !== trackId && x.type !== 'audio');
    if (!others.length) { toast('Add a drum or instrument track first — the pump follows its notes.'); return; }
    const d = { source: '', depth: 9, release: 0.22, trigger: 'kick', ...(t.duck || {}) };
    const drums = others.find((x) => x.type === 'drums');
    const srcSel = h('select', {},
      h('option', { value: '' }, '— off —'),
      ...others.map((x) => h('option', { value: x.id, selected: x.id === (d.source || (t.duck ? '' : drums?.id)) }, x.name)));
    const trigSel = h('select', {},
      h('option', { value: 'kick', selected: d.trigger !== 'all' }, 'Kick drum only (drum tracks)'),
      h('option', { value: 'all', selected: d.trigger === 'all' }, 'Every note'));
    const depthLab = h('span', {}, `${d.depth} dB`);
    const depth = h('input', { type: 'range', min: 2, max: 30, step: 1, value: d.depth, oninput: (e) => { depthLab.textContent = `${e.target.value} dB`; } });
    const relLab = h('span', {}, `${Math.round(d.release * 1000)} ms`);
    const rel = h('input', { type: 'range', min: 0.05, max: 0.8, step: 0.01, value: d.release, oninput: (e) => { relLab.textContent = `${Math.round(e.target.value * 1000)} ms`; } });
    openModal({
      title: `Sidechain pump — ${t.name}`,
      body: h('div', {},
        h('div', { class: 'hint' }, 'The classic EDM / pop "breathing" sound: this track ducks down each time the source hits, then swells back up. Great on pads, bass and chords, keyed from the kick.'),
        h('label', { class: 'row' }, h('span', {}, 'Duck when'), srcSel),
        h('label', { class: 'row' }, h('span', {}, 'Triggered by'), trigSel),
        h('label', { class: 'row' }, h('span', {}, 'How much'), depth, depthLab),
        h('label', { class: 'row' }, h('span', {}, 'Swell back'), rel, relLab),
        h('div', { class: 'hint' }, 'Longer "swell back" = a slower, more obvious pump. Around 200–300 ms at 120 BPM sounds classic.')),
      buttons: [
        { label: 'Cancel' },
        {
          label: 'Apply', kind: 'primary',
          onClick: () => {
            store.mutate((p) => {
              const x = p.tracks.find((y) => y.id === trackId);
              if (!srcSel.value) delete x.duck;
              else x.duck = { source: srcSel.value, depth: +depth.value, release: +rel.value, trigger: trigSel.value };
            });
            if (srcSel.value) toast(`${t.name} now pumps with ${store.project.tracks.find((y) => y.id === srcSel.value)?.name}. Press play to hear it.`);
          },
        },
      ],
    });
  }

  function clipGainDialog(f) {
    const c = f.clip;
    const val = (k, d) => (c[k] ?? d);
    const row = (label, k, min, max, step, unit) => {
      const out = h('span', { class: 'pval' }, `${val(k, 0)} ${unit}`);
      const r = h('input', { type: 'range', min, max, step, value: val(k, 0), oninput: (e) => { out.textContent = `${e.target.value} ${unit}`; } });
      r.dataset.key = k;
      return h('div', { class: 'prow' }, h('span', { class: 'plabel' }, label), r, out);
    };
    const body = h('div', {}, row('Volume', 'gain', -36, 18, 0.5, 'dB'), row('Fade in', 'fadeIn', 0, Math.min(20, clipSecs(c)), 0.01, 's'), row('Fade out', 'fadeOut', 0, Math.min(20, clipSecs(c)), 0.01, 's'),
      h('div', { class: 'muted', style: { marginTop: '6px' } }, 'You can also drag the white corners and the dB label on the clip itself.'));
    openModal({
      title: 'Clip volume and fades', width: '460px', body,
      buttons: [{ label: 'Cancel' }, { label: 'Apply', kind: 'primary', onClick: () => store.mutate(() => { const g = store.findClip(c.id); if (!g) return; for (const r of body.querySelectorAll('input[type=range]')) g.clip[r.dataset.key] = +r.value; }) }],
    });
  }

  async function analyzeDialog(track, clips) {
    engine.ensureContext();
    clips = clips.length ? clips : track.clips;
    const out = h('div', { class: 'analyze' }, h('div', { class: 'muted' }, 'Listening…'));
    openModal({ title: `Tempo & key — ${track.name}`, width: '480px', body: out, buttons: [{ label: 'Close', kind: 'primary' }] });
    await new Promise((r) => setTimeout(r, 30));
    let tempo = null; let key = null; let what = '';
    if (track.type === 'audio') {
      // analyze the longest recording in the selection
      const c = [...clips].filter((x) => x.audioId).sort((a, b) => b.length - a.length)[0];
      if (!c) { out.innerHTML = 'There is no recording to analyze.'; return; }
      const buf = engine.audioBuffers.get(c.audioId) || await engine.loadAudioBuffer(c.audioId);
      if (!buf) { out.innerHTML = 'That recording could not be loaded.'; return; }
      const [a, b] = clipAudioRange(c);
      ({ tempo, key } = analyzeAudio(buf, a, b));
      what = `${c.name || 'the recording'} (${(b - a).toFixed(1)} s)`;
    } else {
      const notes = clips.flatMap((c) => c.notes || []);
      if (track.type !== 'drums') key = keyFromNotes(notes);
      what = `${notes.length} note${notes.length === 1 ? '' : 's'}`;
    }
    out.innerHTML = '';
    out.append(h('div', { class: 'muted' }, `Analyzed ${what}.`));
    if (tempo) {
      const conf = tempo.confidence > 0.35 ? 'clear beat' : tempo.confidence > 0.15 ? 'fairly sure' : 'unsure — check by ear';
      out.append(h('div', { class: 'an-row' }, h('span', {}, 'Tempo'), h('b', {}, `${tempo.bpm} BPM`), h('small', { class: 'muted' }, `${conf} · could also be ${tempo.half} or ${tempo.double}`)),
        h('div', { class: 'pgroup wrap' },
          ...[tempo.bpm, tempo.half, tempo.double].map((v) => h('button', { class: 'pbtn', onclick: () => { setTempo(v); renderAll(); } }, `Set song to ${v}`))));
    } else if (track.type === 'audio') out.append(h('div', { class: 'an-row' }, h('span', {}, 'Tempo'), h('b', {}, 'no steady beat found')));
    else out.append(h('div', { class: 'an-row' }, h('span', {}, 'Tempo'), h('small', { class: 'muted' }, 'MIDI clips always follow the song tempo')));
    if (key) {
      const sure = key.score - key.runnerUp.score > 0.08 ? '' : ` · or ${keyName(key.runnerUp)}`;
      out.append(h('div', { class: 'an-row' }, h('span', {}, 'Key'), h('b', {}, keyName(key)), h('small', { class: 'muted' }, sure)),
        h('div', { class: 'pgroup wrap' },
          h('button', { class: 'pbtn', onclick: () => { store.mutate((p) => { p.key = { tonic: key.tonic, mode: key.mode }; }); toast(`Song key set to ${keyName(key)} (used by the Chords tab).`); } }, `Set song key to ${keyName(key)}`),
          key.runnerUp ? h('button', { class: 'pbtn', onclick: () => { store.mutate((p) => { p.key = { tonic: key.runnerUp.tonic, mode: key.runnerUp.mode }; }); toast(`Song key set to ${keyName(key.runnerUp)}.`); } }, `Use ${keyName(key.runnerUp)}`) : null));
    } else if (track.type === 'drums') out.append(h('div', { class: 'an-row' }, h('span', {}, 'Key'), h('small', { class: 'muted' }, 'drums have no key')));
    else out.append(h('div', { class: 'an-row' }, h('span', {}, 'Key'), h('b', {}, 'not enough notes')));
  }

  /** Right-click → Make MIDI: find the hits in recorded drums and build a drum-machine track from them. */
  async function drumsToMidiDialog(track, clips) {
    engine.ensureContext();
    clips = clips.filter((c) => c.audioId);
    if (!clips.length) { toast('There is no recording on that track.'); return; }
    const bufs = new Map();
    for (const c of clips) bufs.set(c.audioId, engine.audioBuffers.get(c.audioId) || await engine.loadAudioBuffer(c.audioId));
    const sens = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 0.5 });
    const kitSel = h('select', {}, KITS.map((k) => h('option', { value: k.id, selected: k.id === 'acoustic' }, k.name)));
    const qSel = h('select', {}, [['off', 'Off — keep the feel'], ['16', '1/16 notes'], ['8', '1/8 notes'], ['16t', '1/16 triplets']].map(([v, l]) => h('option', { value: v, selected: v === '16' }, l)));
    const mute = h('input', { type: 'checkbox', checked: true });
    const info = h('div', { class: 'muted' });
    const tm = new TempoMap(store.project.tempos);
    let result = [];
    const run = () => {
      result = [];
      const counts = { 36: 0, 38: 0, 42: 0, 46: 0 };
      for (const c of clips) {
        const buf = bufs.get(c.audioId);
        if (!buf) continue;
        const [a, b] = clipAudioRange(c);
        const hits = detectDrumHits(buf, a, b, +sens.value);
        const startSec = tm.tickToSec(c.start);
        for (const hit of hits) counts[hit.pitch] = (counts[hit.pitch] || 0) + 1;
        result.push({ clip: c, hits, startSec });
      }
      const total = result.reduce((n, r) => n + r.hits.length, 0);
      info.textContent = total ? `Found ${total} hits: ${counts[36]} kick, ${counts[38]} snare, ${counts[42]} closed hat, ${counts[46]} open hat / cymbal.` : 'No hits found — try a higher sensitivity.';
    };
    sens.oninput = () => { clearTimeout(sens._t); sens._t = setTimeout(run, 120); };
    run();
    openModal({
      title: `Make MIDI from "${track.name}"`,
      width: '520px',
      body: h('div', { class: 'analyze' },
        h('div', { class: 'muted' }, 'DAWG HAUS listens for kicks, snares and hi-hats in the recording and writes them into a new drum track you can edit in the beat editor.'),
        h('label', { class: 'row' }, h('span', {}, 'Sensitivity'), sens),
        info,
        h('label', { class: 'row' }, h('span', {}, 'Drum kit'), kitSel),
        h('label', { class: 'row' }, h('span', {}, 'Snap hits to'), qSel),
        h('label', { class: 'row' }, mute, h('span', {}, 'Mute the recording afterwards'))),
      buttons: [
        { label: 'Cancel' },
        {
          label: 'Create drum track', kind: 'primary',
          onClick: () => {
            const grid = { off: 0, 16: PPQ / 4, 8: PPQ / 2, '16t': PPQ / 6 }[qSel.value];
            const t = newTrack('drums', kitSel.value);
            for (const { clip, hits, startSec } of result) {
              const L = clip.loop && clip.loop > 0 ? Math.min(clip.loop, clip.length) : clip.length;
              const notes = [];
              for (const hit of hits) {
                let tick = tm.secToTick(startSec + hit.time) - clip.start;
                if (grid) tick = Math.round(tick / grid) * grid;
                if (tick < 0 || tick >= L) continue;
                if (notes.some((n) => n.t === tick && n.p === hit.pitch)) continue;
                notes.push({ p: hit.pitch, t: Math.round(tick), d: PPQ / 8, v: hit.vel });
              }
              notes.sort((x, y) => x.t - y.t);
              const mc = newClip(clip.start, clip.length, notes);
              if (clip.loop && clip.loop < clip.length) mc.loop = clip.loop;
              mc.name = `${clip.name || 'Drums'} (MIDI)`;
              t.clips.push(mc);
            }
            store.mutate((p) => {
              const i = p.tracks.findIndex((x) => x.id === track.id);
              p.tracks.splice(i + 1, 0, t);
              if (mute.checked) p.tracks[i].mute = true;
            });
            store.setUI({ selectedTrackId: t.id, selectedClipId: t.clips[0]?.id || null });
            if (t.clips[0]) openClip(t.clips[0].id);
            toast(`Made "${store.track(t.id)?.name}" from the recording${mute.checked ? ' and muted the original' : ''}.`);
          },
        },
      ],
    });
  }

  function trackMenu(e, ids) {
    const tracks = store.project.tracks.filter((t) => ids.includes(t.id));
    const n = tracks.length;
    const canMerge = n >= 2 && new Set(tracks.map(family)).size === 1;
    popupMenu(e.clientX, e.clientY, [
      {
        label: n >= 2 ? `Merge ${n} tracks into one` : 'Merge tracks…',
        hint: n >= 2 ? (canMerge ? `→ ${tracks[0].name}` : 'audio + instruments can\u2019t mix') : 'Ctrl-click another track first',
        disabled: !canMerge, onClick: () => mergeTracks(ids),
      },
      '-',
      { label: n > 1 ? `Copy ${n} tracks` : 'Copy track', hint: 'Ctrl+C', onClick: () => { store.ui.focus = 'track'; copySelection(); } },
      { label: clipboard?.kind === 'tracks' ? `Paste ${clipboard.tracks.length > 1 ? `${clipboard.tracks.length} tracks` : 'track'}` : 'Paste track', hint: 'Ctrl+V', disabled: clipboard?.kind !== 'tracks', onClick: () => paste() },
      { label: n > 1 ? `Duplicate ${n} tracks` : 'Duplicate track', onClick: () => { store.ui.focus = 'track'; copySelection(); paste(); } },
      '-',
      { label: 'Sidechain pump…', hint: 'duck when the kick hits', onClick: () => pumpDialog(tracks[0].id) },
      { label: 'Find tempo & key…', hint: n > 1 ? 'first selected track' : '', disabled: !tracks[0]?.clips.length, onClick: () => analyzeDialog(tracks[0], tracks[0].clips) },
      ...(tracks[0]?.type === 'audio' ? [{ label: 'Make MIDI drum track…', hint: 'from the recorded drums', disabled: !tracks[0].clips.some((c) => c.audioId), onClick: () => drumsToMidiDialog(tracks[0], tracks[0].clips.filter((c) => c.audioId)) }] : []),
      '-',
      {
        label: n > 1 ? `Delete ${n} tracks` : 'Delete track',
        onClick: async () => {
          if (!(await confirmBox('Delete tracks?', `${tracks.map((t) => `"${t.name}"`).join(', ')} will be deleted. You can undo this.`, 'Delete', true))) return;
          store.mutate((p) => { p.tracks = p.tracks.filter((t) => !ids.includes(t.id)); });
          store.fixSelection();
          store.emit('project');
        },
      },
    ]);
  }

  function deleteClip() {
    const ids = store.clipSelection();
    if (!ids.length) return;
    store.mutate((p) => { for (const t of p.tracks) t.clips = t.clips.filter((c) => !ids.includes(c.id)); });
    store.ui.selectedClipId = null;
    store.ui.selectedClipIds = [];
  }

  function duplicateClip() {
    const items = store.clipSelection().map((id) => store.findClip(id)).filter(Boolean);
    if (!items.length) return;
    // a group is copied as a block, right after its last clip ends
    const first = Math.min(...items.map((f) => f.clip.start));
    const span = Math.max(...items.map((f) => f.clip.start + f.clip.length)) - first;
    const ids = [];
    store.mutate((p) => {
      for (const f of items) {
        const copy = { ...JSON.parse(JSON.stringify(f.clip)), id: newClip(0, 0).id, start: f.clip.start + span };
        p.tracks.find((t) => t.id === f.track.id).clips.push(copy);
        ids.push(copy.id);
      }
    });
    store.ui.selectedClipIds = ids;
    store.ui.selectedClipId = ids[0];
    timeline.updateSelection();
  }

  // ---------- animation loop: playhead, position display, meters ----------
  function frame() {
    const tick = engine.currentTick();
    if (punch && engine.playing && tick >= punch.end + 10) {
      if (engine.audioRec) engine.stopAudioRecording();
      else if (engine.recording) engine.stopRecording();
    }
    const p = store.project;
    const m = new MeterMap(p.meters);
    const tempo = new TempoMap(p.tempos);
    const bbt = m.tickToBBT(tick);
    const sub = Math.floor((bbt.tickInBeat / bbt.meter.beatTicks) * 1000);
    const left = engine.countInLeft();
    $('pos-bbt').textContent = left ? `Count ${left}` : `${bbt.bar + 1}.${bbt.beat + 1}.${String(sub).padStart(3, '0')}`;
    document.querySelector('.lcd').classList.toggle('counting', left > 0);
    $('pos-time').textContent = `${formatTime(tempo.tickToSec(tick))} · ${bbt.meter.num}/${bbt.meter.den}`;
    if (p.tempos.length > 1 && document.activeElement !== $('inp-bpm')) $('inp-bpm').value = tempo.bpmAt(tick).toFixed(1);
    if (engine.playing && (store.ui.showTempo || store.ui.showTuning || p.tracks.some((t) => t.showAuto))) timeline.drawLanes();
    const label = `${bbt.meter.num}/${bbt.meter.den}`;
    if (label !== lastMeterLabel) { $('btn-meter').textContent = label; lastMeterLabel = label; }
    timeline.updatePlayhead();
    if (engine.playing && dock.open && dock.tab === 'pianoroll') editor().draw();
    if (engine.ctx) {
      headers.updateMeters();
      if (instPanel.inputMeter?.isConnected) instPanel.inputMeter.style.width = `${Math.min(100, Math.sqrt(engine.inputPeak()) * 100)}%`;
      if (instPanel.chMeters?.[0]?.isConnected) {
        const pk = engine.channelPeaks();
        instPanel.chMeters.forEach((el, i) => { el.style.width = `${Math.min(100, Math.sqrt(pk[i]) * 100)}%`; });
      }
      if (dock.open && dock.tab === 'mixer') mixer.updateMeters();
    }
    requestAnimationFrame(frame);
  }

  // Audio can only start after a click/keypress — make the first one count.
  const unlock = () => { engine.ensureContext(); window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true); };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);

  // Save before the tab closes.
  window.addEventListener('beforeunload', () => { if (store.saveStatus !== 'saved') saveProject(store.project); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.saveNow(); });

  renderAll();
  renderStatus();
  renderSave();
  store.saveNow();
  requestAnimationFrame(frame);
  setupPWA();
  $('btn-settings').onclick = () => settingsDialog();
  $('btn-help').onclick = () => showHelp();
  // first time: the tour, then the Songs list. After that: straight to the Songs list.
  if (!settings.tourDone) {
    await startTour();
    saveSettings({ tourDone: true });
  }
  $('btn-projects').onclick();
  // keep songs safe: ask the browser not to clear our storage when space runs low
  navigator.storage?.persist?.().catch(() => {});
  // bring in songs from the sync folder, and again whenever the app comes back to the front
  let lastSync = 0;
  const quietSync = async () => {
    if (Date.now() - lastSync < 60000) return;
    lastSync = Date.now();
    if ((await folderState()) !== 'granted') { updateSyncBadge(); return; }
    try {
      const r = await syncFolder({ currentId: store.unsavedBlank ? null : store.project.id });
      if (r.reloadCurrent && !engine.playing) { const p = await loadProject(store.project.id); if (p) store.load(migrateProject(p)); toast('This song was updated from your other computer.'); }
      if (r.received || r.conflicts || r.deleted) toast(`Synced: ${[r.received && `${r.received} song${r.received === 1 ? '' : 's'} from your other computer`, r.conflicts && `${r.conflicts} changed on both (kept both copies)`, r.deleted && `${r.deleted} deleted`].filter(Boolean).join(', ')}.`, 6000);
    } catch (e) { console.warn(e); }
    updateSyncBadge();
  };
  window.dawgHaus.syncNow = async () => { lastSync = 0; await quietSync(); };
  setTimeout(quietSync, 1500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') quietSync(); else if (!store.unsavedBlank) store.saveNow().then(() => writeSongToFolder(store.project)); });
  if (await shouldNag()) toast(LICENSE_MODE === 'required' ? `DAWG HAUS free trial: ${trialDaysLeft()} day${trialDaysLeft() === 1 ? '' : 's'} left. Enter a license key in Settings (⚙).` : 'Enjoying DAWG HAUS? Register it in Settings (⚙) with your license key.', 8000);
}

function setupPWA() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      // look for a new version whenever the app comes back into view
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch((e) => console.warn('Service worker failed', e));
    // a new version took over: reload once so every file is the new one
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      window.dawgHaus?.store?.saveNow?.().finally(() => location.reload());
    });
  }
  let deferred = null;
  $('btn-about').onclick = aboutDialog;
  $('btn-tuner').onclick = () => openTuner(window.dawgHaus);
  $('btn-tuning').onclick = tuningDialog;
  const btn = $('btn-install');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  btn.onclick = async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    btn.hidden = true;
  };
  window.addEventListener('appinstalled', () => { btn.hidden = true; toast('DAWG HAUS is installed.'); });
}

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<div style="padding:40px;color:#fff;font-family:system-ui">DAWG HAUS failed to start: ${String(e.message || e)}</div>`;
});

export { PPQ };

// ---------- about & credits ----------
const APP_VERSION = '1.8.0'; // keep in step with VERSION in sw.js
async function aboutDialog() {
  let credits = '';
  try { credits = await (await fetch('samples/CREDITS.txt')).text(); } catch { credits = 'Credits file unavailable offline.'; }
  openModal({ title: `About DAWG HAUS · version ${APP_VERSION}`, width: '640px',
    body: h('pre', { class: 'credits' }, credits),
    buttons: [{ label: 'Close', kind: 'primary' }] });
}

// ---------- song tuning ----------
function tuningDialog() {
  const store = window.dawgHaus.store;
  const renderAll = window.dawgHaus.renderAll;
  const cur = store.project.tuning?.a4 || 440;
  const inp = h('input', { type: 'number', min: 415, max: 466, step: 0.1, value: cur, style: { width: '90px' } });
  const cents = h('span', { class: 'muted' });
  const showCents = () => { const v = +inp.value; cents.textContent = Number.isFinite(v) && v > 0 ? `${(1200 * Math.log2(v / 440)).toFixed(1)} cents from standard` : ''; };
  inp.oninput = showCents; showCents();
  const preset = (v, label) => h('button', { class: 'pbtn', onclick: () => { inp.value = v; showCents(); } }, label);
  const lane = h('input', { type: 'checkbox', checked: !!store.ui.showTuning });
  openModal({
    title: 'Song tuning',
    width: '520px',
    body: h('div', {},
      h('p', { class: 'muted' }, 'Moves the pitch of every instrument, sampler and synth in the song by a few Hz (recorded audio isn’t changed).'),
      h('label', { class: 'row' }, h('span', {}, 'A4 ='), inp, h('span', {}, 'Hz'), cents),
      h('div', { class: 'pgroup wrap', style: { margin: '10px 0' } }, preset(432, '432'), preset(436, '436'), preset(440, '440 standard'), preset(442, '442'), preset(444, '444')),
      h('label', { class: 'row' }, lane, h('span', {}, 'Show the Tuning lane, to change the tuning during the song (automation)'))),
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Apply', kind: 'primary',
        onClick: () => {
          const v = Math.min(466, Math.max(415, +inp.value || 440));
          store.mutate((p) => { p.tuning = { ...(p.tuning || {}), a4: Math.round(v * 10) / 10, points: p.tuning?.points || [] }; });
          store.ui.showTuning = lane.checked;
          renderAll();
        },
      },
    ],
  });
}
