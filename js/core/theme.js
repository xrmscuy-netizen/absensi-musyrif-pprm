/* ============================================================
   core/theme.js — Sistem tema terang/gelap terpusat
   ------------------------------------------------------------
   Prioritas: preferensi pribadi pengguna (localStorage) →
   pengaturan default aplikasi (system_settings) → sistem perangkat.
   ============================================================ */

const KEY = 'am-theme';

export function getEffectiveTheme() {
  return document.documentElement.getAttribute('data-theme') || 'light';
}

function systemPrefersDark() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Terapkan tema ke seluruh dokumen (tanpa reload). */
export function applyTheme(mode) {
  let theme;
  if (mode === 'light' || mode === 'dark') theme = mode;
  else theme = systemPrefersDark() ? 'dark' : 'light'; // 'system'
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1622' : '#1e3a5f');
  document.dispatchEvent(new CustomEvent('themechange', { detail: { theme, mode } }));
  return theme;
}

/** Preferensi pribadi tersimpan milik pengguna ini (per perangkat). */
export function setStoredTheme(mode) {
  try { localStorage.setItem(KEY, mode); } catch (e) { /* abaikan */ }
  applyTheme(mode);
}

export function getStoredTheme() {
  try { return localStorage.getItem(KEY) || null; } catch (e) { return null; }
}

/** Pemanggilan saat aplikasi boot: pakai preferensi tersimpan,
 *  jika tidak ada, gunakan default aplikasi dari pengaturan. */
export function initTheme(appDefault = 'system') {
  const stored = getStoredTheme();
  applyTheme(stored || appDefault || 'system');
}

/** Kembalikan tema efektif ketika preferensi personal belum ada
 *  dan admin mengubah default aplikasi. */
export function reapplyWithAppDefault(appDefault) {
  if (!getStoredTheme()) applyTheme(appDefault || 'system');
}

// Ikuti perubahan OS hanya bila mode = system dan pengguna belum memilih pribadi
if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!getStoredTheme()) applyTheme('system');
  });
}
