/* ============================================================
   services/notify.js — Notifikasi aplikasi (Bab 22 spesifikasi)
   ============================================================ */

import { collection, doc, addDoc, getDocs, query, where, orderBy, limit, updateDoc, onSnapshot, writeBatch, serverTimestamp } from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state, emitStateEvent } from '../core/state.js';

/** Kirim notifikasi ke satu pengguna. */
export async function notify(uid, type, title, body, link = '') {
  if (!uid || state.settings.notificationsEnabled === false) return;
  try {
    await addDoc(collection(db, 'notifications'), {
      uid, type, title, body, link,
      read: false,
      createdAt: serverTimestamp(),
      createdBy: state.user?.uid || null
    });
    if (uid === state.user?.uid) refreshUnread();
  } catch (e) { console.warn('Notifikasi gagal:', e?.code); }
}

/** Kirim ke beberapa pengguna sekaligus. */
export async function notifyMany(uids, type, title, body, link = '') {
  const uniq = [...new Set(uids.filter(Boolean))];
  for (const uid of uniq) await notify(uid, type, title, body, link);
}

/** Kirim hanya bila belum ada notifikasi sejenis untuk penerima+tautan
 *  (dipakai untuk pengingat periodik seperti Lookbook). */
export async function notifyOnce(uid, type, title, body, link = '') {
  if (!uid) return;
  try {
    const q = query(collection(db, 'notifications'), where('uid', '==', uid), where('type', '==', type), limit(80));
    const snap = await getDocs(q);
    if (snap.docs.some(d => d.data().link === link)) return;
    await notify(uid, type, title, body, link);
  } catch (e) { console.warn('notifyOnce:', e?.code); }
}

/** Langganan jumlah belum dibaca (waktu nyata). */
export function subscribeUnread() {
  if (!state.user) return () => {};
  const q = query(collection(db, 'notifications'), where('uid', '==', state.user.uid), where('read', '==', false), limit(50));
  return onSnapshot(q, snap => {
    state.unreadCount = snap.size;
    emitStateEvent('unread', snap.size);
  }, err => console.warn('unread listener:', err.code));
}

export async function refreshUnread() {
  if (!state.user) { state.unreadCount = 0; return; }
  const q = query(collection(db, 'notifications'), where('uid', '==', state.user.uid), where('read', '==', false), limit(50));
  const snap = await getDocs(q);
  state.unreadCount = snap.size;
  emitStateEvent('unread', snap.size);
}

/** Daftar notifikasi pengguna (terbaru dulu). */
export async function fetchNotifications(max = 100) {
  const q = query(collection(db, 'notifications'), where('uid', '==', state.user.uid), orderBy('createdAt', 'desc'), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function markRead(id) {
  await updateDoc(doc(db, 'notifications', id), { read: true, readAt: serverTimestamp() });
}

export async function markAllRead() {
  const q = query(collection(db, 'notifications'), where('uid', '==', state.user.uid), where('read', '==', false), limit(300));
  const snap = await getDocs(q);
  const batch = writeBatch(db);
  snap.docs.forEach(d => batch.update(d.ref, { read: true, readAt: serverTimestamp() }));
  await batch.commit();
  state.unreadCount = 0;
  emitStateEvent('unread', 0);
}
