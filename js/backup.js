// Keeping songs safe:
//  1. Automatic backups — earlier versions of each song, kept on this computer (version history).
//  2. A sync & backup folder — a folder you pick (ideally inside Google Drive, OneDrive or Dropbox).
//     Every song is written there as a .dawghaus file, and songs saved there by your other computers are
//     brought in. No account or server needed: the cloud drive does the moving.
import { settings } from './settings.js';
import {
  saveVersion, listVersions, deleteVersion, listProjects, loadProject, saveProject, deleteProject,
  projectFileText, importEmbeddedAudio, putHandle, getHandle, deleteHandle,
} from './storage.js';
import { migrateProject } from './project.js';

// ---------- version history ----------
const lastSnap = new Map(); // project id → { ts, sig }
const sigOf = (p) => { const s = JSON.stringify({ ...p, modified: 0 }); let h = 0; for (let i = 0; i < s.length; i += 7) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };

/** Keep a copy of the song if the last copy is old enough (or `force`). */
export async function snapshot(project, reason = 'auto', force = false) {
  if (!project?.id || (!settings.autoBackup && !force)) return false;
  if (!project.tracks?.length && reason === 'auto') return false;
  const now = Date.now();
  const sig = sigOf(project);
  const last = lastSnap.get(project.id);
  if (last && last.sig === sig) return false; // nothing changed since the last copy
  if (!force && last && now - last.ts < settings.backupEveryMin * 60000) return false;
  if (!last && !force) {
    // first save this session: compare with the newest stored copy
    const prev = (await listVersions(project.id))[0];
    if (prev && now - prev.ts < settings.backupEveryMin * 60000) { lastSnap.set(project.id, { ts: prev.ts, sig: '' }); return false; }
  }
  await saveVersion({ id: `${project.id}@${now}`, projectId: project.id, ts: now, name: project.name, reason, project: JSON.parse(JSON.stringify(project)) });
  lastSnap.set(project.id, { ts: now, sig });
  await prune(project.id);
  return true;
}

async function prune(projectId) {
  const list = await listVersions(projectId);
  const keep = Math.max(3, settings.backupsKept | 0);
  if (list.length <= keep) return;
  // keep the newest ones, plus the last copy of each earlier day (so older history thins out instead of vanishing)
  const kept = new Set(list.slice(0, keep).map((v) => v.id));
  const days = new Set();
  for (const v of list.slice(keep)) {
    const day = new Date(v.ts).toDateString();
    if (!days.has(day) && days.size < 14) { days.add(day); continue; }
    if (!kept.has(v.id)) await deleteVersion(v.id);
  }
}

// ---------- sync & backup folder ----------
const FOLDER = 'sync-folder';
const SYNCED = 'dawg:synced'; // { songId: modified when last in step with the folder }
const INDEX = 'dawghaus-index.json';
export const folderSupported = () => typeof window.showDirectoryPicker === 'function';
const syncedMap = () => { try { return JSON.parse(localStorage.getItem(SYNCED) || '{}'); } catch { return {}; } };
const setSynced = (m) => { try { localStorage.setItem(SYNCED, JSON.stringify(m)); } catch { /* ignore */ } };

let cachedHandle; // undefined = not looked up yet
export async function folderHandle() {
  if (cachedHandle !== undefined) return cachedHandle;
  try { cachedHandle = await getHandle(FOLDER); } catch { cachedHandle = null; }
  return cachedHandle;
}
/** Use this folder for syncing (also used by the self-test with a private browser folder). */
export async function useFolder(h, { remember = true } = {}) {
  cachedHandle = h;
  if (remember) await putHandle(FOLDER, h);
}

/** 'none' | 'granted' | 'prompt' (needs a click to reconnect) | 'denied' */
export async function folderState() {
  const h = await folderHandle();
  if (!h) return 'none';
  try { return await h.queryPermission({ mode: 'readwrite' }); } catch { return 'prompt'; }
}

export async function pickFolder() {
  const h = await window.showDirectoryPicker({ id: 'dawghaus-sync', mode: 'readwrite', startIn: 'documents' });
  await useFolder(h);
  setSynced({}); // a new folder: start fresh
  return h;
}

/** Ask again for access (must be called from a click). */
export async function reconnectFolder() {
  const h = await folderHandle();
  if (!h) return false;
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function forgetFolder() { cachedHandle = null; await deleteHandle(FOLDER); setSynced({}); }

const safeName = (s) => (s || 'song').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'song';
const fileFor = (p) => `${safeName(p.name)} [${p.id}].dawghaus`;

async function readIndex(dir) {
  try { const f = await (await dir.getFileHandle(INDEX)).getFile(); return JSON.parse(await f.text()); } catch { return { songs: {} }; }
}
async function writeText(dir, name, text) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}
async function removeEntry(dir, name) { try { await dir.removeEntry(name); } catch { /* already gone */ } }

/** All song files in the folder: id → file name (found by the [id] in the name). */
async function scanFolder(dir) {
  const out = new Map();
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !name.endsWith('.dawghaus')) continue;
    const m = name.match(/\[([^\]]+)\]\.dawghaus$/);
    if (m) out.set(m[1], name);
  }
  return out;
}

