// App settings (kept on this computer, not in songs).
import { newProject } from './project.js';

const KEY = 'dawg:settings';

export const DEFAULTS = {
  // new songs
  bpm: 120,
  num: 4,
  den: 4,
  metronome: false,
  clickSound: 'beep',
  countIn: 0,
  // playing
  octave: 4,
  kbVelocity: 100,
  bendRange: 2,
  snap: 'beat',
  zoom: 48,
  // safety
  autoBackup: true,
  backupEveryMin: 10,
  backupsKept: 25,
  // help
  tourDone: false,
  showStatusTips: true,
};

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

export const settings = load();

export function saveSettings(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage full or blocked */ }
}

/** A new, empty song using the defaults from Settings. */
export function freshProject(name) {
  const p = newProject(name);
  p.tempos = [{ tick: 0, bpm: settings.bpm }];
  p.meters = [{ bar: 0, num: settings.num, den: settings.den, group: '' }];
  p.metronome = { ...p.metronome, enabled: !!settings.metronome, sound: settings.clickSound };
  p.countIn = settings.countIn;
  return p;
}
