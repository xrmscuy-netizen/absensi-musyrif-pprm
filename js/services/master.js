/* ============================================================
   services/master.js — Lokasi, Shift, Template Checklist,
   dan Asisten Setup Awal (konfigurasi standar, dibuat manual
   oleh Administrator sesuai Bab 8 & 7 spesifikasi)
   ============================================================ */

import {
  collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, where, limit, serverTimestamp
} from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { state } from '../core/state.js';
import { logAudit } from './audit.js';

/* ---------------- LOKASI ---------------- */

export async function fetchLocations({ includeInactive = true } = {}) {
  const snap = await getDocs(query(collection(db, 'locations'), limit(300)));
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (!includeInactive) rows = rows.filter(r => r.active !== false);
  rows.sort((a, b) => (a.region || '').localeCompare(b.region || '') || (a.name || '').localeCompare(b.name || ''));
  return rows;
}

export async function createLocation({ name, region, type, complex = '', description = '' }) {
  const refDoc = await addDoc(collection(db, 'locations'), {
    name, region, type, complex,
    description,
    active: true,
    createdAt: serverTimestamp(), createdBy: state.user.uid,
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  });
  await logAudit('CREATE', 'location', refDoc.id, { name, region, type });
  return refDoc.id;
}

export async function updateLocation(id, partial) {
  await updateDoc(doc(db, 'locations', id), { ...partial, updatedAt: serverTimestamp(), updatedBy: state.user.uid });
  await logAudit('UPDATE', 'location', id, partial);
}

/** Hapus permanen hanya untuk lokasi tanpa riwayat jadwal (dicek UI). */
export async function deleteLocationIfUnused(id) {
  const sched = await getDocs(query(collection(db, 'schedules'), where('locationId', '==', id), limit(1)));
  if (!sched.empty) {
    throw new Error('Lokasi memiliki riwayat jadwal dan tidak boleh dihapus permanen. Nonaktifkan saja.');
  }
  await deleteDoc(doc(db, 'locations', id));
  await logAudit('DELETE', 'location', id);
}

/* ---------------- SHIFT ---------------- */

export async function fetchShifts({ includeInactive = true } = {}) {
  const snap = await getDocs(query(collection(db, 'shifts'), limit(100)));
  let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (!includeInactive) rows = rows.filter(r => r.active !== false);
  rows.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
  return rows;
}

export async function createShift({ name, region, type, startTime, endTime, note = '' }) {
  const refDoc = await addDoc(collection(db, 'shifts'), {
    name, region, type, startTime, endTime, note,
    overnight: endTime < startTime, // shift melewati tengah malam (mis. 22:00–06:00)
    active: true,
    createdAt: serverTimestamp(), createdBy: state.user.uid,
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  });
  await logAudit('CREATE', 'shift', refDoc.id, { name, startTime, endTime });
  return refDoc.id;
}

export async function updateShift(id, partial) {
  const data = { ...partial, updatedAt: serverTimestamp(), updatedBy: state.user.uid };
  if (typeof partial.startTime === 'string' && typeof partial.endTime === 'string') {
    data.overnight = partial.endTime < partial.startTime;
  }
  await updateDoc(doc(db, 'shifts', id), data);
  await logAudit('UPDATE', 'shift', id, partial);
}

export async function deleteShiftIfUnused(id) {
  const sched = await getDocs(query(collection(db, 'schedules'), where('shiftId', '==', id), limit(1)));
  if (!sched.empty) {
    throw new Error('Shift memiliki riwayat jadwal dan tidak boleh dihapus permanen. Nonaktifkan saja.');
  }
  await deleteDoc(doc(db, 'shifts', id));
  await logAudit('DELETE', 'shift', id);
}

/* ---------------- TEMPLATE CHECKLIST ---------------- */

