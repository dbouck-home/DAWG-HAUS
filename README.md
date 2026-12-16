# DAWG HAUS — Phase 7

A browser-based digital audio workstation (PWA) for Windows 11 and Chromebooks.
Plain HTML/CSS/JavaScript with no build step: upload the folder to any static host and it runs.

## Put it online (GitHub Pages, free)

1. Create a new repository on GitHub (for example `bendawmin`).
2. Upload everything in this folder to the repository's main branch (on the GitHub website: **Add file → Upload files**, then drag the contents in).
3. Go to **Settings → Pages**, set **Source** to *Deploy from a branch*, pick `main` and `/ (root)`, then click **Save**.
4. After a minute, the app is at `https://<your-username>.github.io/bendawmin/`.
5. Open that link in Chrome on the Chromebook or Windows PC and click **Install app** (in the top bar, or the install icon in the address bar).

Netlify Drop (app.netlify.com/drop) also works: drag the folder onto the page.

To try it on your own PC first, run `python -m http.server 8000` in this folder and open `http://localhost:8000`.
Opening `index.html` directly from disk will **not** work, because browsers block app modules on `file://`.

## Updating

Upload the changed files, then raise `VERSION` in `sw.js` (for example `dawghaus-v0.2.1`).
Installed copies pick up the update the next time they're opened.

## New in 0.8

