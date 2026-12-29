/* ============================================================
   services/photos.js — Penyimpanan foto bukti (Bab 18 spesifikasi)
   ------------------------------------------------------------
   Dua mode (pilihan Administrator di Pengaturan Sistem):
   - 'inline'  : foto dikompresi lalu disimpan sebagai dokumen
                 Firestore (koleksi `photos`). Berjalan penuh di
                 paket gratis. Cocok untuk tahap uji coba.
   - 'storage' : Firebase Storage (butuh paket Blaze untuk bucket
                 baru; kuota gratis tetap tersedia di Blaze).
   Metadata selalu dicatat di `storage_metadata`.
   ============================================================ */

import {
  doc, addDoc, getDoc, setDoc, serverTimestamp, collection,
  getDocs, query, limit, deleteDoc
} from '../core/firebase.js';
import { db, storage, ref, uploadBytes, getDownloadURL, deleteObject } from '../core/firebase.js';
import { state } from '../core/state.js';

export const KIND_LABEL = {
  CHECKIN: 'Check-in',
  CHECKOUT: 'Check-out',
  CHECKLIST: 'Bukti Checklist',
  INCIDENT: 'Dokumentasi Kejadian',
  TASK: 'Bukti Tugas Tambahan',
  AVATAR: 'Foto Profil',
  LOGO: 'Logo Lembaga'
};

const blobToBase64 = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = rej;
  r.readAsDataURL(blob);
});

/**
 * Simpan foto bukti.
 * @param {Blob} blob hasil kamera (JPEG terkompresi)
 * @param {{kind: string, scheduleId?: string, uid?: string}} meta
 * @returns {object} photoMeta {id, mode, size, kind, path|inlineId}
 */
export async function savePhoto(blob, { kind = 'CHECKLIST', scheduleId = '', uid } = {}) {
  const owner = uid || state.user.uid;
  const size = blob.size;
  if (size > 900_000) throw new Error('Ukuran foto terlalu besar setelah kompresi.');

  const mode = state.settings.storageMode === 'storage' && storage ? 'storage' : 'inline';
  const id = doc(collection(db, 'storage_metadata')).id;

  if (mode === 'storage') {
    const path = `evidence/${kind.toLowerCase()}/${owner}/${id}.jpg`;
    await uploadBytes(ref(storage, path), blob, {
      contentType: 'image/jpeg',
      customMetadata: { kind, owner: owner, scheduleId: scheduleId || '' }
    });
    await addDoc(collection(db, 'storage_metadata'), {
      id, kind, mode: 'storage', path,
      scheduleId: scheduleId || '', uid: owner,
      size, mime: 'image/jpeg',
      createdAt: serverTimestamp(), createdBy: state.user?.uid || owner
    });
    return { id, mode, path, size, kind };
  }

  // Mode inline: simpan byte di koleksi `photos` (dibatasi aksesnya via rules)
  const dataUrl = await blobToBase64(blob);
  await setDoc(doc(db, 'photos', id), {
    data: dataUrl, mime: 'image/jpeg', size,
    owner, createdAt: serverTimestamp()
  });
  await addDoc(collection(db, 'storage_metadata'), {
    id, kind, mode: 'inline', inlineId: id,
    scheduleId: scheduleId || '', uid: owner,
    size, mime: 'image/jpeg',
    createdAt: serverTimestamp(), createdBy: state.user?.uid || owner
  });
  return { id, mode, inlineId: id, size, kind };
}

/** Ambil sumber gambar (data URL atau URL Storage) untuk ditampilkan. */
export async function getPhotoSrc(photoMeta) {
  if (!photoMeta) return null;
  if (photoMeta.mode === 'storage') {
    return await getDownloadURL(ref(storage, photoMeta.path));
  }
  const snap = await getDoc(doc(db, 'photos', photoMeta.inlineId || photoMeta.id));
  return snap.exists() ? snap.data().data : null;
}

/** Hapus foto beserta metadata (pembersihan oleh admin). */
export async function deletePhoto(photoMeta) {
  if (!photoMeta) return;
  if (photoMeta.mode === 'storage' && storage) {
    await deleteObject(ref(storage, photoMeta.path)).catch(() => {});
  } else {
    try { await deleteDoc(doc(db, 'photos', photoMeta.inlineId || photoMeta.id)); } catch (e) { console.warn(e.code); }
  }
  try { await deleteDoc(doc(db, 'storage_metadata', photoMeta.id || photoMeta.metaId || '')); } catch (e) { console.warn(e.code); }
}

/** Rekap penggunaan penyimpanan dari storage_metadata (monitoring admin). */
export async function storageUsage() {
  const snap = await getDocs(query(collection(db, 'storage_metadata'), limit(2000)));
  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const total = rows.reduce((a, r) => a + (r.size || 0), 0);
  const byKind = {};
  for (const r of rows) {
    byKind[r.kind] = byKind[r.kind] || { count: 0, size: 0 };
    byKind[r.kind].count += 1;
    byKind[r.kind].size += r.size || 0;
  }
  const capBytes = (state.settings.storageMode === 'storage' && storage)
    ? 5 * 1024 * 1024 * 1024      // kuota gratis Storage di Blaze
    : 1024 * 1024 * 1024;         // kuota gratis Firestore 1 GiB
  return { count: rows.length, total, byKind, capBytes, rows };
}
