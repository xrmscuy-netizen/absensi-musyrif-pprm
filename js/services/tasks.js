/* ============================================================
   services/tasks.js — Tugas tambahan MTs (Bab 12 spesifikasi)
   ============================================================ */

import {
  collection, doc, getDoc, getDocs, addDoc, updateDoc,
  query, where, limit, serverTimestamp, orderBy
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state } from '../core/state.js';
import { logAudit } from './audit.js';
import { notify } from './notify.js';
import { savePhoto } from './photos.js';
import { TASK_STATUS } from '../constants.js';

export async function createTask({ title, description, dateKey, uid, checklist }) {
  const refDoc = await addDoc(collection(db, 'individual_tasks'), {
    title, description,
    date: dateKey,
    uid,                       // penerima tugas (satu musyrif per tugas)
    region: 'MTS',
    checklist: checklist.map((label, i) => ({ id: `t${i + 1}`, label })),
    itemResults: {},
    status: TASK_STATUS.BELUM_DIKERJAKAN,
    createdAt: serverTimestamp(), createdBy: state.user.uid,
    updatedAt: serverTimestamp()
  });
  await notify(uid, 'TUGAS_TAMBAHAN', 'Tugas tambahan baru',
    `"${title}" — ${dateKey}. Buka menu Tugas Tambahan untuk rincian.`, '/my-tasks');
  await logAudit('CREATE', 'individual_task', refDoc.id, { title, uid, date: dateKey });
  return refDoc.id;
}

export async function getTask(id) {
  const snap = await getDoc(doc(db, 'individual_tasks', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchTasks({ uid = '', start = '', end = '', max = 500 } = {}) {
  let q = collection(db, 'individual_tasks');
  if (start && end) q = query(q, where('date', '>=', start), where('date', '<=', end), limit(max));
  else if (uid) q = query(q, where('uid', '==', uid), limit(max));
  else q = query(q, limit(max));
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (uid && start) rows = rows.filter(r => r.uid === uid);
  rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return rows;
}

/** Simpan hasil satu item tugas (musyrif pemilik). Foto wajib bila selesai. */
export async function saveTaskItem(taskId, itemId, status, blob = null) {
  const task = await getTask(taskId);
  if (!task) throw new Error('Tugas tidak ditemukan.');
  if (task.uid !== state.user.uid && !(state.profile?.role === 'admin' || state.profile?.role === 'koordinator')) {
    throw new Error('Anda tidak berwenang mengubah tugas ini.');
  }
  if (status === 'SELESAI' && !blob && !task.itemResults?.[itemId]?.photo) {
    throw new Error('Item yang selesai wajib disertai foto bukti.');
  }
  let photoMeta = null;
  if (blob) photoMeta = await savePhoto(blob, { kind: 'TASK', scheduleId: '' });
  const item = {
    status,
    by: state.user.uid,
    at: serverTimestamp(),
    ...(photoMeta ? { photo: photoMeta } : {})
  };
  const nextResults = { ...(task.itemResults || {}), [itemId]: item };
  const done = Object.values(nextResults).filter(v => v.status === 'SELESAI').length;
  const skipped = Object.values(nextResults).filter(v => v.status === 'DILEWATI').length;
  const total = task.checklist?.length || 0;
  let overall = TASK_STATUS.DALAM_PROSES;
  if (done + skipped >= total && total > 0) {
    overall = done >= total ? TASK_STATUS.SELESAI : TASK_STATUS.SELESAI;
    // seluruh item ditangani; jika ada yang dilewati tetap 'SELESAI' dengan catatan
    if (skipped > 0 && done < total) overall = TASK_STATUS.SELESAI;
  }
  await updateDoc(doc(db, 'individual_tasks', taskId), {
    itemResults: nextResults,
    status: overall,
    progress: { done, skipped, total },
    updatedAt: serverTimestamp()
  });
  return photoMeta;
}

/** Koordinator menandai tugas keseluruhan dilewati / mengubah status. */
export async function setTaskStatus(taskId, status, note = '') {
  await updateDoc(doc(db, 'individual_tasks', taskId), {
    status,
    note: note || '',
    updatedBy: state.user.uid,
    updatedAt: serverTimestamp()
  });
  await logAudit('UPDATE', 'individual_task', taskId, { status });
}

export function taskProgress(task) {
  const total = task.checklist?.length || 0;
  const done = Object.values(task.itemResults || {}).filter(v => v.status === 'SELESAI').length;
  const skipped = Object.values(task.itemResults || {}).filter(v => v.status === 'DILEWATI').length;
  return { total, done, skipped, pending: total - done - skipped };
}
