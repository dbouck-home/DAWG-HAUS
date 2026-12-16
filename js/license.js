// License keys. Each key is signed with Exypnos's private key (kept off the website, in the License Key Maker);
// the app checks the signature with the public key below, so keys can't be made up and no server is needed.
//
// LICENSE_MODE decides what happens without a key:
//   'off'      — nothing is locked; Settings shows "Unregistered" and lets you enter a key
//   'nag'      — as 'off', plus a friendly reminder once a week
//   'required' — a free trial of TRIAL_DAYS, then exporting needs a key (songs still open, play and save)
export const LICENSE_MODE = 'off';
export const TRIAL_DAYS = 14;

const PUBLIC_KEY = { kty: 'EC', crv: 'P-256', x: '9Auwsxq6Ojtk6KN2ZWyqsVTip6tGWbXjlKOH1gtr83o', y: 'n3LSzgsnlo3adIkgO6oGu5IAF4A36VSFobZ2gFvej7Y' };
const KEY = 'dawg:license';
const FIRST_RUN = 'dawg:firstRun';

const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Check a key. Returns { ok, name, email, edition, issued } or { ok: false, why }. */
export async function verifyKey(text) {
  try {
    const clean = String(text || '').replace(/\s+/g, '');
    const m = clean.match(/^DH1-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
    if (!m) return { ok: false, why: 'That doesn’t look like a DAWG HAUS key (they start with DH1-).' };
    const payload = b64u(m[1]);
    const sig = b64u(m[2]);
    const key = await crypto.subtle.importKey('jwk', PUBLIC_KEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, payload);
    if (!good) return { ok: false, why: 'That key isn’t valid — check it was copied completely.' };
    const info = JSON.parse(new TextDecoder().decode(payload));
    if (info.exp && Date.now() > Date.parse(info.exp)) return { ok: false, why: `That key expired on ${info.exp}.` };
    return { ok: true, key: clean, name: info.n, email: info.e, edition: info.ed || 'Standard', issued: info.d, expires: info.exp || null };
  } catch (e) {
    return { ok: false, why: 'That key couldn’t be read — check it was copied completely.' };
  }
}

let cached = null;
/** The saved license (re-checked), or null. */
export async function currentLicense() {
  if (cached !== null) return cached || null;
  const k = localStorage.getItem(KEY);
  const r = k ? await verifyKey(k) : null;
  cached = r?.ok ? r : false;
  return cached || null;
}

export async function registerKey(text) {
  const r = await verifyKey(text);
  if (r.ok) { localStorage.setItem(KEY, r.key); cached = r; }
  return r;
}

export function removeKey() { localStorage.removeItem(KEY); cached = false; }

export function trialDaysLeft() {
  let first = +localStorage.getItem(FIRST_RUN);
  if (!first) { first = Date.now(); localStorage.setItem(FIRST_RUN, String(first)); }
  return Math.max(0, Math.ceil(TRIAL_DAYS - (Date.now() - first) / 86400000));
}

/** May the person do this (e.g. 'export')? Returns true, or a message saying why not. */
export async function allowed(action) {
  if (LICENSE_MODE !== 'required') return true;
  if (await currentLicense()) return true;
  if (trialDaysLeft() > 0) return true;
  return action === 'export' ? 'Your free trial has ended. Enter a license key in Settings to export songs again — everything else keeps working.' : true;
}

/** 'nag' mode: should we show the weekly reminder now? */
export async function shouldNag() {
  if (LICENSE_MODE === 'off' || (await currentLicense())) return false;
  const last = +localStorage.getItem('dawg:nagged') || 0;
  if (Date.now() - last < 7 * 86400000) return false;
  localStorage.setItem('dawg:nagged', String(Date.now()));
  return true;
}
