/* ============================================================
   services/reports.js — Laporan PDF & Excel (Bab 17 spesifikasi)
   ------------------------------------------------------------
   Seluruh angka dibangun dari data Firestore nyata. CDN:
   - SheetJS (Excel)  : cdn.jsdelivr.net xlsx 0.18.5
   - jsPDF + autotable: cdn.jsdelivr.net
   ============================================================ */

import { getDocs, query, collection, where, limit } from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { loadScriptOnce, toast } from '../core/ui.js';
import {
  fetchSchedules, fetchMonthAvailability
} from './scheduling.js';
import { fetchAttendances } from './attendance.js';
import { fetchLeaves, fetchReplacements } from './leave.js';
import { fetchTasks } from './tasks.js';
import { fetchLookbooks, fetchIncidents } from './journal.js';
import { deriveStatus } from '../core/engine.js';
import { shiftDurationMin, fmtDateKey, fmtTs } from '../core/time.js';

export const REPORT_TYPES = [
  { id: 'rekap_kehadiran', label: 'Rekap Kehadiran', icon: 'check-circle' },
  { id: 'keterlambatan', label: 'Keterlambatan', icon: 'clock' },
  { id: 'ketidakhadiran', label: 'Ketidakhadiran', icon: 'x-circle' },
  { id: 'belum_lengkap', label: 'Absensi Belum Lengkap', icon: 'alert-triangle' },
  { id: 'jumlah_shift', label: 'Jumlah Shift', icon: 'calendar' },
  { id: 'total_jam', label: 'Total Jam Tugas', icon: 'clock' },
  { id: 'checklist', label: 'Checklist', icon: 'clipboard' },
  { id: 'lookbook', label: 'Lookbook', icon: 'book' },
  { id: 'kejadian', label: 'Laporan Kejadian', icon: 'alert-triangle' },
  { id: 'izin', label: 'Izin', icon: 'file-text' },
  { id: 'penggantian', label: 'Penggantian Jadwal', icon: 'swap' },
  { id: 'tugas_tambahan', label: 'Tugas Tambahan MTs', icon: 'briefcase' }
];

/**
 * Ambil seluruh bahan laporan untuk rentang tanggal.
 * Filter musyrif/lokasi/shift/status disaring di sisi klien.
 */
export async function gatherReportData({ start, end }) {
  const [schedules, attendances, leaves, replacements, tasks, lookbooks, incidents] = await Promise.all([
    fetchSchedules({ start, end }),
    fetchAttendances({ start, end }),
    fetchLeaves({ start, end }),
    fetchReplacements(),
    fetchTasks({ start, end }),
    fetchLookbooks({ start, end }),
    fetchIncidents({ start, end })
  ]);
  const replBySchedule = new Map(replacements.map(r => [r.originalScheduleId, r]));
  return { schedules, attendances, leaves, replacements, tasks, lookbooks, incidents, replBySchedule };
}

/** Terapkan filter pada jadwal. */
function filterSchedules(schedules, f, shiftsById) {
  return schedules.filter(s => {
    if (f.musyrifUid && s.musyrifUid !== f.musyrifUid) return false;
    if (f.locationId && s.locationId !== f.locationId) return false;
    if (f.shiftId && s.shiftId !== f.shiftId) return false;
    if (f.region && s.region !== f.region) return false;
    return true;
  });
}

/**
 * Bangun dataset tabel untuk satu jenis laporan.
 * @returns {title, columns:[{label, width?}], rows:string[][], summary?}
 */
