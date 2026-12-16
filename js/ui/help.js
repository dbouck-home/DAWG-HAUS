// Help page (searchable), keyboard shortcuts, and the first-run tour.
import { h, openModal } from './dom.js';

export const SHORTCUTS = [
  ['Playing', [
    ['Space', 'Play / pause'],
    ['Home or Enter', 'Back to the start'],
    ['R', 'Record on the selected track'],
    ['A W S E D F T G Y H U J K', 'Play notes on the computer keyboard (white keys on the middle row)'],
    ['Z / X', 'Octave down / up'],
    ['C / V', 'Softer / harder (velocity)'],
    ['↑ / ↓', 'Pitch bend while playing (hold)'],
  ]],
  ['Editing', [
    ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo (or Ctrl+Y, the ⬅ ➡ buttons, or your mouse’s back/forward buttons)'],
    ['Ctrl+C / Ctrl+V', 'Copy / paste clips or tracks'],
    ['Ctrl+D', 'Duplicate the selected clip'],
    ['Ctrl+S', 'Split clips at the playhead'],
    ['Delete', 'Delete the selected clip'],
    ['Ctrl+Shift+click', 'Select several clips'],
    ['Double-click a clip', 'Open it in the piano roll or beat editor'],
    ['Right-click', 'Options for a clip, track, note or section'],
  ]],
  ['Piano roll', [
    ['Double-click', 'Add a note (or a chord, with Add → Chords)'],
    ['Drag', 'Move notes · drag the right edge to change length'],
    ['Ctrl+A', 'Select all notes'],
    ['↑ / ↓', 'Move selected notes up / down a semitone (Shift: an octave)'],
    ['Q', 'Quantize'],
    ['Right-click a note', 'Bend it, or delete it'],
  ]],
  ['App', [
    ['?', 'This help page'],
    ['Esc', 'Close a window'],
  ]],
];

export const TOPICS = [
  ['Getting started', [
    'Click Songs to open a song, start a new one, or bring in a backup or MIDI file. Songs save automatically as you work.',
    'Click + Add Track and pick an instrument, a drum kit, an audio track (for a mic or guitar) or a sampler. Each instrument has a ▶ button so you can hear it first.',
    'Double-click on a track lane to make a clip, then double-click the clip to write notes in the piano roll (or the beat editor for drums).',
    'Panels (bottom right) opens the piano roll, instrument, effects, mixer, keyboard and chords tabs.',
  ]],
  ['Recording', [
    'Select a track and press ● (or R). Instrument tracks record from a MIDI keyboard or the computer keyboard; audio tracks record from your mic or audio interface.',
    'Arm several audio tracks (the ● on each header) to record them all at once.',
    'Count-in gives you 1 or 2 bars of click before recording starts.',
    'Punch-in: set the bars with the loop strip at the top of the ruler, turn on Punch, then press ●. Only those bars are replaced.',
    'Every pass over the same spot is kept as a take — right-click the clip to pick another take.',
    'If nothing records, check the input in the Instrument tab (Find my instrument) and that the browser is allowed to use the microphone.',
  ]],
  ['Editing recordings', [
    'Drag the little squares at a clip’s top corners for fade in / fade out, and the line in the middle for its volume.',
    'Right-click an audio clip: Reverse, Normalize, Strip silence, Fit to song tempo, Change pitch, Clip volume and fades, Turn melody into MIDI notes, Restore original.',
  ]],
  ['Writing music', [
    'Piano roll: Key shades the notes in the song’s key; Snap to key stops wrong notes; Add → Chords places whole chords.',
    'Tools ▾ in the piano roll: Humanize, Arpeggiate chords, Strum, Legato, Fit notes to key. Quantize lines notes up to the grid.',
    'Beat editor: Beat library… has beats by style; Swing gives a shuffle feel.',
    'The Chords tab plays chords in the song’s key on the number keys and can write them into a clip.',
  ]],
  ['Song structure', [
    'Drag across the section strip (under the loop strip) to mark Intro, Verse, Chorus…',
    'Click a section to repeat it, copy or move it to another bar, insert empty bars, loop it or delete it — on every track at once.',
  ]],
  ['Mixing and effects', [
    'Effects tab: add effects to the selected track, a bus or the master. Drag the order, switch them on/off, and automate their knobs (A on the track header).',
    'Mixer: Rev and Del send a track to the shared reverb and delay. Pump… makes a track duck each time the kick hits.',
    'Master strip: Loudness pushes the whole mix louder without clipping; the LUFS readout shows how loud it is (streaming sites play songs at about −14).',
    'Lo-Fi / Vinyl effect: worn-record sound with crackle, pops and scratches.',
  ]],
  ['Exporting and files', [
    'Export: WAV or MP3 of the whole song or the loop, with a loudness target; tick Stems for one file per track in a .zip; or a MIDI file for other apps.',
    'Songs → Back up to file saves a .dawghaus file (with your recordings) that you can open on another computer.',
    'MIDI files: drag a .mid onto the window, or Songs → Open MIDI file…',
  ]],
  ['Backups and sync', [
    'Automatic backups: DAWG HAUS keeps earlier versions of each song on this computer. Settings → Backups → Earlier versions of this song… to go back.',
    'Sync & backup folder: in Settings, pick a folder inside Google Drive, OneDrive or Dropbox. Every song is copied there, and songs saved there by your other computers appear in your Songs list. Use the same folder on your Windows PC and your Chromebook.',
    'Chromebook: choose a folder under Google Drive in the folder picker. Windows: use Google Drive for desktop, OneDrive or Dropbox so the folder is synced.',
    'If a song was changed on both computers before they synced, both versions are kept.',
  ]],
  ['Installing and updates', [
    'Click Install app in the top bar (or the install icon in Chrome’s address bar) to give DAWG HAUS its own window and icon. It works offline once installed.',
    'Updates arrive by themselves; the version number is in ⓘ.',
  ]],
];

