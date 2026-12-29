/* ============================================================
   core/state.js — Status global sesi & pengaturan aplikasi
   ============================================================ */

import { doc, getDoc, setDoc, serverTimestamp, deleteField } from './firebase.js';
import { db } from './firebase.js';
import { APP } from '../constants.js';

export const state = {
  user: null,          // Firebase Auth user
  profile: null,       // dokumen users/{uid}
  settings: { ...APP.defaultSettings }, // dokumen system_settings/app
  settingsLoaded: false,
  ready: false,        // auth + profile siap
  unreadCount: 0,
  setupPending: false  // true = administrator pertama belum dibuat (pengguna menunggu aktivasi diarahkan ke #/setup)
};

const listeners = new Map();
export function onStateEvent(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name).add(fn);
  return () => listeners.get(name).delete(fn);
}
export function emitStateEvent(name, payload) {
  (listeners.get(name) || []).forEach(fn => { try { fn(payload); } catch (e) { console.error(e); } });
}

export function role() { return state.profile?.role || null; }
export function isAdmin() { return role() === 'admin'; }
export function isKoordinator() { return role() === 'koordinator'; }
export function isMusyrif() { return role() === 'musyrif'; }
export function canManageSchedules() { return isAdmin() || isKoordinator(); }

const SETTINGS_DOC = 'app';

/** Muat dokumen pengaturan aplikasi (system_settings/app).
 *  Jika belum ada (database kosong), gunakan nilai default. */
export async function loadSettings() {
  try {
    const snap = await getDoc(doc(db, 'system_settings', SETTINGS_DOC));
    if (snap.exists()) {
      state.settings = { ...APP.defaultSettings, ...snap.data() };
    } else {
      state.settings = { ...APP.defaultSettings };
    }
  } catch (e) {
    // Tanpa izin baca / offline → tetap pakai default
    state.settings = { ...APP.defaultSettings };
  }
  state.settingsLoaded = true;
  return state.settings;
}

/** Simpan pengaturan (Administrator). */
export async function saveSettings(partial, updatedBy) {
  const ref = doc(db, 'system_settings', SETTINGS_DOC);
  const data = { ...partial, updatedAt: serverTimestamp(), updatedBy };
  await setDoc(ref, data, { merge: true });
  state.settings = { ...state.settings, ...partial };
  emitStateEvent('settings', state.settings);
  return state.settings;
}

/** Muat profil pengguna dari Firestore. */
export async function loadProfile(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  state.profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
  return state.profile;
}