export function buildDataset(type, ctx, filters, shiftsById, locationsById, usersById) {
  const schedules = filterSchedules(ctx.schedules, filters, shiftsById);
  const attById = new Map(ctx.attendances.map(a => [a.id, a]));
  const nameOf = uid => usersById[uid]?.name || uid || '—';
  const locName = id => locationsById[id]?.name || id || '—';
  const shiftName = id => shiftsById[id]?.name || id || '—';
  const nowP = undefined; // mesin memakai waktu kini

  const statusOf = s => {
    const sh = shiftsById[s.shiftId];
    if (!sh) return { status: '—', checkInStatus: null };
    const leaveKey = `${s.musyrifUid}|${s.date}|${s.shiftId}`;
    const leaveApproved = ctx.leaves.some(l => l.status === 'DISETUJUI' && `${l.uid}|${l.date}|${l.shiftId}` === leaveKey);
    return deriveStatus({
      dateKey: s.date, shift: sh, attendance: attById.get(s.id),
      leaveApproved, isReplaced: ctx.replBySchedule.has(s.id), isOriginal: true
    });
  };

  const perMusyrif = () => {
    const map = new Map();
    for (const s of schedules) {
      const sh = shiftsById[s.shiftId];
      if (!sh) continue;
      if (!map.has(s.musyrifUid)) map.set(s.musyrifUid, { count: 0, minutes: 0, onTime: 0, late: 0, absent: 0, incomplete: 0, leave: 0, replaced: 0 });
      const e = map.get(s.musyrifUid);
      const st = statusOf(s);
      e.count++;
      e.minutes += shiftDurationMin(sh);
      if (st.status === 'SELESAI' || st.status === 'BERLANGSUNG') { if (st.checkInStatus === 'TERLAMBAT') e.late++; else e.onTime++; }
      else if (st.status === 'TIDAK_HADIR') e.absent++;
      else if (st.status === 'ABSENSI_BELUM_LENGKAP') e.incomplete++;
      else if (st.status === 'IZIN') e.leave++;
      else if (st.status === 'DIGANTIKAN') e.replaced++;
    }
    return map;
  };

  const listSchedulesWith = pred => {
    const rows = [];
    for (const s of schedules) {
      const st = statusOf(s);
      if (!pred(st, s)) continue;
      rows.push([fmtDateKey(s.date, 'date'), locName(s.locationId), shiftName(s.shiftId),
        `${shiftsById[s.shiftId]?.startTime || '—'}–${shiftsById[s.shiftId]?.endTime || '—'}`,
        nameOf(s.musyrifUid), s.actualUid && s.actualUid !== s.musyrifUid ? nameOf(s.actualUid) : '-',
        st.status.replace(/_/g, ' '), st.checkInStatus ? st.checkInStatus.replace(/_/g, ' ') : '-']);
    }
    return rows;
  };

  switch (type) {
    case 'rekap_kehadiran': {
      const map = perMusyrif();
      const rows = [...map.entries()].sort((a, b) => b[1].count - a[1].count)
        .map(([uid, e]) => [nameOf(uid), e.count, e.onTime, e.late, e.absent, e.incomplete, e.leave, e.replaced, Math.round(e.minutes / 60 * 10) / 10]);
      return {
        title: 'Rekap Kehadiran Musyrif',
        columns: ['Musyrif', 'Shift', 'Tepat Waktu', 'Terlambat', 'Tidak Hadir', 'Belum Lengkap', 'Izin', 'Digantikan', 'Total Jam'],
        rows
      };
    }
    case 'keterlambatan': {
      const rows = listSchedulesWith(st => st.checkInStatus === 'TERLAMBAT');
      return { title: 'Daftar Keterlambatan', columns: ['Tanggal', 'Lokasi', 'Shift', 'Jam', 'Musyrif', 'Pelaksana', 'Status', 'Check-in'], rows };
    }
    case 'ketidakhadiran': {
      const rows = listSchedulesWith(st => st.status === 'TIDAK_HADIR');
      return { title: 'Daftar Ketidakhadiran', columns: ['Tanggal', 'Lokasi', 'Shift', 'Jam', 'Musyrif', 'Pelaksana', 'Status', 'Check-in'], rows };
    }
    case 'belum_lengkap': {
      const rows = listSchedulesWith(st => st.status === 'ABSENSI_BELUM_LENGKAP');
      return { title: 'Absensi Belum Lengkap', columns: ['Tanggal', 'Lokasi', 'Shift', 'Jam', 'Musyrif', 'Pelaksana', 'Status', 'Check-in'], rows };
    }
    case 'jumlah_shift': {
      const map = perMusyrif();
      const rows = [...map.entries()].sort((a, b) => b[1].count - a[1].count).map(([uid, e]) => [nameOf(uid), e.count]);
      return { title: 'Jumlah Shift per Musyrif', columns: ['Musyrif', 'Jumlah Shift'], rows };
    }
    case 'total_jam': {
      const map = perMusyrif();
      const rows = [...map.entries()].sort((a, b) => b[1].minutes - a[1].minutes)
        .map(([uid, e]) => [nameOf(uid), Math.round(e.minutes / 60 * 10) / 10]);
      return { title: 'Total Jam Tugas per Musyrif', columns: ['Musyrif', 'Total Jam'], rows };
    }
    case 'checklist': {
      // checklist results diambil langsung dari koleksi
      return null; // ditangani terpisah di gatherChecklistDataset
    }
    case 'lookbook': {
      const lookBySchedule = new Map(ctx.lookbooks.map(l => [l.scheduleId, l]));
      const rows = [];
      for (const s of schedules) {
        const l = lookBySchedule.get(s.id);
        rows.push([fmtDateKey(s.date, 'date'), locName(s.locationId), shiftName(s.shiftId), nameOf(s.musyrifUid),
          l ? (l.hasIncident ? 'Ada Kejadian' : 'Tidak Ada Kejadian') : 'BELUM MENGISI']);
      }
      return { title: 'Lookbook', columns: ['Tanggal', 'Lokasi', 'Shift', 'Musyrif', 'Status'], rows };
    }
    case 'kejadian': {
      const rows = ctx.incidents.map(i => {
        const d = i.data || {};
        return [fmtDateKey(i.date, 'date'), i.category.replace(/_/g, ' '),
          d.namaSantri || d.namaKamar || d.namaFasilitas || d.judul || d.nama || '—',
          nameOf(i.uid), i.followUp ? 'Ada tindak lanjut' : '-'];
      });
      return { title: 'Laporan Kejadian', columns: ['Tanggal', 'Kategori', 'Subjek/Judul', 'Pelapor', 'Tindak Lanjut'], rows };
    }
    case 'izin': {
      const rows = ctx.leaves.filter(l => !filters.musyrifUid || l.uid === filters.musyrifUid)
        .map(l => [fmtDateKey(l.date, 'date'), shiftName(l.shiftId), nameOf(l.uid), l.reason, l.status, l.reviewNote || '-']);
      return { title: 'Daftar Izin', columns: ['Tanggal', 'Shift', 'Musyrif', 'Alasan', 'Status', 'Catatan Review'], rows };
    }
    case 'penggantian': {
      const rows = ctx.replacements.map(r => {
        const s = ctx.schedules.find(x => x.id === r.originalScheduleId);
        return [s ? fmtDateKey(s.date, 'date') : '—', nameOf(r.originalUid), nameOf(r.replacementUid),
          r.approvedByName || '—', r.reason || '-', fmtTs((r.approvedAt?.seconds || 0) * 1000)];
      });
      return { title: 'Penggantian Jadwal', columns: ['Tanggal Jadwal', 'Musyrif Utama', 'Musyrif Pengganti', 'Disetujui Oleh', 'Alasan', 'Waktu'], rows };
    }
    case 'tugas_tambahan': {
      const rows = ctx.tasks.filter(t => !filters.musyrifUid || t.uid === filters.musyrifUid)
        .map(t => [fmtDateKey(t.date, 'date'), nameOf(t.uid), t.title,
          `${t.progress?.done ?? Object.values(t.itemResults || {}).filter(v => v.status === 'SELESAI').length}/${t.checklist?.length || 0}`,
          (t.status || '').replace(/_/g, ' ')]);
      return { title: 'Tugas Tambahan MTs', columns: ['Tanggal', 'Musyrif', 'Tugas', 'Progres', 'Status'], rows };
    }
    default:
      return null;
  }
}

