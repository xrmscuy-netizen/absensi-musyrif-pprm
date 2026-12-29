/* ============================================================
   services/audit.js — Audit log (Bab 20 spesifikasi)
   ============================================================ */

import { collection, doc, addDoc, getDocs, query, where, orderBy, limit, serverTimestamp } from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state } from '../core/state.js';

/** Catat aktivitas ke audit_logs. Tidak pernah melempar error
 *  ke pemanggil (kegagalan log tidak boleh menggagalkan aksi utama). */
export async function logAudit(action, targetType, targetId, detail = {}) {
  try {
    await addDoc(collection(db, 'audit_logs'), {
      action,
      targetType: targetType || '',
      targetId: targetId || '',
      actorUid: state.user?.uid || null,
      actorName: state.profile?.name || null,
      actorRole: state.profile?.role || null,
      detail: JSON.stringify(detail).slice(0, 4000),
      at: serverTimestamp()
    });
  } catch (e) {
    console.warn('Audit log gagal:', e?.code || e?.message);
  }
}

/** Baca audit log (admin/koordinator). Filter opsional. */
export async function fetchAuditLogs({ action, targetId, max = 200 } = {}) {
  const parts = [collection(db, 'audit_logs')];
  let q;
  if (action) {
    q = query(...parts, where('action', '==', action), limit(max));
  } else if (targetId) {
    q = query(...parts, where('targetId', '==', targetId), limit(max));
  } else {
    q = query(...parts, orderBy('at', 'desc'), limit(max));
  }
  const snap = await getDocs(q);
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (action && targetId) rows = rows.filter(r => r.targetId === targetId);
  return rows;
}
