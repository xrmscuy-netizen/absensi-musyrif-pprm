/* ============================================================
   views/auth.js — Login, Registrasi, Lupa Password, Setup Awal
   ============================================================ */

import { h, icon, toast, textField, confirmDialog } from '../core/ui.js';
import {
  auth, db, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, doc, getDoc
} from '../core/firebase.js';
import { authErrorText } from '../core/firebase.js';
import { state } from '../core/state.js';
import { registerRoutes } from '../core/router.js';
import { registerMusyrif, initializeFirstAdmin, isInitialized } from '../services/people.js';
import { logAudit } from '../services/audit.js';

/* ---------------- Halaman publik dasar ---------------- */

function authShell(...children) {
  const el = h('div', { class: 'auth-wrap' },
    h('div', { class: 'auth-card' },
      h('div', { class: 'auth-logo' }, h('div', {
        html: `<svg viewBox="0 0 64 64" width="56" height="56"><rect width="64" height="64" rx="16" fill="var(--primary)"></rect><circle cx="32" cy="32" r="15" fill="none" stroke="#fff" stroke-width="4"></circle><path d="M24 33l6 6 12-13" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`
      })),
      ...children
    ),
    h('div', { class: 'auth-brand-note' }, 'SISTEM ADMINISTRASI DIGITAL MUSYRIF')
  );
  document.getElementById('app').innerHTML = '';
  document.getElementById('app').appendChild(el);
  return el;
}

/* ---------------- LOGIN ---------------- */

