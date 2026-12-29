/* ============================================================
   core/firebase.js — Inisialisasi Firebase (Auth + Firestore)
   ============================================================ */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
import { firebaseConfig } from '../app-env.js';

// Re-export seluruh fungsi SDK agar modul lain cukup mengimpor dari sini.
export {
  initializeApp, getApps, getApp, deleteApp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
export {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, updatePassword, reauthenticateWithCredential,
  EmailAuthProvider, updateProfile, signInWithCustomToken
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
export {
  getFirestore, collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp, Timestamp, onSnapshot,
  writeBatch, increment, arrayUnion, arrayRemove, deleteField, documentId,
  startAfter, endBefore, limitToLast
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
export {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject, getMetadata, listAll
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

function isConfigured() {
  const c = firebaseConfig || {};
  return !!c.apiKey && !String(c.apiKey).startsWith('ISI_') && !!c.projectId && !String(c.projectId).startsWith('ISI_');
}

/** False bila js/app-env.js masih berisi placeholder —
 *  app.js akan menampilkan halaman panduan konfigurasi. */
export const configReady = isConfigured();

export let app = null;
export let auth = null;
export let db = null;
export let storage = null;
if (configReady) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  try { storage = getStorage(app); } catch (e) { storage = null; }
} else {
  console.warn('[ABSENSI MUSYRIF] Konfigurasi Firebase belum diisi di js/app-env.js');
}

/** Instans aplikasi Firebase sekunder untuk membuat akun pengguna
 *  baru tanpa mengganti sesi admin yang sedang aktif. */
export function secondaryApp() {
  return initializeApp(firebaseConfig, 'admin-provision-' + Math.random().toString(36).slice(2));
}

/** Pesan error Firebase → teks Indonesia yang ramah. */
export function authErrorText(code) {
  const map = {
    'auth/invalid-email': 'Format email tidak valid.',
    'auth/email-already-in-use': 'Email sudah terdaftar. Gunakan email lain atau masuk.',
    'auth/weak-password': 'Password terlalu lemah. Gunakan minimal 8 karakter.',
    'auth/user-not-found': 'Akun tidak ditemukan. Periksa email Anda.',
    'auth/wrong-password': 'Password salah.',
    'auth/invalid-credential': 'Email atau password salah.',
    'auth/too-many-requests': 'Terlalu banyak percobaan. Coba lagi beberapa saat.',
    'auth/network-request-failed': 'Koneksi bermasalah. Periksa internet Anda.',
    'auth/requires-recent-login': 'Sesi kedaluwarsa. Silakan login ulang lalu coba lagi.'
  };
  return map[code] || 'Terjadi kesalahan autentikasi (' + code + ').';
}
