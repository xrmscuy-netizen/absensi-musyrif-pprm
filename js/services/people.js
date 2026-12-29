/* ============================================================
   services/people.js — Pengguna, registrasi, aktivasi, profil
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc,
  query, where, limit, serverTimestamp, deleteField
} from '../core/firebase.js';
import { db, auth, createUserWithEmailAndPassword, signOut as fbSignOut, secondaryApp, initializeApp, getAuth } from '../core/firebase.js';
import { state } from '../core/state.js';
import { logAudit } from './audit.js';
import { USER_STATUS, ROLES } from '../constants.js';

/* ---------------- REGISTRASI MANDIRI MUSYRIF ---------------- */

/** Registrasi publik: role dipatok 'musyrif' (tidak dapat dipilih). */
export async function registerMusyrif({ name, email, password, phone }) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await setDoc(doc(db, 'users', cred.user.uid), {
    uid: cred.user.uid,
    email: email.trim(),
    name: name.trim(),
    phone: phone.trim(),
    role: ROLES.MUSYRIF,                    // selalu musyrif — tidak bisa dimanipulasi form
    status: USER_STATUS.MENUNGGU_AKTIVASI,  // menunggu aktivasi admin
    createdAt: serverTimestamp(),
    createdBy: cred.user.uid
  });
  await logAudit('CREATE', 'user', cred.user.uid, { via: 'registrasi-mandiri', name });
  await fbSignOut(auth); // pengguna kembali ke halaman login dengan status menunggu
  return cred.user.uid;
}

/* ---------------- PEMBUATAN AKUN OLEH ADMIN ---------------- */

/** Admin membuat akun musyrif/koordinator langsung (otomatis AKTIF).
 *  Memakai instans Firebase sekunder agar sesi admin tidak terganti. */
export async function adminCreateUser({ name, email, password, phone, role }) {
  const second = secondaryApp();
  const secondAuth = getAuth(second);
  try {
    const cred = await createUserWithEmailAndPassword(secondAuth, email.trim(), password);
    await setDoc(doc(db, 'users', cred.user.uid), {
      uid: cred.user.uid,
      email: email.trim(),
      name: name.trim(),
      phone: (phone || '').trim(),
      role,
      status: USER_STATUS.AKTIF,
      createdAt: serverTimestamp(),
      createdBy: state.user.uid
    });
    await logAudit('CREATE', 'user', cred.user.uid, { via: 'admin', name, role });
    return cred.user.uid;
  } finally {
    await fbSignOut(secondAuth).catch(() => {});
  }
}

/* ---------------- AKTIVASI / STATUS / PERAN ---------------- */

export async function setUserStatus(uid, status) {
  await updateDoc(doc(db, 'users', uid), {
    status,
    updatedAt: serverTimestamp(),
    updatedBy: state.user.uid,
    activatedAt: status === USER_STATUS.AKTIF ? serverTimestamp() : deleteField(),
    activatedBy: status === USER_STATUS.AKTIF ? state.user.uid : deleteField()
  });
  // Notifikasi aktivasi akun (Bab 22)
  const { notify } = await import('./notify.js');
  if (status === USER_STATUS.AKTIF) {
    await notify(uid, 'AKUN_AKTIF', 'Akun Diaktifkan', 'Akun Anda telah diaktifkan administrator. Seluruh fitur operasional kini dapat digunakan.', '/dashboard');
  } else if (status === USER_STATUS.NONAKTIF) {
    await notify(uid, 'AKUN_NONAKTIF', 'Akun Dinonaktifkan', 'Akun Anda dinonaktifkan administrator. Hubungi administrator untuk informasi lebih lanjut.');
  }
  await logAudit(status === USER_STATUS.AKTIF ? 'ACTIVATE' : 'DEACTIVATE', 'user', uid, { status });
}

export async function setUserRole(uid, role) {
  await updateDoc(doc(db, 'users', uid), {
    role,
    updatedAt: serverTimestamp(),
    updatedBy: state.user.uid
  });
  await logAudit('ROLE', 'user', uid, { role });
}

