/* ============================================================
   services/attendance.js — Absensi dua tahap, checklist shift,
   koreksi, dan finalisasi status otomatis (Bab 10-11 spesifikasi)
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc,
  query, where, limit, serverTimestamp, arrayUnion, writeBatch
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state, isAdmin, isKoordinator } from '../core/state.js';
import { logAudit } from './audit.js';
import { savePhoto } from './photos.js';
import { computeCheckInStatus, tsToPseudo, todayKey } from '../core/time.js';
import { isScheduleOver, deriveStatus } from '../core/engine.js';

/* ---------------- CHECK-IN / CHECK-OUT ---------------- */

/** ID dokumen = ID jadwal → absensi ganda mustahil (satu jadwal = satu absensi). */
function attRef(scheduleId) { return doc(db, 'attendances', scheduleId); }

/**
 * Check-in musyrif untuk sebuah jadwal.
 * Waktu resmi = serverTimestamp (jam server). Status terlambat
 * dihitung mesin status saat finalisasi dari nilai server ts.
 * @param {object} schedule dokumen jadwal
 * @param {Blob} blob foto kamera
 */
export async function checkIn(schedule, blob) {
  const exists = await getDoc(attRef(schedule.id));
  if (exists.exists() && exists.data().checkInAt) {
    throw new Error('Anda sudah melakukan check-in pada jadwal ini.');
  }
  const photo = await savePhoto(blob, { kind: 'CHECKIN', scheduleId: schedule.id });
  const now = Date.now();
  // Status awal dihitung dari jam perangkat dikonversi ke dinding WIB —
  // finalisasi tetap memverifikasi ulang memakai serverTimestamp.
  const status = computeCheckInStatus(now, schedule.date, schedule.shift);

  const data = {
    scheduleId: schedule.id,
    uid: state.user.uid,
    plannedUid: schedule.musyrifUid,
    date: schedule.date,
    locationId: schedule.locationId,
    shiftId: schedule.shiftId,
    checkInAt: serverTimestamp(),
    checkInPhoto: photo,
    checkOutAt: null,
    checkOutPhoto: null,
    checkInStatus: status, // 'TEPAT_WAKTU' | 'TERLAMBAT' — dipastikan ulang saat finalisasi
    status: status,        // status keseluruhan; diperbarui mesin finalisasi
    corrections: [],
    createdAt: serverTimestamp(),
    createdBy: state.user.uid
  };
  if (exists.exists()) {
    await updateDoc(attRef(schedule.id), {
      checkInAt: data.checkInAt, checkInPhoto: photo,
      checkInStatus: status, status,
      updatedAt: serverTimestamp()
    });
  } else {
    await setDoc(attRef(schedule.id), data);
  }
  await logAudit('CHECKIN', 'attendance', schedule.id, { date: schedule.date });
  return photo;
}

/**
 * Check-out. Hanya bila sudah check-in. Foto tersimpan terpisah.
 */
export async function checkOut(schedule, blob) {
  const snap = await getDoc(attRef(schedule.id));
  if (!snap.exists() || !snap.data().checkInAt) {
    throw new Error('Check-out hanya dapat dilakukan setelah check-in.');
  }
  if (snap.data().checkOutAt) {
    throw new Error('Jadwal ini sudah di-check-out.');
  }
  const photo = await savePhoto(blob, { kind: 'CHECKOUT', scheduleId: schedule.id });
  await updateDoc(attRef(schedule.id), {
    checkOutAt: serverTimestamp(),
    checkOutPhoto: photo,
    updatedAt: serverTimestamp()
  });
  await logAudit('CHECKOUT', 'attendance', schedule.id, { date: schedule.date });
  return photo;
}