- Public-domain sounds: every recorded instrument is CC0 (VSCO 2 CE and VCSL), so the app can be sold. See ⓘ for credits. New: Harpsichord, Harmonica, Oboe, String Section, Pizzicato Strings, Marimba, Vibraphone, Acoustic Kit
- ▶ next to every instrument and drum kit (Add Track and the Instrument tab) plays a short phrase or beat
- ⬅ back arrow (and your mouse's back button) undoes the last change; the mouse's forward button redoes
- Tempo automation: double-click a tempo point (or right-click → Type BPM) to type an exact BPM; typing in the BPM box changes the tempo point at the playhead
- Tap tempo button next to BPM
- Metronome sounds: Beep, Woodblock, Sticks, Cowbell, Hi-hat, Kick + hat, Soft
- Select clips on different tracks with Ctrl+Shift-click (or Ctrl-click); drag, delete, copy/paste (Ctrl+C/V), duplicate (Ctrl+D) and split (Ctrl+S) work on the whole group
- Audio track types: Vocals, Guitar, Bass, Drum Recording, Audio (other); change it in the Instrument tab
- Sampler shows the recording's pitch (note, cents and Hz); Detect pitch also fine-tunes in cents
- New songs start empty (no automatic Grand Piano track)
- Pitch-bend wheel beside the on-screen keyboard (±1, 2, 7 or 12 semitones; springs back); MIDI keyboards' pitch wheels work too
- Song tuning: the A4 button sets the pitch of every instrument (e.g. 432 or 442 Hz); tick "Show the Tuning lane" to automate it
- 𝄞 Tuner: a chromatic tuner on the audio input (uses the selected audio track's input/channel)
- Songs: folders (📁 on a song, + Folder, filter chips) and album covers (click the square next to a song)
- Chords tab: omnichord-style chord buttons in the song's key (keys 1–7, Shift = 7th), all major/minor/7th chords, Hold/Latch/Strum modes, and a strum plate to sweep with the mouse
- Right-click a clip or a track → Find tempo & key: detects BPM (recordings) and key (recordings and MIDI), with buttons to apply them to the song
- Dialogs inside dialogs: Enter/Escape now only affect the top one
- Two samplers in + Add Track: Sample Keyboard (one sound across the keys) and Sample Drum Machine (16 pads: ● record or 📁 load a sound per pad, or "Record & chop into pads" / "Chop a file into pads" to split one recording at each hit; then build a beat in the beat editor)
- Multitrack recording: press ● on several audio track headers to arm them, give each its own input / channel in the Instrument tab, then press R — they all record at once
- Right-click a recorded drum take (or its track) → Make MIDI drum track: finds the kicks, snares and hi-hats, snaps them to the grid if you like, and writes a new drum-machine track (and mutes the original)

## New in 0.8.4

- Pitch bend: hold ↑ / ↓ to push the wheel (with notes selected in the piano roll, the arrows still move notes); a wheel now sits beside the piano roll's keys; bends recorded while recording MIDI go into a Pitch bend automation lane you can edit or draw
- Saw synths: Saw Synth (supersaw), Saw Lead, Saw Bass, Saw Pad
- Electric Bass is now a real recorded Squier Jazz bass (Karoryfer Growlybass, CC0)
- Export: warns about muted/soloed tracks (with "include them anyway"), waits for every instrument and drum-pad sound, reports any that couldn't load, and can save a MIDI file (.mid)
- Recording: the selected audio track always records (even with other tracks armed); Inputs 1 + 2 is now a true mix (so an instrument on input 2 is recorded and monitored); Input 1 / Input 2 meters and "Find my instrument"; a warning if a take comes in silent or Chrome swapped the device

## New in 0.8.5

- New cowbell sound (two-stage "clank + ring" with a stick click), and every drum kit now has a cowbell (909, Boom Bap, Lo-Fi and Studio got one)
- ➡ forward arrow next to ⬅ redoes what you undid
- ↑ / ↓ bend on the Keyboard tab even right after using a drop-down (drop-downs now hand the keyboard back after you pick something)

## New in 0.8.6

- "Side Stick" is now "Cross Stick" and sounds like one: the Acoustic Kit layers a real rim click over a quiet snare, and the Studio Kit a new synthesized one (woody stick/shell knock + rim ring)

## New in 0.8.9

- The app opens on the Songs list instead of loading a song (the demo is still one click away there); the empty start-up song isn't saved unless you use it
- Updates bypass the browser cache and reload the app automatically; the version is shown in ⓘ About

## New in 0.9.0

- 25 new sounds. Pianos: Electric Piano (Rhodes), Electric Piano (Wurli), 80s FM Bell Piano, Honky-Tonk, Dark Upright, Lo-Fi, Toy Piano. Classic analog: Fat Analog Bass, Analog Lead, Chorus Pad (Juno-style), Poly Brass (Prophet-style). Hip-hop & trap: 808 Bass (glide), Reese Bass, Plucky Bell Lead. EDM & pop: Big Supersaw, EDM Pluck, Wobble Bass, Arp Synth. Retro: Chiptune Square / Pulse / Triangle Bass / Noise Hit, Synthwave Pad, Synthwave Bass. Plus Fusion Vamp Lead (a Moog-style jazz-fusion solo lead that comes with its own delay and reverb)
- The synth engine gained FM (electric pianos and bells), tremolo, vibrato, pitch envelopes, pulse and noise waves, filter wobble, key tracking and drive; the sampler gained honky-tonk detune and tape wobble

## New in 0.9.2

- Lo-Fi Piano rebuilt: felt-muted tone, tape wow and flutter, notes a few cents out of tune, vinyl crackle and hiss, 10-bit grit, tape saturation and a boxy, band-limited sound

## New in 0.9.3

- New Effects category with two sound-effect keyboards (each key a different effect; higher octaves faster/brighter, lower slower/darker):
  - Whoosh Effects: swoosh, long swoosh, riser, downlifter, reverse cymbal, wind gust, fly-by, whip, sub drop, impact boom, laser zap, airy whoosh
  - Rain Effects (keeps going while held): light drizzle, steady rain, heavy downpour, rain on a roof, rain on a window, distant thunder, thunder crack, dripping, puddle drops, storm with wind, rain on a tin roof, soft rain bed

## New in 0.9.4

- Chords tab: a second row with the key's seventh chords (e.g. in C: Cmaj7, Dm7, Em7, Fmaj7, G7, Am7, Bm7♭5) on Shift+1–7; "7ths on 1–7" swaps them so the number keys play 7ths; "All chords" adds Maj7 and Min7 rows

## New in 0.9.5

- DJ Scratch Effects keyboard (Effects category): record scratch (stop!), baby scratch, forward scratch, chirp, transformer, scribble, tear, crab, long drag, record stop, rewind (spin-back), vinyl brake — all rendered from a virtual turntable

## New in 0.9.6

- "Brass Synth Hit" is now "80s Brass & String Hit" (string-led, marcato): string section in two octaves, cellos and pizzicato over trumpet, trombone and horn recordings stacked in octaves with a bright snap (no low boom), cut short on every note and run through 8-bit vintage-sampler grit. Settings: Hit length, Brightness, Vintage grit

## New in 0.9.9

- Search boxes in the Instrument tab (instruments and drum kits) and in + Add Track — type a few words (e.g. "bass synth", "piano", "rain"); Enter picks the first match
- ▶ previews now play a part that fits each instrument in its own register: bass lines for basses, single-note melodies for horns, winds, solo strings and leads, held chords for pads and string sections, arpeggios and chords for keys, plucked patterns for guitars/harp/mallets, fast arpeggios for chiptune

## New in 1.0.0

- The ▶ button turns into ⏸ while the song plays (pausing keeps your place)
- Pitch bends live on the notes: bending while you record MIDI bends that note, and the piano roll draws it slanting up or down. Right-click a note for Bend up a whole/half step, Bend down, Scoop up into the note, Fall off, Bend up and back, Custom bend…, or Remove bend
- Lo-Fi Effects keyboard: vinyl crackle, tape hiss, light rain, rain on a window (these four keep going while held), record scratch, vinyl brake, tape stop, rewind, cassette click, needle drop, distant thunder, radio static

## New in 1.8.0 — futuristic look
- New theme across the whole app: deep space-blue backgrounds, glass panels, neon Carolina-blue glows and a slow light sweeping along the top bar.
- Orbitron for the logo, position display, BPM, tabs and window titles; Exo 2 for everything else. Both fonts are bundled, so they work offline, and both are free under the SIL Open Font License.
- Glowing play, record and playhead; angled transport buttons; glossy clips; neon level meters; restyled mixer, menus, windows and scrollbars. The editor grids are tinted blue to match.

## New in 1.7.0 — animated effects
- **＋ Add effect** opens a gallery. Each effect is a card with a moving neon picture of what it does, a style tag (Voice, Tone, Dynamics, Grit, Space, Motion) and a one-line description.
- Each effect in the chain has a live animated screen that follows its knobs and moves with the music while it plays. For example, Delay shows bouncing echoes, Reverb shows rings spreading through a room, and Lo-Fi / Vinyl shows a spinning record with dust and pops. A bypassed effect's screen goes grey.

## New in 1.6.1
- Lo-Fi / Vinyl: removed the hiss and swishy scratch noise (it sounded like breathing). Crackle is now just dust ticks, and scratches are quick runs of clicks.

## New in 1.6.0 — settings, help, backups and sync
- **⚙ Settings:**
  - Defaults for new songs: tempo, time signature, click and count-in.
  - Playing options: keyboard octave and velocity, pitch-bend range, snap and zoom.
  - Backups, sync folder and license key.
- **? Help:** a searchable guide plus every keyboard shortcut. Press **?** any time.
- **First-run tour:** a one-minute walk through the screen. You can take it again from Help or Settings.
- **Automatic backups:** earlier versions of each song are kept while you work (every 10 minutes by default, plus one a day for two weeks). To go back, open **Settings → Earlier versions of "song"…** and choose **Open as a copy** or **Replace**. There is also **Download all songs (.zip)**.
- **Sync & backup folder:**
  - Pick a folder inside Google Drive, OneDrive or Dropbox (on a Chromebook, a folder under Google Drive), and do the same on each computer.
  - Every song is copied there, and songs saved by your other computers show up in your Songs list.
  - If a song changed on both computers, both versions are kept. Deleted songs go to a "Deleted songs" subfolder.
  - The top bar shows ⟳ Synced, or ⟳ Reconnect after Chrome restarts.
- **License keys:** keys are checked in the app with a digital signature, so no server is needed. Nothing is locked yet (`LICENSE_MODE = 'off'` in `js/license.js`). Change it to `'nag'` or `'required'` (a 14-day trial, then exporting needs a key) when you're ready to sell.

## New in 1.5.1
- **Lo-Fi / Vinyl effect** (Effects → + Add effect). It makes any track, bus or the master sound like a worn record:
  - **Age:** narrower, duller and more saturated sound
  - **Bit depth**
  - **Wow & flutter:** pitch wobble
  - **Crackle**, and **Pops & scratches**
  - **Width:** stereo, narrow or mono
  - **Mix**

  Turning it on doesn't change the volume. The crackle only plays while sound is coming in and fades out about a second after the music stops.

## New in 1.5.0 — files in and out
- **Import MIDI files.** You can import a .mid file three ways: **Add Track → MIDI file**, **Songs → Open MIDI file…**, or drag it onto the window.
  - Every part becomes its own track with the closest instrument; channel 10 becomes a drum track.
  - As a new song, it also brings in the tempo changes, time signatures and key.
  - Into the current song, it lands at the playhead's bar.
- **Melody → MIDI.** Right-click a recording → **Turn melody into MIDI notes…**. Sing, hum, whistle, or play a bass line or solo, and get a new instrument track with the notes. You can choose:
  - the instrument (or let it pick a bass sound for low lines)
  - grid snapping
  - snap to key
  - the shortest note to keep

  It works on one note at a time, not chords.
- **Fixed:** MIDI export now tells other apps which instrument each track uses (it always said piano before).

## New in 1.4.0 — song structure
- **Sections.** A new strip under the loop strip. Drag across it to mark a part, then pick a name: Intro, Verse, Pre-Chorus, Chorus, Bridge, Solo, Drop, Outro… Repeats are numbered (Verse 2) and each kind has its own color. Drag a section's edge to resize it.
- **Click a section** to work on the whole song at once (every track, plus automation and tempo):
  - Play from here, or Loop this section
  - **Repeat it right after**
  - Copy to the end of the song, Copy to bar…, or **Move to bar…** (the rest of the song shifts to make room)
  - Insert empty bars before
  - Rename, or remove the label only
  - **Delete it and its music** (closes the gap)
- **Punch-in recording.** Set the bars with the loop strip, turn on **Punch**, then press ●. Playback starts a bar early; only the punch bars are recorded and the rest is left alone. Recording stops by itself at the end of the punch. Audio takes get tiny fades at the edges so there are no clicks. MIDI notes inside the bars are replaced.

## New in 1.3.0 — writing faster
- **Key highlighting.** The piano roll shades the rows in the song's key (dots on the keys; the home note is brighter). Set the key in the Chords tab or with Find tempo & key.
- **Snap to key.** Turn it on and new or dragged notes only land on notes in the key.
- **Add chords with one click.** Use **Add → Chords / 7th chords / add9 / Power chords / Octaves**, then double-click to place a whole chord built from the key.
- **Tools ▾** works on the selected notes (or all):
  - **Humanize** (small timing and velocity drift)
  - **Arpeggiate chords** (up, down, up-and-down, random, speed, 1–3 octaves, note length)
  - **Strum down/up**
  - **Legato**
  - **Fit notes to key**
- **Beat library by style.** In the beat editor, **Beat library…** has 32 beats grouped by style: hip-hop (boom bap, dusty, lo-fi), trap and drill, pop/rock, funk and soul, gospel shuffle and 6/8, dance and Latin/world. They include ghost notes, 2-bar patterns, triplet shuffles and swing.

## New in 1.2.0 — mixing tools
- **Shared Reverb and Delay buses.** Every song has a Reverb bus and a Delay bus. In the Mixer, each track has **Rev** and **Del** send sliders: turn them up to put that track in the shared space. Edit the bus effects with the bus's **FX…** button (or the bus tabs in Effects).
- **Sidechain pump.** Mixer → **Pump…** (or right-click a track → Sidechain pump…). Pick the track to follow (usually the drums: kick only), how deep, and how fast it swells back.
- **Loudness.** The Master strip has a **Loudness** push (drives the mix into the limiter without clipping) and a live **LUFS** meter. Streaming sites play songs at about −14 LUFS.
- **Export loudness targets:** Normalize, −14 LUFS (streaming), −11, −9 (club) or leave as is. Export shows the final LUFS and peak.
- **Stem export.** Tick **Stems** in Export to get a .zip with the full mix plus one file per track, all starting at bar 1.

## New in 1.1.0 — editing recordings

- Fades and clip volume: drag the white corners of a recording for fade in / fade out, drag its dB label up or down for volume (double-click either to reset), or right-click → Clip volume and fades…
- Right-click a recording: Reverse, Normalize, Strip silence (splits it at the quiet gaps), Fit to song tempo… (detects its BPM and stretches it to the song's tempo without changing pitch), Change pitch… (keeps the timing), and Restore original recording (undoes all of those at any time)
- Takes: recording over an existing clip keeps the earlier recordings as alternate takes — right-click to switch. To comp, split the clip (Ctrl+S) and choose a different take for each piece

## Earlier updates

- Audio recordings loop too: use the ⟳ repeat handle on a take (click, drag, Shift-click, or right-click for the menu)
- Select several tracks with Ctrl-click (or Shift-click for a range), then right-click a track header for Merge, Copy, Paste, Duplicate or Delete. Merging moves every clip onto the top track, which keeps its sound and effects.
- Ctrl+C / Ctrl+V copy and paste tracks (click a track header first) or clips (click a clip first; it pastes at the playhead on the selected track)
- Audio interfaces: choose the input device and the input channel (Input 1, Input 2, or both) in an audio track's Instrument tab; devices plugged in while the app is open are detected, and an unplugged device falls back to the default input

## New in Phase 7

- ⤓ Export (top bar): MP3 (320 / 192 / 128 kbps) or WAV (16-bit or 24-bit), whole song or just the loop region, 44.1 or 48 kHz, an adjustable ending tail for reverb and delay, and optional normalizing to −1 dB
- Renders faster than real time with every instrument, drum kit, sampler, recording, effect, automation lane and tempo change; muted tracks stay out
- MP3 encoding uses LAME (vendor/lame.min.js, LGPL — see vendor/LAME-LICENSE.txt) in a background worker

## New in Phase 6

- Sampler tracks (+ Add Track → Sampler): get a sound by recording it from the mic, importing an audio file (WAV, MP3, OGG, M4A, FLAC), or picking a recorded take from an audio track
- The sound is trimmed to where it starts and ends, and its pitch is detected so the keys play it in tune
- Drag the START / END markers on the waveform; set the root note, Pitched (keys change pitch) or One-shot mode, Loop, Reverse, Attack, Release and Gain
- Play it on a MIDI keyboard, the computer keys, the Keyboard tab, or draw notes in the piano roll; record it like any instrument

## New in Phase 5

- Record vocals or any instrument onto Audio tracks: select the track and press ● (or R); press again to stop. Count-in works here too.
- Recording settings (Instrument tab on an audio track): microphone choice, input level meter, input gain, monitoring (hear yourself through the track and its effects — use headphones), and a timing adjust in case takes land early or late
- Takes are lined up automatically to remove the computer's audio delay, show as waveforms, can be moved, trimmed and split (Ctrl+S), and are saved on the device and inside Songs → Back up to file
- Autotune effect: key, scale (major, minor, pentatonic, blues, modes, chromatic), retune speed (0 ms = robotic "hard tune", 50–150 ms = natural), amount and mix. Works on playback and live while monitoring. "+ Add Autotune" on an audio track adds it in one click.

## Recent improvements

- New Carolina blue color scheme (and a blue dog house)
- Track colors: click the colored strip at the left of a track to pick a color (or go back to automatic)
- Count-in before recording: the Count-in button switches between off, 1 bar and 2 bars; the display counts down
- Piano roll: new notes copy the length of the last note you placed, resized or clicked; playing a key (side keyboard, MIDI or computer keys) lights up every note of that pitch
- On screens narrower than 1500px the panel buttons fold into one "Panels" button so the toolbar stays on one line

- ⟳ Repeat button on every MIDI and drum clip: click to play the section one more time; drag it right or left to repeat more or less (drag back to remove repeats, stop partway for half a repeat); Shift-click repeats to the end of the song; right-click for a menu (remove repeats, add half a repeat, double…). Editing the clip changes every repeat.
- Bigger loop strip at the top of the ruler: drag its ends to resize, drag the middle to move it, drag empty space for a new loop, click it to turn looping on/off
- Piano roll keys are narrower and rows shorter so more octaves fit; ↕−/↕+ change the row height (or Shift+Ctrl+scroll)
- Ctrl+S splits clips at the playhead (the selected clip, or every clip under the playhead on the selected track). Songs still save automatically.
- Piano roll: double-click to add a note; drag empty space to select notes

## New in Phase 4

- Effects on every track and on the master: EQ, Compressor, Distortion (overdrive, distortion, fuzz, bit crush), Filter (with tempo-synced wobble), Chorus, Phaser, Delay (tempo-synced, ping-pong), Reverb, and Tremolo / Auto-pan
  - Effects tab (or the FX button on a track): add, reorder, bypass and remove effects; double-click a slider to reset it
- Automation (A button on a track, or ⤴ next to an effect setting): lanes for volume, pan and effect settings
  - click to add points, drag to move them, double-click or right-click to delete; Alt ignores the grid
- Tempo lane (Tempo ⤴ button): add points to speed up or slow down the whole song; changes ramp smoothly, and tempo-synced delays and wobbles follow along

## New in Phase 3

- Drum machine tracks with 8 kits: 808, 909, Trap, Boom Bap, Lo-Fi, Electro, Studio and Latin Percussion (all synthesized, so they load instantly and work offline)
- Beat editor (double-click a drum clip):
  - step grid 1/4 to 1/32, plus triplets
  - click or drag to paint hits; Shift-click for an accent, Alt-click for a soft hit
  - swing control and a velocity lane for the selected pad
  - starter beats (Four on the Floor, Rock, Boom Bap, Trap, Disco, Reggaeton, Bossa Nova)
  - ± Bar to change the clip length
- Per-pad level, tune, decay and pan in the Instrument tab; switch kits at any time and the pattern keeps playing
- Keyboard tab shows drum pads; computer keys A, W, S, E… play pads in order; MIDI drum pads use standard General MIDI notes
- Drum hits record live like any other track

## New in Phase 2

- Renamed to DAWG HAUS, with a dog-house icon. Click the dog house to make it growl.
- 28 sampled instruments: Grand Piano, Harpsichord, Pipe Organ, Reed Organ, Harmonica, Flute, Oboe, Clarinet, Bass Clarinet, Bassoon, Tenor Saxophone, Trumpet, Trombone, French Horn, Tuba, Violin, String Section, Pizzicato Strings, Cello, Double Bass, Harp, Acoustic/Nylon/Electric Guitar, Electric Bass, Xylophone, Marimba and Vibraphone, plus a recorded Acoustic Kit. Samples download the first time an instrument is used, then work offline.
- Every recorded sound is public domain (CC0) or made by DAWG HAUS itself, so the app can be sold. Credits are under the ⓘ button and in samples/CREDITS.txt.
- Instrument panel: gain, brightness, resonance, attack, release, transpose and velocity response for sampled instruments, plus filter sweep, decay, sustain, detune and glide for synths. Settings are saved per track; double-click a slider to reset it.
- Piano roll (double-click a clip):
  - grid 1/1 to 1/32, plus triplets (1/4T, 1/8T, 1/16T, 1/32T)
  - draw, move, resize and delete notes; box-select
  - velocity lane: drag across the bars to set velocity
  - quantize with strength, swing and optional note ends; Q repeats the last quantize
  - transpose, nudge, copy/paste and duplicate
  - click the piano keys to hear notes
- On-screen keyboard tab (click or drag across the keys; it also lights up when you play MIDI)
- Bottom panel with Piano Roll, Instrument, Mixer and Keyboard tabs; drag its top edge to resize it

### Piano roll shortcuts
Double-click empty grid: add a note · drag empty grid: box-select (Shift adds) · double-click or right-click a note: delete ·
drag a note's right edge: resize · Alt while dragging: ignore the grid · ↑/↓: transpose (Shift = octave) · ←/→: nudge by the grid ·
Ctrl+A/C/V/D: select all / copy / paste / duplicate · Q: quantize · Del: delete selected notes

## What's in Phase 1

- Transport: play/pause (Space), stop, go to start (Home), record (R), loop, metronome with accents
- Any time signature (1–99 beats over 1/2/4/8/16/32/64), with changes mid-song and beat grouping such as 17/16 = 4+4+4+5
- Tempo (BPM)
- Tracks that name themselves after their instrument ("Synth String Pad", "Synth String Pad 2", "Audio"). Double-click a name to rename it; clear the name to go back to automatic naming.
- Six synth instruments: Soft Keys, Analog Mono Synth (mono with glide), Synth String Pad, Brass Synth Hit, Sub Bass, Square Lead
- MIDI keyboards work automatically (hot-plug, velocity, sustain pedal), and the computer keyboard plays notes too (A–K; Z/X octave; C/V velocity)
- MIDI recording onto the selected track
- Clips: move (including to another track), resize, delete (Del), duplicate (Ctrl+D), and double-click a lane to make an empty clip
- Mixer with volume, pan, mute/solo and level meters, plus a master channel with a safety limiter
- Undo/redo, songs auto-saved on the device, and backing up/opening song files to move songs between computers
- Works offline once installed

## Code map

```
index.html, css/app.css     layout + dark theme
js/main.js                  wiring, dialogs, keyboard, MIDI routing
js/timing.js                ticks, time signatures, tempo map, snapping
js/store.js                 project state, undo/redo, autosave
js/project.js               song data model, automatic track names, demo song
js/storage.js               IndexedDB + song backup files
js/midi.js                  Web MIDI input
js/audio/engine.js          scheduler, mixer channels, metronome, recording
js/audio/synth.js           synthesizer voice engine
js/audio/presets.js         instrument presets + adjustable parameters
js/audio/sampler.js         sampled-instrument engine
js/audio/growl.js           the dog house growl
js/ui/pianoroll.js          piano roll editor
js/ui/dock.js               bottom panel, instrument panel, on-screen keyboard
js/audio/drums.js           drum kits (synthesized voices) + starter beats
js/ui/drumeditor.js         beat editor (step sequencer)
js/audio/effects.js         insert effects
js/automation.js            automation targets + lane math
js/ui/fxpanel.js            Effects tab
js/ui/autolanes.js          automation + tempo lanes in the timeline
js/audio/worklets.js        recorder + autotune (AudioWorklet)
js/audio/sampleinst.js      sampler instrument, auto-trim, pitch detection
js/export.js, js/mp3worker.js  offline render, WAV/MP3 encoding
vendor/lame.min.js          LAME MP3 encoder (LGPL)
samples/                    instrument samples (see samples/CREDITS.txt)
js/ui/*.js                  timeline, track headers, mixer, modal helpers
sw.js, manifest.webmanifest PWA (offline + install)
```

## Next phases

All seven planned phases are done.
