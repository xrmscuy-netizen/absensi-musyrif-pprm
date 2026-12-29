/* ============================================================
   services/journal.js — Lookbook & Laporan Kejadian (Bab 13-14)
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc,
  query, where, limit, serverTimestamp
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state, isAdmin, isKoordinator } from '../core/state.js';
import { logAudit } from './audit.js';
import { savePhoto } from './photos.js';

/* ---------------- LOOKBOOK ---------------- */

/** ID dokumen = ID jadwal → satu lookbook per jadwal. */
export async function getLookbook(scheduleId) {
  const snap = await getDoc(doc(db, 'lookbooks', scheduleId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Isi lookbook setelah shift.
 * @param {object} schedule jadwal terhidrasi
 * @param {boolean} hasIncident
 * @param {string|null} nihilNote keterangan bila nihil
 */
export async function saveLookbook(schedule, hasIncident, nihilNote = '') {
  const docRef = doc(db, 'lookbooks', schedule.id);
  const existing = await getDoc(docRef);
  if (existing.exists()) throw new Error('Lookbook jadwal ini sudah diisi.');
  await setDoc(docRef, {
    id: schedule.id,
    scheduleId: schedule.id,
    uid: state.user.uid,
    date: schedule.date,
    shiftId: schedule.shiftId,
    locationId: schedule.locationId,
    hasIncident: !!hasIncident,
    status: 'SUDAH',
    nihilNote: hasIncident ? '' : (nihilNote || '').trim(),
    createdAt: serverTimestamp(),
    createdBy: state.user.uid
  });
  await logAudit('CREATE', 'lookbook', schedule.id, { hasIncident: !!hasIncident });
  return true;
}

export async function fetchLookbooks({ start = '', end = '', uid = '', max = 500 } = {}) {
  let q = collection(db, 'lookbooks');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else if (uid) q = query(q, where('uid', '==', uid), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid && start) rows = rows.filter(r => r.uid === uid);
  return rows;
}

/* ---------------- LAPORAN KEJADIAN ---------------- */

/**
 * Buat laporan kejadian. `data` berisi field sesuai kategori,
 * `photos` array of photoMeta.
 */
export async function createIncident({ category, scheduleId = '', dateKey, data, photos = [] }) {
  if (!category) throw new Error('Kategori laporan wajib dipilih.');
  const refDoc = await addDoc(collection(db, 'incident_reports'), {
    category,
    scheduleId,
    date: dateKey,
    uid: state.user.uid,
    data,
    photos,
    createdAt: serverTimestamp(),
    createdBy: state.user.uid
  });
  await logAudit('CREATE', 'incident', refDoc.id, { category, date: dateKey });
  return refDoc.id;
}

export async function fetchIncidents({ start = '', end = '', uid = '', category = '', max = 300 } = {}) {
  let q = collection(db, 'incident_reports');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid) rows = rows.filter(r => r.uid === uid);
  if (category) rows = rows.filter(r => r.category === category);
  rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return rows;
}

export async function getIncident(id) {
  const snap = await getDoc(doc(db, 'incident_reports', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Tindak lanjut oleh admin/koordinator. */
export async function addIncidentFollowUp(id, followUp) {
  await updateDoc(doc(db, 'incident_reports', id), {
    followUp: {
      by: state.profile?.name || state.user.uid,
      byUid: state.user.uid,
      note: followUp,
      at: serverTimestamp()
    },
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  });
  await logAudit('UPDATE', 'incident', id, { followUp });
}