export async function getAttendance(scheduleId) {
  const snap = await getDoc(attRef(scheduleId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchAttendances({ start = '', end = '', uid = '', max = 1000 } = {}) {
  let q = collection(db, 'attendances');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else if (start) q = query(q, where('date', '==', start), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid) rows = rows.filter(r => r.uid === uid || r.plannedUid === uid);
  return rows;
}

/* ---------------- KOREKSI ABSENSI ---------------- */

/**
 * Koreksi oleh admin/koordinator. Riwayat asli tidak pernah dihapus:
 * setiap koreksi ditambahkan ke array `corrections`.
 */
export async function correctAttendance(scheduleId, patch, reason) {
  if (!reason?.trim()) throw new Error('Alasan koreksi wajib diisi.');
  const snap = await getDoc(attRef(scheduleId));
  if (!snap.exists()) throw new Error('Data absensi tidak ditemukan.');
  const before = snap.data();
  const entry = {
    at: new Date().toISOString(),
    by: state.profile?.name || state.user.uid,
    byUid: state.user.uid,
    reason: reason.trim(),
    before: {
      status: before.status || null,
      checkInStatus: null, // dihitung ulang otomatis
      note: before.note || ''
    },
    after: patch
  };
  const data = { ...patch, updatedAt: serverTimestamp(), updatedBy: state.user.uid };
  if (patch.status && !patch.checkInAt) data.status = patch.status;
  await updateDoc(attRef(scheduleId), {
    ...data,
    corrections: arrayUnion(entry)
  });
  await logAudit('CORRECTION', 'attendance', scheduleId, { reason, patch });
}

/* ---------------- FINALISASI STATUS OTOMATIS ---------------- */

/**
 * Finalisasi malas (lazy) yang dipanggil saat dashboard/list dibuka:
 * menandai TIDAK_HADIR / ABSENSI_BELUM_LENGKAP dsb untuk jadwal yang
 * sudah berakhir. Idempotent — hanya menulis bila status berubah.
 * Pada deployment dengan Cloud Functions, finalisasi terjadwal juga
 * berjalan otomatis (opsional; lihat folder functions/).
 */
export async function finalizeOverdue(schedules, shiftsById, ctx = {}) {
  if (!schedules.length) return;
  const leavesByUserDate = ctx.leavesByUserDate || new Map();
  const replacedIds = ctx.replacedIds || new Set();
  const attMap = ctx.attendanceMap || {};
  const batch = writeBatch(db);
  let pending = 0;

  for (const s of schedules) {
    if (s.status !== 'DITERBITKAN') continue;
    const sh = shiftsById[s.shiftId];
    if (!sh || !isScheduleOver(s.date, sh)) continue;
    const att = attMap[s.id];
    const leaveApproved = leavesByUserDate.has(`${s.musyrifUid}|${s.date}|${s.shiftId}`);
    const isReplaced = replacedIds.has(s.id);
    const derived = deriveStatus({
      dateKey: s.date, shift: sh, attendance: att,
      leaveApproved, isReplaced, isOriginal: true
    });
    const status = derived.status;
    // Status sementara (belum berakhir) tidak disimpan
    if (['TERJADWAL', 'BERLANGSUNG'].includes(status)) continue;
    if (att && att.status === status && att.finalizedAt) continue;
    if (!att && ['TIDAK_HADIR'].includes(status)) {
      // Satu jadwal = satu absensi: ID dokumen = ID jadwal (konsisten dengan rules)
      const refDoc = doc(db, 'attendances', s.id);
      batch.set(refDoc, {
        scheduleId: s.id, uid: s.musyrifUid, plannedUid: s.musyrifUid,
        date: s.date, locationId: s.locationId, shiftId: s.shiftId,
        status: 'TIDAK_HADIR', checkInStatus: null,
        finalizedAt: serverTimestamp(), finalizedBy: state.user.uid,
        createdAt: serverTimestamp(), createdBy: state.user.uid
      });
      pending++;
    } else if (att) {
      batch.update(doc(db, 'attendances', s.id), {
        status,
        checkInStatus: derived.checkInStatus || att.checkInStatus || null,
        finalizedAt: serverTimestamp(),
        finalizedBy: state.user.uid,
        updatedAt: serverTimestamp()
      });
      pending++;
    }
  }
  if (pending) {
    await batch.commit();
    await logAudit('FINALIZE', 'attendance', 'batch', { count: pending });
  }
  return pending;
}

/* ---------------- CHECKLIST SHIFT ---------------- */

/** ID dokumen = ID jadwal (satu set checklist per jadwal). */
export async function fetchChecklistResult(scheduleId) {
  const snap = await getDoc(doc(db, 'checklist_results', scheduleId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Simpan satu item checklist.
 * status: 'SELESAI' (wajib foto) | 'DILEWATI' | 'BELUM'
 */
export async function saveChecklistItem(schedule, itemId, status, blob = null) {
  if (status === 'SELESAI' && !blob) {
    throw new Error('Item yang selesai wajib disertai foto bukti.');
  }
  const docRef = doc(db, 'checklist_results', schedule.id);
  const existing = await getDoc(docRef);
  let photoMeta = null;
  if (blob) {
    photoMeta = await savePhoto(blob, { kind: 'CHECKLIST', scheduleId: schedule.id });
  }
  const item = {
    status,
    by: state.user.uid,
    byName: state.profile?.name || '',
    at: serverTimestamp(),
    ...(photoMeta ? { photo: photoMeta } : {})
  };
  await setDoc(docRef, {
    id: schedule.id,
    scheduleId: schedule.id,
    uid: state.user.uid,
    date: schedule.date,
    shiftId: schedule.shiftId,
    items: { [itemId]: item },
    updatedAt: serverTimestamp()
  }, { merge: true });
  return photoMeta;
}

/** Progres checklist: hitung dari template + hasil. */
export function checklistProgress(template, result) {
  const items = template?.items || [];
  const total = items.length;
  let done = 0, skipped = 0;
  for (const it of items) {
    const st = result?.items?.[it.id]?.status;
    if (st === 'SELESAI') done++;
    else if (st === 'DILEWATI') skipped++;
  }
  const pct = total ? Math.round(((done + skipped) / total) * 100) : 0;
  return { total, done, skipped, pending: total - done - skipped, pct };
}

/* ---------------- STATISTIK HARIAN ---------------- */

export function countByStatus(attendances) {
  const c = { TEPAT_WAKTU: 0, TERLAMBAT: 0, TIDAK_HADIR: 0, ABSENSI_BELUM_LENGKAP: 0, IZIN: 0, DIGANTIKAN: 0, SELESAI: 0 };
  for (const a of attendances) if (c[a.status] !== undefined) c[a.status]++;
  return c;
}
