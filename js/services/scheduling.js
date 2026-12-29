/* ============================================================
   services/scheduling.js — Ketersediaan bulanan & penjadwalan
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, limit, serverTimestamp, orderBy
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state } from '../core/state.js';
import { logAudit } from './audit.js';
import { notify, notifyMany } from './notify.js';
import { monthBounds, monthKeyOf, todayKey } from '../core/time.js';
import { SCHEDULE_STATUS, REGION_LABEL } from '../constants.js';

/* ---------------- KETERSEDIAAN BULANAN ---------------- */

/** Kirim/ubah ketersediaan bulanan musyrif.
 * @param {string} uid
 * @param {string} month 'YYYY-MM'
 * @param {Object} dates  map dateKey → [shiftId,...]
 */
export async function submitAvailability(uid, month, dates) {
  const id = `${uid}_${month}`;
  const refDoc = doc(db, 'availability', id);
  await setDoc(refDoc, {
    id, uid, month, dates,
    submittedAt: serverTimestamp(),
    submittedBy: state.user.uid,
    late: isAvailabilityLate(month),
    updatedAt: serverTimestamp()
  }, { merge: true });
  return id;
}

export function isAvailabilityLate(month) {
  const deadline = Number(state.settings.availabilityDeadlineDay || 25);
  const now = new Date();
  const nowMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return month === nowMonth ? now.getDate() > deadline : false;
}

export async function getAvailability(uid, month) {
  const snap = await getDoc(doc(db, 'availability', `${uid}_${month}`));
  return snap.exists() ? snap.data() : null;
}

export async function fetchMonthAvailability(month) {
  const snap = await getDocs(query(collection(db, 'availability'), where('month', '==', month), limit(500)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/* ---------------- JADWAL ---------------- */

/** Ambil jadwal dalam rentang tanggal (filter lain dilakukan di klien
 *  agar tidak memerlukan composite index). */
export async function fetchSchedules({ start, end, uid = '', locationId = '', shiftId = '', region = '', max = 1000 } = {}) {
  const parts = [];
  let q = collection(db, 'schedules');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else if (start) q = query(q, where('date', '==', start), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid) rows = rows.filter(r => r.musyrifUid === uid || r.actualUid === uid);
  if (locationId) rows = rows.filter(r => r.locationId === locationId);
  if (shiftId) rows = rows.filter(r => r.shiftId === shiftId);
  if (region) rows = rows.filter(r => r.region === region);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows;
}

export async function getSchedule(id) {
  const snap = await getDoc(doc(db, 'schedules', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Buat jadwal (DRAFT). */
export async function createSchedule({ dateKey, locationId, shiftId, region, musyrifUid, note = '' }) {
  const refDoc = await addDoc(collection(db, 'schedules'), {
    date: dateKey,
    locationId, shiftId, region,
    musyrifUid,
    actualUid: '',
    status: SCHEDULE_STATUS.DRAFT,
    note,
    editHistory: [],
    createdAt: serverTimestamp(), createdBy: state.user.uid,
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  });
  await logAudit('CREATE', 'schedule', refDoc.id, { date: dateKey, locationId, shiftId, musyrifUid });
  return refDoc.id;
}

/** Ubah jadwal dengan riwayat perubahan. */
export async function updateSchedule(id, partial, before) {
  const historyEntry = {
    at: new Date().toISOString(),
    by: state.profile?.name || state.user.uid,
    changed: Object.keys(partial).join(', '),
    before: { musyrifUid: before?.musyrifUid, date: before?.date, shiftId: before?.shiftId, locationId: before?.locationId }
  };
  const data = { ...partial, updatedAt: serverTimestamp(), updatedBy: state.user.uid };
  data.editHistory = [...(before?.editHistory || []).slice(-19), historyEntry];
  await updateDoc(doc(db, 'schedules', id), data);
  await logAudit('UPDATE', 'schedule', id, partial);

  // Notifikasi bila pelaksana berubah
  if (partial.musyrifUid && partial.musyrifUid !== before?.musyrifUid) {
    await notify(partial.musyrifUid, 'JADWAL_BARU', 'Jadwal baru',
      `Anda ditetapkan pada jadwal ${before?.date || partial.date || ''}. Buka menu Jadwal untuk melihat rincian.`, `/schedule?id=${id}`);
  }
}

/** Terbitkan satu/semua jadwal DRAFT pada satu tanggal + lokasi + shift. */
export async function publishSchedules(ids) {
  for (const id of ids) {
    const s = await getSchedule(id);
    if (!s || s.status !== SCHEDULE_STATUS.DRAFT) continue;
    await updateDoc(doc(db, 'schedules', id), {
      status: SCHEDULE_STATUS.DITERBITKAN,
      publishedAt: serverTimestamp(),
      publishedBy: state.user.uid,
      updatedAt: serverTimestamp(), updatedBy: state.user.uid
    });
    await notify(s.musyrifUid, 'JADWAL_BARU', 'Jadwal diterbitkan',
      `Jadwal tugas ${s.date} telah diterbitkan. Buka menu Jadwal untuk melihat rincian.`, `/schedule?id=${id}`);
    await logAudit('PUBLISH', 'schedule', id, { date: s.date });
  }
}

export async function deleteDraftSchedule(id) {
  await deleteDoc(doc(db, 'schedules', id));
  await logAudit('DELETE', 'schedule', id);
}

/** Terapkan penggantian pelaksana pada jadwal. */
export async function applyReplacementToSchedule(scheduleId, replacementUid, meta = {}) {
  await updateDoc(doc(db, 'schedules', scheduleId), {
    actualUid: replacementUid,
    replacedFrom: meta.originalUid || '',
    replacementId: meta.replacementId || '',
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  });
  await notify(replacementUid, 'PENGGANTI', 'Anda ditetapkan sebagai pengganti',
    `Anda menjadi pelaksana jadwal pengganti (${meta.date || ''}). Buka detail jadwal untuk rincian.`, `/schedule?id=${scheduleId}`);
  await logAudit('REPLACE', 'schedule', scheduleId, { replacementUid });
}

/** Slot terisi? (untuk peringatan duplikasi slot) */
export async function fetchSchedulesForDate(dateKey) {
  const snap = await getDocs(query(collection(db, 'schedules'), where('date', '==', dateKey), limit(300)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