/* ---------------- BACA DATA ---------------- */

export async function fetchUsers({ status = '', role = '' } = {}) {
  const snap = await getDocs(query(collection(db, 'users'), limit(500)));
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (status) rows = rows.filter(r => r.status === status);
  if (role) rows = rows.filter(r => r.role === role);
  rows.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'id'));
  return rows;
}

export async function fetchPendingCount() {
  const snap = await getDocs(query(collection(db, 'users'), where('status', '==', USER_STATUS.MENUNGGU_AKTIVASI), limit(200)));
  return snap.size;
}

export async function getUser(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchUsersByIds(uids) {
  const out = {};
  const uniq = [...new Set(uids.filter(Boolean))];
  for (const uid of uniq) {
    const u = await getUser(uid);
    if (u) out[uid] = u;
  }
  return out;
}

/* ---------------- PROFIL ---------------- */

export async function updateOwnProfile(uid, { name, phone, address, photoMeta }) {
  const data = { updatedAt: serverTimestamp(), updatedBy: uid };
  if (name !== undefined) data.name = name.trim();
  if (phone !== undefined) data.phone = phone.trim();
  if (address !== undefined) data.address = address.trim();
  if (photoMeta !== undefined) data.photoMeta = photoMeta || deleteField();
  await updateDoc(doc(db, 'users', uid), data);
}

export async function updateMusyrifProfileFields(uid, partial) {
  await setDoc(doc(db, 'musyrif_profiles', uid), {
    uid, ...partial,
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  }, { merge: true });
}

export async function getMusyrifProfile(uid) {
  const snap = await getDoc(doc(db, 'musyrif_profiles', uid));
  return snap.exists() ? snap.data() : null;
}

/** Periksa apakah proses inisialisasi admin pertama sudah selesai.
 *  Diberi batas waktu agar halaman setup tidak menggantung bila
 *  jaringan ke Firestore bermasalah. */
export async function isInitialized() {
  try {
    const timeout = new Promise(res => setTimeout(() => res('timeout'), 4000));
    const snap = await Promise.race([
      getDoc(doc(db, 'system_settings', 'initialized')),
      timeout
    ]);
    if (snap === 'timeout') return false;
    return snap.exists();
  } catch (e) {
    return false;
  }
}

/**
 * INISIALISASI ADMINISTRATOR PERTAMA (sekali pakai).
 * Alur (dilindungi Security Rules, bukan hanya UI):
 *  1. Pemilik membuat dokumen `system_settings/setup` berisi kode rahasia
 *     melalui Firebase Console (lihat panduan Langkah 5).
 *  2. Calon admin mendaftar (akun Auth + users doc role musyrif menunggu).
 *  3. Di halaman Setup, memasukkan kode rahasia. Rules memverifikasi:
 *     kode cocok, `initialized` belum ada, dan `used` belum true.
 *  4. Role dinaikkan menjadi admin → tandai initialized & used →
 *     mekanisme terkunci untuk selamanya.
 */
export async function initializeFirstAdmin(setupCode) {
  if (!setupCode) throw new Error('Kode setup wajib diisi.');
  const user = state.user;
  if (!user) throw new Error('Anda harus login terlebih dahulu (akun yang didaftarkan untuk admin).');

  await updateDoc(doc(db, 'users', user.uid), {
    role: ROLES.ADMIN,
    status: USER_STATUS.AKTIF,
    _setupCode,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid
  });
  // Kode rahasia tidak boleh menetap di dokumen — hapus field sementara.
  await updateDoc(doc(db, 'users', user.uid), { _setupCode: deleteField() });
  // Kunci mekanisme: tandai dokumen setup sudah dipakai + initialized.
  await setDoc(doc(db, 'system_settings', 'setup'), { used: true, usedAt: serverTimestamp(), usedBy: user.uid }, { merge: true });
  await setDoc(doc(db, 'system_settings', 'initialized'), { done: true, at: serverTimestamp(), by: user.uid });
  await logAudit('SETUP_ADMIN', 'user', user.uid, { via: 'setup-terlindungi' });
  return true;
}