function renderLogin() {
  const emailF = textField({ label: 'Email', type: 'email', required: true, placeholder: 'nama@email.com', autocomplete: 'email' });
  const pwF = textField({ label: 'Password', type: 'password', required: true });
  const err = h('div', { class: 'form-error', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block' }, 'Masuk');

  const form = h('form', { onsubmit: e => e.preventDefault() }, err, emailF, pwF, btn);
  btn.addEventListener('click', async () => {
    err.hidden = true;
    if (!emailF.input.value.trim() || !pwF.input.value) {
      err.textContent = 'Email dan password wajib diisi.'; err.hidden = false; return;
    }
    btn.disabled = true; btn.textContent = 'Memproses…';
    try {
      const cred = await signInWithEmailAndPassword(auth, emailF.input.value.trim(), pwF.input.value);
      await logAudit('LOGIN', 'session', cred.user.uid);
      // app.js onAuthStateChanged akan mengarahkan otomatis
    } catch (e) {
      err.textContent = authErrorText(e.code); err.hidden = false;
    }
    btn.disabled = false; btn.textContent = 'Masuk';
  });

  authShell(
    h('div', { class: 'auth-title' }, 'Masuk'),
    h('div', { class: 'auth-sub' }, 'Masuk ke akun ABSENSI MUSYRIF Anda'),
    form,
    h('div', { class: 'auth-foot' },
      'Belum punya akun musyrif? ', h('a', { href: '#/register' }, 'Daftar'),
      h('div', { class: 'mt-2' }, h('a', { href: '#/forgot' }, 'Lupa password?'))
    )
  );
}

/* ---------------- REGISTRASI ---------------- */

function renderRegister() {
  const nameF = textField({ label: 'Nama Lengkap', required: true, placeholder: 'Nama lengkap Anda' });
  const emailF = textField({ label: 'Email', type: 'email', required: true, placeholder: 'nama@email.com' });
  const phoneF = textField({ label: 'Nomor HP', type: 'tel', required: true, placeholder: '08xxxxxxxxxx', inputmode: 'tel' });
  const pwF = textField({ label: 'Password (min. 8 karakter)', type: 'password', required: true });
  const pw2F = textField({ label: 'Ulangi Password', type: 'password', required: true });
  const err = h('div', { class: 'form-error', hidden: true });
  const ok = h('div', { class: 'form-ok', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block' }, 'Daftar');

  btn.addEventListener('click', async () => {
    err.hidden = true; ok.hidden = true;
    let bad = false;
    [nameF, emailF, phoneF, pwF, pw2F].forEach(f => f.setError(''));
    if (!nameF.input.value.trim()) { nameF.setError('Nama wajib diisi.'); bad = true; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailF.input.value)) { emailF.setError('Email tidak valid.'); bad = true; }
    if (!/^(\+62|62|0)8\d{7,13}$/.test(phoneF.input.value.replace(/[\s-]/g, ''))) { phoneF.setError('Nomor HP tidak valid (contoh: 0812xxxxxxx).'); bad = true; }
    if (pwF.input.value.length < 8) { pwF.setError('Password minimal 8 karakter.'); bad = true; }
    if (pwF.input.value !== pw2F.input.value) { pw2F.setError('Password tidak sama.'); bad = true; }
    if (bad) return;

    btn.disabled = true; btn.textContent = 'Mendaftarkan…';
    try {
      await registerMusyrif({
        name: nameF.input.value, email: emailF.input.value,
        password: pwF.input.value, phone: phoneF.input.value
      });
      ok.textContent = 'Pendaftaran berhasil. Akun Anda berstatus MENUNGGU AKTIVASI — administrator akan mengaktifkan akun Anda. Anda dapat masuk kembali setelah aktivasi.';
      ok.hidden = false;
      setTimeout(() => location.hash = '#/login', 3200);
    } catch (e) {
      err.textContent = authErrorText(e.code); err.hidden = false;
    }
    btn.disabled = false; btn.textContent = 'Daftar';
  });

  authShell(
    h('div', { class: 'auth-title' }, 'Registrasi Musyrif'),
    h('div', { class: 'auth-sub' }, 'Daftar akun baru — peran otomatis Musyrif dan menunggu aktivasi administrator'),
    err, ok,
    h('form', { onsubmit: e => e.preventDefault() }, nameF, emailF, phoneF, pwF, pw2F, btn),
    h('div', { class: 'auth-foot' }, 'Sudah punya akun? ', h('a', { href: '#/login' }, 'Masuk'))
  );
}

/* ---------------- LUPA PASSWORD ---------------- */

function renderForgot() {
  const emailF = textField({ label: 'Email Terdaftar', type: 'email', required: true });
  const err = h('div', { class: 'form-error', hidden: true });
  const ok = h('div', { class: 'form-ok', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block' }, 'Kirim Tautan Reset');
  btn.addEventListener('click', async () => {
    err.hidden = true; ok.hidden = true;
    btn.disabled = true;
    try {
      await sendPasswordResetEmail(auth, emailF.input.value.trim());
      ok.textContent = 'Tautan pengaturan ulang password telah dikirim ke email Anda. Periksa kotak masuk/spam.';
      ok.hidden = false;
    } catch (e) {
      err.textContent = authErrorText(e.code); err.hidden = false;
    }
    btn.disabled = false;
  });
  authShell(
    h('div', { class: 'auth-title' }, 'Lupa Password'),
    h('div', { class: 'auth-sub' }, 'Masukkan email terdaftar; tautan reset akan dikirim via email'),
    err, ok, emailF, btn,
    h('div', { class: 'auth-foot' }, h('a', { href: '#/login' }, '← Kembali ke Masuk'))
  );
}

/* ---------------- SETUP AWAL ADMIN PERTAMA ---------------- */

async function renderSetup() {
  // Guard: hanya tampil bila belum diinisialisasi
  let done = false;
  try { done = await isInitialized(); } catch (e) { done = false; }
  if (done || state.profile?.role === 'admin') {
    authShell(
      h('div', { class: 'auth-title' }, 'Setup Sudah Selesai'),
      h('div', { class: 'auth-sub' }, 'Administrator pertama telah dibuat. Mekanisme inisialisasi terkunci dan tidak dapat digunakan lagi.'),
      h('a', { class: 'btn btn-primary btn-block', href: '#/login' }, 'Ke Halaman Masuk')
    );
    return;
  }

  if (!state.user) {
    authShell(
      h('div', { class: 'auth-title' }, 'Setup Awal Aplikasi'),
      h('div', { class: 'auth-sub' }, 'Pembuatan administrator pertama yang terlindungi'),
      h('div', { class: 'notice-card info', style: { textAlign: 'left', marginBottom: '14px' } },
        h('span', { html: icon('info', 18), style: { flex: 'none' } }),
        h('span', {}, h('b', {}, 'Langkah:'), ' (1) Buat dokumen `system_settings/setup` di Firebase Console berisi field `setupCode` dengan kode rahasia pilihan Anda — lihat Panduan Langkah 5. (2) Daftarkan akun di halaman Registrasi (formulirnya sama seperti musyrif — itu normal; peran admin diberikan lewat kode, bukan lewat form). (3) Masuk dengan akun tersebut — Anda akan otomatis diarahkan kembali ke halaman ini untuk memasukkan kode rahasia. Administrator pertama yang dibuat akan mengunci mekanisme ini.'))
      ,
      h('a', { class: 'btn btn-primary btn-block', href: '#/register' }, '1. Daftarkan Akun Admin'),
      h('a', { class: 'btn btn-secondary btn-block', href: '#/login', style: { marginTop: '10px' } }, '2. Saya Sudah Mendaftar — Masuk')
    );
    return;
  }

  const codeF = textField({ label: 'Kode Keamanan Setup', type: 'password', required: true, help: 'Kode rahasia yang Anda simpan di dokumen system_settings/setup pada Firebase Console.' });
  const err = h('div', { class: 'form-error', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block' }, 'Jadikan Administrator Pertama');
  btn.addEventListener('click', async () => {
    err.hidden = true;
    btn.disabled = true;
    try {
      await initializeFirstAdmin(codeF.input.value.trim());
      await confirmDialog({
        title: 'Administrator Dibuat',
        message: 'Administrator pertama berhasil dibuat. Mekanisme setup kini TERKUNCI. Aplikasi akan dimuat ulang.',
        okLabel: 'Muat Ulang', cancelLabel: 'Tutup'
      });
      location.reload();
    } catch (e) {
      const msg = e?.code === 'permission-denied'
        ? 'Ditolak Security Rules: pastikan dokumen `system_settings/setup` sudah dibuat di Console (field `setupCode`), dan kode yang dimasukkan tepat. Setup hanya dapat digunakan satu kali.'
        : (e.message || 'Gagal.');
      err.textContent = msg; err.hidden = false;
    }
    btn.disabled = false;
  });
  authShell(
    h('div', { class: 'auth-title' }, 'Setup Awal — Administrator'),
    h('div', { class: 'auth-sub' }, `Akun aktif: ${state.profile?.email || state.user?.email || ''}`),
    err, codeF, btn,
    h('div', { class: 'auth-foot' }, h('a', { href: '#/login', onclick: async e => { e.preventDefault(); await signOut(auth); } }, 'Keluar dan kembali'))
  );
}

/* ---------------- Registrasi rute publik ---------------- */

registerRoutes({
  '/login': { public: true, guestOnly: true, render: async () => renderLogin() },
  '/register': { public: true, guestOnly: true, render: async () => renderRegister() },
  '/forgot': { public: true, guestOnly: true, render: async () => renderForgot() },
  '/setup': { public: true, render: async () => renderSetup() },
  '/waiting': { public: true, render: async () => {
    const { renderWaiting } = await import('./shell.js');
    renderWaiting();
  } },
  '/': { public: true, render: async () => { location.hash = '#/login'; } }
});