export function openHelp({ version, onTour, onSettings } = {}) {
  const body = h('div', { class: 'help' });
  const search = h('input', { type: 'search', class: 'pick-search', placeholder: 'Search help… (e.g. record, export, sync, chords)' });
  const sections = [];
  const topicEls = TOPICS.map(([title, items]) => {
    const el = h('div', { class: 'help-sec' }, h('h3', {}, title), h('ul', {}, items.map((t) => h('li', {}, t))));
    sections.push({ el, text: `${title} ${items.join(' ')}`.toLowerCase() });
    return el;
  });
  const keys = h('div', { class: 'help-sec' }, h('h3', {}, 'Keyboard shortcuts'),
    ...SHORTCUTS.map(([group, rows]) => h('div', { class: 'kgroup' }, h('h4', {}, group),
      h('table', { class: 'keys' }, rows.map(([k, what]) => h('tr', {}, h('td', {}, k.split(' or ').flatMap((part, i) => [i ? ' or ' : '', ...part.split(' / ').flatMap((p2, j) => [j ? ' / ' : '', h('kbd', {}, p2)])])), h('td', {}, what)))))));
  sections.push({ el: keys, text: SHORTCUTS.flatMap(([g, r]) => [g, ...r.flat()]).join(' ').toLowerCase() });
  const none = h('p', { class: 'muted', style: { display: 'none' } }, 'Nothing matches — try another word.');
  search.oninput = () => {
    const w = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const s of sections) { const ok = w.every((x) => s.text.includes(x)); s.el.style.display = ok ? '' : 'none'; if (ok) shown++; }
    none.style.display = shown ? 'none' : '';
  };
  search.onkeydown = (e) => e.stopPropagation();
  body.append(h('div', { class: 'pick-search-wrap' }, search), ...topicEls, keys, none);
  openModal({
    title: `Help${version ? ` · DAWG HAUS ${version}` : ''}`,
    body, width: '760px',
    buttons: [
      ...(onTour ? [{ label: 'Take the tour', left: true, onClick: () => { setTimeout(onTour, 50); } }] : []),
      ...(onSettings ? [{ label: 'Settings…', onClick: () => { setTimeout(onSettings, 50); } }] : []),
      { label: 'Close', kind: 'primary' },
    ],
  });
}