let writing = Promise.resolve();
/** Write one song to the folder (and update the index). Quietly does nothing if the folder isn't connected. */
export function writeSongToFolder(project) {
  writing = writing.then(async () => {
    if ((await folderState()) !== 'granted') return false;
    const dir = await folderHandle();
    const idx = await readIndex(dir);
    const files = await scanFolder(dir);
    const name = fileFor(project);
    const old = files.get(project.id);
    await writeText(dir, name, await projectFileText(project));
    if (old && old !== name) await removeEntry(dir, old); // the song was renamed
    idx.songs[project.id] = { name: project.name, file: name, modified: project.modified, by: deviceName() };
    await writeText(dir, INDEX, JSON.stringify(idx, null, 1));
    const m = syncedMap(); m[project.id] = project.modified; setSynced(m);
    return true;
  }).catch((e) => { console.warn('sync write failed', e); return false; });
  return writing;
}

export function deviceName() {
  let n = localStorage.getItem('dawg:device');
  if (!n) {
    const ua = navigator.userAgent;
    n = /CrOS/.test(ua) ? 'Chromebook' : /Windows/.test(ua) ? 'Windows PC' : /Mac/.test(ua) ? 'Mac' : 'Computer';
    localStorage.setItem('dawg:device', n);
  }
  return n;
}

/**
 * Two-way sync with the folder. Newer copies win; if a song changed on both computers since they were last in
 * step, both are kept (the other computer's copy comes in as "… (from Chromebook)" etc.).
 * currentId: the open song (returned in `reloadCurrent` if it was replaced by a newer copy).
 */
export async function syncFolder({ currentId, onProgress } = {}) {
  const res = { sent: 0, received: 0, conflicts: 0, deleted: 0, reloadCurrent: false };
  if ((await folderState()) !== 'granted') throw new Error('The sync folder needs reconnecting — click Reconnect in Settings.');
  await writing;
  const dir = await folderHandle();
  const idx = await readIndex(dir);
  const files = await scanFolder(dir);
  const local = new Map((await listProjects()).map((p) => [p.id, p]));
  const synced = syncedMap();
  const ids = new Set([...local.keys(), ...files.keys()]);
  const removed = new Set();
  let n = 0;
  for (const id of ids) {
    onProgress?.(++n / ids.size);
    const loc = local.get(id);
    const file = files.get(id);
    const remoteMod = idx.songs[id]?.modified;
    if (loc && !file) {
      if (synced[id] && idx.songs[id]?.deleted) { await deleteProject(id); removed.add(id); res.deleted++; continue; } // deleted on another computer
      await writeSongToFolder(await loadProject(id)); res.sent++; continue;
    }
    if (!loc && file) {
      if (synced[id]) {
        // it was here before, so it was deleted on this computer: move the folder copy aside rather than lose it
        await moveToDeleted(dir, file); idx.songs[id] = { ...(idx.songs[id] || {}), deleted: true }; removed.add(id); res.deleted++; continue;
      }
      await bringIn(dir, file, false); res.received++; continue;
    }
    // both have it
    const last = synced[id] || 0;
    const mod = remoteMod ?? (await readSong(dir, file))?.modified ?? 0;
    if (mod === loc.modified) { synced[id] = mod; continue; }
    const localChanged = loc.modified > last;
    const remoteChanged = mod > last;
    if (remoteChanged && !localChanged) { await bringIn(dir, file, false); if (id === currentId) res.reloadCurrent = true; res.received++; }
    else if (localChanged && !remoteChanged) { await writeSongToFolder(await loadProject(id)); res.sent++; }
    else {
      // changed in both places: keep both
      await bringIn(dir, file, true, idx.songs[id]?.by); res.conflicts++;
      await writeSongToFolder(await loadProject(id)); res.sent++;
    }
  }
  await writing;
  const merged = { ...synced, ...syncedMap() };
  for (const id of removed) delete merged[id];
  setSynced(merged);
  const idx2 = await readIndex(dir);
  for (const [id, v] of Object.entries(idx.songs)) if (v.deleted) idx2.songs[id] = v;
  await writeText(dir, INDEX, JSON.stringify(idx2, null, 1));
  return res;

  async function bringIn(d, fileName, asCopy, by) {
    const data = await readSong(d, fileName);
    if (!data) return;
    await importEmbeddedAudio(data);
    const p = migrateProject(data);
    if (asCopy) {
      p.id = `${p.id}_c${Date.now().toString(36)}`;
      p.name = `${p.name} (from ${by || 'other computer'})`;
      await saveProject(p);
    } else {
      await saveProject(p, { keepModified: true });
      synced[p.id] = p.modified;
    }
  }
}

async function readSong(dir, name) {
  try { const f = await (await dir.getFileHandle(name)).getFile(); return JSON.parse(await f.text()); } catch { return null; }
}

async function moveToDeleted(dir, name) {
  try {
    const sub = await dir.getDirectoryHandle('Deleted songs', { create: true });
    const f = await (await dir.getFileHandle(name)).getFile();
    await writeText(sub, name, await f.text());
    await removeEntry(dir, name);
  } catch (e) { console.warn(e); }
}

/** Tell the folder a song was deleted here, so other computers remove it too (a copy goes to "Deleted songs"). */
export async function folderSongDeleted(id) {
  if ((await folderState()) !== 'granted') return;
  const dir = await folderHandle();
  const files = await scanFolder(dir);
  const name = files.get(id);
  if (name) await moveToDeleted(dir, name);
  const idx = await readIndex(dir);
  idx.songs[id] = { ...(idx.songs[id] || {}), deleted: true, by: deviceName() };
  await writeText(dir, INDEX, JSON.stringify(idx, null, 1));
  const m = syncedMap(); delete m[id]; setSynced(m);
}