/** Dataset checklist (butuh query checklist_results per rentang). */
export async function gatherChecklistDataset({ start, end }, filters, shiftsById, locationsById, usersById) {
  const snap = await getDocs(query(collection(db, 'checklist_results'),
    where('date', '>=', start), where('date', '<=', end), limit(1000)));
  let rows = snap.docs.map(d => d.data());
  if (filters.musyrifUid) rows = rows.filter(r => r.uid === filters.musyrifUid);
  if (filters.locationId) rows = rows.filter(r => r.locationId === filters.locationId);
  if (filters.shiftId) rows = rows.filter(r => r.shiftId === filters.shiftId);
  const out = rows.map(r => {
    const items = r.items || {};
    const total = Object.keys(items).length;
    const done = Object.values(items).filter(v => v.status === 'SELESAI').length;
    const skipped = Object.values(items).filter(v => v.status === 'DILEWATI').length;
    return [fmtDateKey(r.date, 'date'), locationsById[r.locationId]?.name || r.locationId || '—',
      shiftsById[r.shiftId]?.name || r.shiftId || '—', usersById[r.uid]?.name || r.uid || '—',
      `${done}/${total}`, `${skipped} dilewati`];
  });
  return {
    title: 'Rekap Checklist Shift',
    columns: ['Tanggal', 'Lokasi', 'Shift', 'Musyrif', 'Selesai/Total', 'Dilewati'],
    rows: out
  };
}

