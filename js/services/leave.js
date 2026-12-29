/* ============================================================
   services/leave.js — Izin & penggantian jadwal (Bab 15 spesifikasi)
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc,
  query, where, limit, serverTimestamp
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state } from '../core/state.js';
import { logAudit } from './audit.js';
import { notify } from './notify.js';
import { applyReplacementToSchedule } from './scheduling.js';
import { savePhoto } from './photos.js';
import { LEAVE_STATUS } from '../constants.js';

/* ---------------- PENGAJUAN IZIN ---------------- */

export async function createLeaveRequest({ dateKey, shiftId, scheduleId = '', reason, note = '', blob = null }) {
  let attachment = null;
  if (blob) attachment = await savePhoto(blob, { kind: 'INCIDENT', scheduleId });
  const refDoc = await addDoc(collection(db, 'leave_requests'), {
    uid: state.user.uid,
    date: dateKey,
    shiftId,
    scheduleId,
    reason: reason.trim(),
    note: (note || '').trim(),
    attachment,
    status: LEAVE_STATUS.MENUNGGU,
    createdAt: serverTimestamp(),
    createdBy: state.user.uid
  });
  await logAudit('CREATE', 'leave_request', refDoc.id, { date: dateKey, shiftId });
  return refDoc.id;
}

export async function getLeave(id) {
  const snap = await getDoc(doc(db, 'leave_requests', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchLeaves({ uid = '', status = '', start = '', end = '', max = 500 } = {}) {
  let q = collection(db, 'leave_requests');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else if (uid) q = query(q, where('uid', '==', uid), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid && start) rows = rows.filter(r => r.uid === uid);
  if (status) rows = rows.filter(r => r.status === status);
  rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  return rows;
}

/** Kumpulan izin disetujui → key `${uid}|${date}|${shiftId}` (dipakai mesin status). */
export async function fetchApprovedLeaveKeys({ start = '', end = '' } = {}) {
  let q = collection(db, 'leave_requests');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(500));
  else q = query(q, limit(500));
  const snap = await getDocs(q);
  const set = new Set();
  snap.docs.forEach(d => {
    const r = d.data();
    if (r.status === LEAVE_STATUS.DISETUJUI) set.add(`${r.uid}|${r.date}|${r.shiftId}`);
  });
  return set;
}

/* ---------------- PENYETUJUAN / PENOLAKAN ---------------- */

export async function reviewLeave(leaveId, decision, reviewNote = '') {
  const leave = await getLeave(leaveId);
  if (!leave) throw new Error('Pengajuan izin tidak ditemukan.');
  if (leave.status !== LEAVE_STATUS.MENUNGGU) throw new Error('Pengajuan ini sudah diproses.');

  await updateDoc(doc(db, 'leave_requests', leaveId), {
    status: decision,
    reviewNote: reviewNote || '',
    reviewedBy: state.user.uid,
    reviewedByName: state.profile?.name || '',
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  if (decision === LEAVE_STATUS.DISETUJUI) {
    await notify(leave.uid, 'IZIN_SETUJUI', 'Izin disetujui',
      `Pengajuan izin ${leave.date} telah disetujui.`, '/leaves');
    // Buat catatan absensi berstatus IZIN agar status final konsisten
    if (leave.scheduleId) {
      await setDoc(doc(db, 'attendances', leave.scheduleId), {
        scheduleId: leave.scheduleId, uid: leave.uid, plannedUid: leave.uid,
        date: leave.date, locationId: '', shiftId: leave.shiftId,
        status: 'IZIN', checkInStatus: null,
        finalizedAt: serverTimestamp(), finalizedBy: state.user.uid,
        createdAt: serverTimestamp(), createdBy: state.user.uid
      }, { merge: true });
    }
  } else {
    await notify(leave.uid, 'IZIN_TOLAK', 'Izin ditolak',
      `Pengajuan izin ${leave.date} ditolak.${reviewNote ? ' Catatan: ' + reviewNote : ''}`, '/leaves');
  }
  await logAudit(decision === LEAVE_STATUS.DISETUJUI ? 'APPROVE' : 'REJECT', 'leave_request', leaveId, { reviewNote });
}

/* ---------------- PENGGANTIAN JADWAL ---------------- */

/**
 * Tunjuk musyrif pengganti untuk sebuah izin yang disetujui.
 * Mencatat: musyrif utama, pengganti, jadwal asli, waktu, petugas, alasan.
 * Beban rencana (musyrifUid) tetap; pelaksana nyata (actualUid) berubah.
 */
export async function assignReplacement({ leaveId, scheduleId, originalUid, replacementUid, reason }) {
  if (!replacementUid) throw new Error('Pilih musyrif pengganti.');
  const refDoc = await addDoc(collection(db, 'replacements'), {
    leaveId: leaveId || '',
    originalScheduleId: scheduleId,
    originalUid,
    replacementUid,
    reason: reason || '',
    approvedBy: state.user.uid,
    approvedByName: state.profile?.name || '',
    approvedAt: serverTimestamp(),
    createdAt: serverTimestamp()
  });
  await applyReplacementToSchedule(scheduleId, replacementUid, {
    originalUid, replacementId: refDoc.id, date: ''
  });
  // Tandai absensi musyrif utama sebagai DIGANTIKAN (bila belum ada catatan)
  const existing = await getDoc(doc(db, 'attendances', scheduleId));
  if (!existing.exists()) {
    await setDoc(doc(db, 'attendances', scheduleId), {
      scheduleId, uid: originalUid, plannedUid: originalUid,
      status: 'DIGANTIKAN', checkInStatus: null,
      finalizedAt: serverTimestamp(), finalizedBy: state.user.uid,
      createdAt: serverTimestamp(), createdBy: state.user.uid
    }, { merge: true });
  }
  await notify(originalUid, 'PENGGANTI', 'Jadwal digantikan',
    'Jadwal Anda telah dialihkan ke musyrif pengganti. Lihat menu Penggantian Jadwal.', '/leaves');
  await logAudit('REPLACE', 'replacement', refDoc.id, { scheduleId, originalUid, replacementUid });
  return refDoc.id;
}

export async function fetchReplacements({ max = 300 } = {}) {
  const snap = await getDocs(query(collection(db, 'replacements'), limit(max)));
  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  rows.sort((a, b) => (b.approvedAt?.seconds || 0) - (a.approvedAt?.seconds || 0));
  return rows;
}