export async function fetchTemplates() {
  const snap = await getDocs(query(collection(db, 'checklist_templates'), limit(100)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/** Buat / perbarui template checklist terhubung ke shift. */
export async function upsertTemplate({ id = null, name, shiftId = '', items }) {
  const data = {
    name, shiftId,
    items: items.map((it, i) => ({ id: it.id || `it${i + 1}`, label: it.label, requiresPhoto: true })),
    updatedAt: serverTimestamp(), updatedBy: state.user.uid
  };
  if (id) {
    await updateDoc(doc(db, 'checklist_templates', id), data);
    await logAudit('UPDATE', 'checklist_template', id, { name });
    return id;
  }
  data.createdAt = serverTimestamp();
  data.createdBy = state.user.uid;
  const refDoc = await addDoc(collection(db, 'checklist_templates'), data);
  await logAudit('CREATE', 'checklist_template', refDoc.id, { name });
  return refDoc.id;
}

/* ---------------- ASISTEN SETUP AWAL ---------------- */
/* Semua pembuatan dilakukan ATAS TINDAKAN EKSPLISIT administrator —
   aplikasi tidak pernah menanam data operasional secara otomatis. */

const STANDARD_SHIFTS = [
  {
    name: 'Shift MTs', region: 'TIMUR', type: 'MTS',
    startTime: '13:00', endTime: '17:00',
    checklist: [
      'Mengondisikan makan siang',
      'Mengondisikan jamaah salat Asar',
      'Mengondisikan mengaji setelah Asar'
    ]
  },
  {
    name: 'Shift MA/LBM 1', region: 'SELATAN_BARAT', type: 'MA_LBM',
    startTime: '14:00', endTime: '22:00',
    checklist: [
      'Mengondisikan jamaah salat Asar',
      'Mengondisikan mengaji setelah Asar',
      'Mengondisikan jamaah salat Magrib',
      'Mengondisikan mengaji setelah Magrib',
      'Mengondisikan jamaah salat Isya',
      'Memastikan santri makan malam',
      'Mengondisikan kegiatan mengaji malam'
    ]
  },
  {
    name: 'Shift MA/LBM 2 (Malam)', region: 'SELATAN_BARAT', type: 'MA_LBM',
    startTime: '22:00', endTime: '06:00',
    checklist: [
      'Memastikan santri beristirahat atau tidur malam',
      'Mengondisikan jamaah salat Subuh'
    ]
  }
];

const STANDARD_LOCATIONS = [
  { name: 'Kompleks A (MTs)', region: 'TIMUR', type: 'MTS', complex: 'A', description: 'Kompleks A — kelompok Timur (MTs)' },
  { name: 'Kompleks B (MTs)', region: 'TIMUR', type: 'MTS', complex: 'B', description: 'Kompleks B — kelompok Timur (MTs)' },
  { name: 'Kompleks C (MTs)', region: 'TIMUR', type: 'MTS', complex: 'C', description: 'Kompleks C — kelompok Timur (MTs)' },
  { name: 'MA', region: 'SELATAN_BARAT', type: 'MA_LBM', complex: '', description: 'Madrasah Aliyah — kelompok Selatan/Barat' },
  { name: 'LBM', region: 'SELATAN_BARAT', type: 'MA_LBM', complex: '', description: 'Lembaga Bahwoel Mabsouth — kelompok Selatan/Barat' }
];

/** Cek lokasi/shift dengan nama sama agar asisten tidak membuat duplikat. */
async function existsByName(col, name) {
  const snap = await getDocs(query(collection(db, col), where('name', '==', name), limit(1)));
  return !snap.empty;
}

export async function getSetupAssistantStatus() {
  const [shifts, locs, templates] = await Promise.all([fetchShifts(), fetchLocations(), fetchTemplates()]);
  return {
    shiftNames: shifts.map(s => s.name),
    locationNames: locs.map(l => l.name),
    templateShiftIds: templates.map(t => t.shiftId),
    shifts, locs, templates
  };
}

/**
 * Buat shift standar + template checklist-nya (satu tombol = satu shift).
 * Mengembalikan daftar yang berhasil dibuat.
 */
export async function createStandardShift(shiftIndex) {
  const def = STANDARD_SHIFTS[shiftIndex];
  if (!def) throw new Error('Definisi shift tidak ditemukan.');
  if (await existsByName('shifts', def.name)) throw new Error(`Shift "${def.name}" sudah ada.`);
  const shiftId = await createShift(def);
  await upsertTemplate({ name: `Checklist ${def.name}`, shiftId, items: def.checklist.map(label => ({ label })) });
  return { shiftId, def };
}

/** Buat lokasi standar (satu tombol = satu lokasi). */
export async function createStandardLocation(index) {
  const def = STANDARD_LOCATIONS[index];
  if (!def) throw new Error('Definisi lokasi tidak ditemukan.');
  if (await existsByName('locations', def.name)) throw new Error(`Lokasi "${def.name}" sudah ada.`);
  return createLocation(def);
}

export { STANDARD_SHIFTS, STANDARD_LOCATIONS };