/* ---------------- EKSPOR ---------------- */

async function loadXLSX() { await loadScriptOnce('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'); return window.XLSX; }
async function loadJsPDF() {
  await loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js');
  await loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js');
  return window.jspdf;
}

export async function exportExcel(dataset, meta) {
  const XLSX = await loadXLSX();
  const wb = XLSX.utils.book_new();
  const aoa = [
    [meta.institution || 'ABSENSI MUSYRIF'],
    [dataset.title],
    [`Periode: ${fmtDateKey(meta.start, 'date')} s.d. ${fmtDateKey(meta.end, 'date')}`],
    [`Dibuat: ${fmtTs(Date.now())}`],
    [],
    dataset.columns,
    ...dataset.rows
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = dataset.columns.map(() => ({ wch: 20 }));
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
  const fname = `${dataset.title.replace(/[^\w]+/g, '_')}_${meta.start}_${meta.end}.xlsx`;
  XLSX.writeFile(wb, fname);
}

export async function exportPdf(dataset, meta) {
  const jspdf = await loadJsPDF();
  const doc = new jspdf.jsPDF({ orientation: dataset.columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt' });
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(meta.institution || 'ABSENSI MUSYRIF', pageW / 2, 42, { align: 'center' });
  doc.setFontSize(11);
  doc.text(dataset.title, pageW / 2, 60, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(`Periode: ${fmtDateKey(meta.start, 'date')} s.d. ${fmtDateKey(meta.end, 'date')}`, pageW / 2, 74, { align: 'center' });
  doc.text(`Dibuat: ${fmtTs(Date.now())}`, pageW / 2, 86, { align: 'center' });

  doc.autoTable({
    startY: 100,
    head: [dataset.columns],
    body: dataset.rows,
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 4, lineColor: [220, 224, 230], lineWidth: 0.5 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    margin: { left: 32, right: 32 }
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(130);
    doc.text(`Halaman ${i} dari ${pageCount}`, doc.internal.pageSize.getWidth() / 2, doc.internal.pageSize.getHeight() - 18, { align: 'center' });
  }
  const fname = `${dataset.title.replace(/[^\w]+/g, '_')}_${meta.start}_${meta.end}.pdf`;
  doc.save(fname);
}
