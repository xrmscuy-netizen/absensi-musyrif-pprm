/* ============================================================
   app.js — Bootstrap aplikasi
   ============================================================ */

import { onAuthStateChanged, signOut, auth, configReady } from './core/firebase.js';
import { state, loadProfile, loadSettings, onStateEvent, role } from './core/state.js';
import { startRouter, navigate, handleRoute } from './core/router.js';
import { initTheme, reapplyWithAppDefault } from './core/theme.js';
import { subscribeUnread, refreshUnread } from './services/notify.js';
import { logAudit } from './services/audit.js';

// Impor semua modul tampilan agar rute terdaftar
import './views/auth.js';
import './views/shell.js';
import './views/dashboards.js';
import './views/master.js';
import './views/scheduling.js';
import './views/attendance.js';
import './views/tasks.js';
import './views/journal.js';
import './views/leave.js';
import './views/reports.js';
import './views/pages.js';

// Tanda bagi diagnostik inline di index.html: seluruh modul berhasil dimuat.
window.__amBooted = true;

let shellMounted = false;
let unsubUnread = null;

function hideBootSplash() {
  const el = document.getElementById('boot-splash');
  if (el) { el.classList.add('hide'); setTimeout(() => el.remove(), 500); }
}

/** Layar panduan bila konfigurasi Firebase belum diisi. */
function renderConfigNeeded() {
  hideBootSplash();
  const root = document.getElementById('app');
  root.innerHTML = `
    <div style="min-height:100dvh;display:grid;place-items:center;padding:24px">
      <div style="max-width:560px;background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:28px;box-shadow:var(--shadow-2)">
        <h1 style="font-size:1.15rem;font-weight:800;margin:0 0 8px">Konfigurasi Firebase Belum Diisi</h1>
        <p style="font-size:.9rem;color:var(--text-2);margin:0 0 14px">
          Aplikasi belum terhubung ke database karena <b>js/app-env.js</b> masih berisi placeholder.
        </p>
        <ol style="font-size:.85rem;color:var(--text-2);line-height:1.8;margin:0;padding-left:20px">
          <li>Buka <b>Firebase Console</b> → Project settings → <b>Your apps</b>.</li>
          <li>Salin nilai konfigurasi SDK aplikasi web Anda.</li>
          <li>Edit file <b>js/app-env.js</b> pada proyek dan isi semua nilai.</li>
          <li>Simpan, lalu muat ulang halaman ini.</li>
        </ol>
        <p style="font-size:.8rem;color:var(--text-3);margin-top:14px">
          Panduan lengkap langkah demi langkah tersedia di file <b>docs/PANDUAN-PENGGUNAAN.md</b> (Langkah 6).
        </p>
      </div>
    </div>`;
}
if (!configReady) {
  renderConfigNeeded();
}

/** Muat shell untuk pengguna terautentikasi. */
async function bootForUser(user) {
  await loadProfile(user.uid);
  await loadSettings();
  reapplyWithAppDefault(state.settings.defaultTheme);

  if (state.profile?.status === 'NONAKTIF') {
    await signOut(auth);
    state.ready = true;
    hideBootSplash();
    navigate('/login');
    return;
  }
  // Jika administrator pertama belum dibuat, kandidat admin (yang
  // berstatus menunggu aktivasi) diarahkan otomatis ke halaman setup.
  if (state.profile?.status === 'MENUNGGU_AKTIVASI') {
    const { isInitialized } = await import('./services/people.js');
    try { state.setupPending = !(await isInitialized()); }
    catch (e) { state.setupPending = false; }
  } else {
    state.setupPending = false;
  }
  if (!unsubUnread) {
    unsubUnread = subscribeUnread();
    refreshUnread();
  }
  state.ready = true;
  hideBootSplash();

  const { mountShell } = await import('./views/shell.js');
  mountShell();
  handleRoute();
}

if (configReady) onAuthStateChanged(auth, async user => {
  state.user = user || null;
  if (user) {
    try {
      await bootForUser(user);
    } catch (e) {
      console.error(e);
      state.ready = true;
      hideBootSplash();
      navigate('/login');
    }
  } else {
    if (unsubUnread) { unsubUnread(); unsubUnread = null; }
    state.profile = null;
    state.ready = true;
    hideBootSplash();
    const { unmountShell } = await import('./views/shell.js');
    unmountShell();
    handleRoute();
  }
});

// Jembatan event unread (state pub) → event DOM untuk UI shell
onStateEvent('unread', n => {
  document.dispatchEvent(new CustomEvent('am-unread', { detail: n }));
});

// Banner koneksi
function paintOnline() {
  const b = document.getElementById('offline-banner');
  if (b) b.hidden = navigator.onLine;
}
window.addEventListener('online', paintOnline);
window.addEventListener('offline', paintOnline);
paintOnline();

initTheme('system');

if (configReady) {
  startRouter();
  // Daftarkan service worker (PWA)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW gagal:', e.message));
  }
  // Pengaman: bila Firebase tidak terjangkau (offline/terblokir),
  // jangan biarkan splash tersangkut selamanya.
  setTimeout(() => {
    if (!state.ready) {
      hideBootSplash();
      const root = document.getElementById('app');
      const box = document.createElement('div');
      box.style.cssText = 'min-height:100dvh;display:grid;place-items:center;padding:24px';
      box.innerHTML = `
        <div style="max-width:420px;text-align:center">
          <h1 style="font-size:1.1rem;font-weight:800;margin:0 0 6px">Koneksi Bermasalah</h1>
          <p style="font-size:.86rem;color:var(--text-2);margin:0 0 16px">Aplikasi tidak dapat menghubungi server autentikasi. Periksa koneksi internet dan konfigurasi Firebase, lalu coba lagi.</p>
          <button class="btn btn-primary" onclick="location.reload()">Coba Lagi</button>
        </div>`;
      root.innerHTML = '';
      root.appendChild(box);
    }
  }, 12000);
}