// ---------- guided tour ----------
export const TOUR = [
  { title: 'Welcome to DAWG HAUS 🐕', text: 'A quick tour of where everything is — about a minute. You can take it again any time from Help (?).' },
  { el: '#btn-projects', title: 'Songs', text: 'Open a song, start a new one, give it album art, or bring in a backup or MIDI file. Everything saves automatically.' },
  { el: '#btn-add-track', title: 'Add a track', text: 'Pick an instrument, drum kit, audio track (mic or guitar) or sampler. Every sound has a ▶ so you can hear it first. Search finds things fast.' },
  { el: '#lanes', title: 'Your song', text: 'Double-click a lane to make a clip, then double-click the clip to write notes. Drag clips to move them, drag their right edge to resize, right-click for more.' },
  { el: '#ruler', title: 'Loop, sections and bars', text: 'Top strip: drag to set a loop (also used for punch-in). Middle strip: drag to label Intro / Verse / Chorus. Bottom: click to move the playhead.' },
  { el: '#btn-play', title: 'Play and record', text: 'Space plays and pauses; ● (or R) records on the selected track. Count-in, Punch, loop and the click are right next to it.' },
  { el: '#btn-panels', title: 'Panels', text: 'Piano roll, instrument settings, effects, the mixer, an on-screen keyboard and a chord pad live down here.' },
  { el: '#btn-export', title: 'Export', text: 'Make a WAV or MP3 at streaming loudness, separate stems, or a MIDI file.' },
  { el: '#btn-settings', title: 'Settings and backups', text: 'Defaults for new songs, automatic backups, and a sync folder (in Google Drive or OneDrive) to keep your Windows PC and Chromebook in step.' },
  { el: '#btn-help', title: 'Help', text: 'Everything here, plus every keyboard shortcut. Press ? any time. Have fun!' },
];

/** Spotlight each step's element with a little card. Resolves when finished or skipped. */
export function startTour(steps = TOUR) {
  return new Promise((done) => {
    let i = 0;
    const shade = h('div', { class: 'tour-shade' });
    const ring = h('div', { class: 'tour-ring' });
    const card = h('div', { class: 'tour-card' });
    document.body.append(shade, ring, card);
    const finish = () => { shade.remove(); ring.remove(); card.remove(); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', show); done(); };
    const key = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
    };
    const next = () => { if (i >= steps.length - 1) finish(); else { i++; show(); } };
    const prev = () => { if (i > 0) { i--; show(); } };
    function show() {
      const s = steps[i];
      const target = s.el ? document.querySelector(s.el) : null;
      const r = target && target.getBoundingClientRect();
      const visible = r && r.width > 0 && r.height > 0;
      card.replaceChildren(
        h('div', { class: 'tour-step' }, `${i + 1} of ${steps.length}`),
        h('h3', {}, s.title), h('p', {}, s.text),
        h('div', { class: 'tour-btns' },
          h('button', { class: 'btn', onclick: finish }, 'Skip'),
          h('span', { style: { flex: 1 } }),
          i ? h('button', { class: 'btn', onclick: prev }, 'Back') : null,
          h('button', { class: 'btn primary', onclick: next }, i === steps.length - 1 ? 'Done' : 'Next')));
      if (visible) {
        const pad = 6;
        // keep big areas (like the song lanes) to a sensible spotlight
        const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
        const height = Math.min(r.height + pad * 2, window.innerHeight - top - 8), width = Math.min(r.width + pad * 2, window.innerWidth - left - 8);
        Object.assign(ring.style, { display: '', top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });
        shade.style.display = 'none';
        const cw = 340, ch = card.offsetHeight || 180;
        let cy = top + height + 12;
        if (cy + ch > window.innerHeight - 8) cy = Math.max(8, top - ch - 12);
        if (height > window.innerHeight * 0.5) cy = top + 30;
        const cx = Math.min(window.innerWidth - cw - 12, Math.max(12, left + width / 2 - cw / 2));
        Object.assign(card.style, { top: `${cy}px`, left: `${cx}px`, transform: '' });
      } else {
        ring.style.display = 'none';
        shade.style.display = '';
        Object.assign(card.style, { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' });
      }
      card.querySelector('.btn.primary').focus();
    }
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', show);
    show();
  });
}
