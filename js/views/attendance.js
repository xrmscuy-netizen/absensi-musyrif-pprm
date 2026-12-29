/* ============================================================
   views/attendance.js — Daftar Absensi, Riwayat Pribadi, Koreksi,
   dan Pemantauan Checklist
   ============================================================ */

import { h, icon, toast, confirmDialog, openDialog, emptyState, badge, textField, selectField, textareaField } from '../core/ui.js';
import { state, isAdmin, isKoordinator, isMusyrif, canManageSchedules } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps, hydrateSchedules } from '../services/hydrate.js';
import { fetchSchedules } from '../services/scheduling.js';
import { fetchAttendances, correctAttendance } from '../services/attendance.js';
import { fetchApprovedLeaveKeys, fetchReplacements } from '../services/leave.js';
import { fetchTemplates, fetchLocations } from '../services/master.js';
import { fetchChecklistResult, checklistProgress } from '../services/attendance.js';
import { deriveStatus } from '../core/engine.js';
import { todayKey, monthBounds, monthKeyOf, fmtDateKey, fmtHhmm, fmtTs, addDays } from '../core/time.js';
import { ATT_STATUS_TONE, ATT_STATUS_LABEL, REGIONS, REGION_LABEL } from '../constants.js';
import { getPhotoSrc } from '../services/photos.js';
import { photoViewer } from '../core/ui.js';

const filters = { range: 'month', start: '', end: '', uid: '', region: '', status: '' };

/* ================= ABSENSI (ADMIN/KOORDINATOR) ================= */

async function renderAttendanceList() {
  const content = h('div', {});
  renderPage({ title: 'Absensi', subtitle: 'Seluruh absensi musyrif dengan status otomatis', content });
  drawToolbar(content);
  const listCard = h('div', { class: 'card' }, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  content.appendChild(listCard);
  await drawAttendanceRows(listCard);
}

function drawToolbar(content) {
  const chips = h('div', { class: 'chip-row mb-3' });
  const mkChip = (label, active, onClick) => {
    const c = h('button', { class: 'chip' + (active ? ' active' : '') }, label);
    c.addEventListener('click', onClick);
    chips.appendChild(c);
  };
  mkChip('Bulan Ini', filters.range === 'month', () => { filters.range = 'month'; filters.start = filters.end = ''; filters.uid = filters.region = filters.status = ''; renderAttendanceList(); });
  mkChip('Hari Ini', filters.range === 'today', () => { filters.range = 'today'; filters.start = filters.end = ''; filters.uid = filters.region = filters.status = ''; renderAttendanceList(); });
  mkChip('Rentang Tanggal' + (filters.start ? `: ${filters.start} – ${filters.end}` : ''), filters.range === 'custom', () => openRangeDialog());
  mkChip('Musyrif' + (filters.uid ? '' : ''), filters.uid, async () => {
    const maps = await fetchMaps();
    const opts = maps.users.filter(u => u.role === 'musyrif').map(u => ({ value: u.id, label: u.name }));
    const sel = selectField({ label: 'Musyrif', value: filters.uid, options: [{ value: '', label: '— Semua —' }, ...opts] });
    const dlg = openDialog({ title: 'Filter Musyrif', content: h('div', {}, sel), footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Tutup'),
      h('button', { class: 'btn btn-primary', onclick: () => { filters.uid = sel.input.value; dlg.close(); renderAttendanceList(); } }, 'Terapkan')) });
  });
  mkChip('Status' + (filters.status ? ': ' + ATT_STATUS_LABEL[filters.status] : ''), filters.status, () => {
    const opts = Object.entries(ATT_STATUS_LABEL).map(([v, l]) => ({ value: v, label: l }));
    const sel = selectField({ label: 'Status', value: filters.status, options: [{ value: '', label: '— Semua —' }, ...opts] });
    const dlg = openDialog({ title: 'Filter Status', content: h('div', {}, sel), footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Tutup'),
      h('button', { class: 'btn btn-primary', onclick: () => { filters.status = sel.input.value; dlg.close(); renderAttendanceList(); } }, 'Terapkan')) });
  });
  mkChip('Wilayah', filters.region, () => {
    const opts = [{ value: '', label: '— Semua —' }, { value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }];
    const sel = selectField({ label: 'Wilayah', value: filters.region, options: opts });
    const dlg = openDialog({ title: 'Filter Wilayah', content: h('div', {}, sel), footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Tutup'),
      h('button', { class: 'btn btn-primary', onclick: () => { filters.region = sel.input.value; dlg.close(); renderAttendanceList(); } }, 'Terapkan')) });
  });
  content.appendChild(chips);
}

function openRangeDialog() {
  const s = textField({ label: 'Dari Tanggal', type: 'date', value: filters.start });
  const e = textField({ label: 'Sampai Tanggal', type: 'date', value: filters.end });
  const dlg = openDialog({ title: 'Rentang Tanggal', content: h('div', {}, s, e), footer: h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: () => {
      if (!s.input.value || !e.input.value || s.input.value > e.input.value) { toast('Rentang tidak valid.', 'error'); return; }
      filters.range = 'custom'; filters.start = s.input.value; filters.end = e.input.value;
      dlg.close(); renderAttendanceList();
    } }, 'Terapkan')) });
}

async function drawAttendanceRows(card) {
  card.innerHTML = '';
  const b = monthBounds(todayKey());
  const start = filters.range === 'custom' ? filters.start : filters.range === 'today' ? todayKey() : b.start;
  const end = filters.range === 'custom' ? filters.end : filters.range === 'today' ? todayKey() : b.end;
  const [maps, schedules, atts, leaveKeys, replacements] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start, end }),
    fetchAttendances({ start, end }),
    fetchApprovedLeaveKeys({ start, end }),
    fetchReplacements()
  ]);
  const attById = Object.fromEntries(atts.map(a => [a.scheduleId, a]));
  const replIds = new Set(replacements.map(r => r.originalScheduleId));
  let scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN' && s.shift);
  if (filters.uid) scheds = scheds.filter(s => s.musyrifUid === filters.uid);
  if (filters.region) scheds = scheds.filter(s => s.region === filters.region);

  card.innerHTML = '';
  if (!scheds.length) {
    card.appendChild(emptyState({ icon: 'check-circle', title: 'Belum ada riwayat absensi', desc: 'Absensi muncul otomatis dari jadwal yang diterbitkan dan check-in musyrif.' }));
    return;
  }
  const rows = [];
  for (const s of scheds) {
    const st = deriveStatus({ dateKey: s.date, shift: s.shift, attendance: attById[s.id], leaveApproved: leaveKeys.has(`${s.musyrifUid}|${s.date}|${s.shiftId}`), isReplaced: replIds.has(s.id), isOriginal: true });
    if (filters.status && st.status !== filters.status) continue;
    rows.push({ s, st, att: attById[s.id] });
  }
  rows.sort((a, b2) => b2.s.date.localeCompare(a.s.date));
  if (!rows.length) { card.appendChild(emptyState({ icon: 'filter', title: 'Tidak ada data untuk filter ini' })); return; }

  const table = h('table', { class: 'tbl' });
  table.append(
    h('thead', {}, h('tr', {}, h('th', {}, 'Tanggal'), h('th', {}, 'Lokasi · Shift'), h('th', {}, 'Jam'), h('th', {}, 'Musyrif'), h('th', {}, 'Check-in'), h('th', {}, 'Check-out'), h('th', {}, 'Status'), h('th', {}, ''))),
    h('tbody', {}, rows.map(({ s, st, att }) => h('tr', {},
      h('td', {}, fmtDateKey(s.date, 'short')),
      h('td', {}, `${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
      h('td', { class: 'mono' }, `${fmtHhmm(s.shift.startTime)}–${fmtHhmm(s.shift.endTime)}`),
      h('td', {}, `${s.musyrif?.name || '—'}${s.actualUid && s.actualUid !== s.musyrifUid ? ' → ' + (s.actualUser?.name || '') : ''}`),
      h('td', {}, att?.checkInAt ? fmtTs(att.checkInAt.toMillis?.() ?? att.checkInAt) : '—'),
      h('td', {}, att?.checkOutAt ? fmtTs(att.checkOutAt.toMillis?.() ?? att.checkOutAt) : '—'),
      h('td', {}, badge((ATT_STATUS_LABEL[st.status] || st.status), ATT_STATUS_TONE[st.status] || 'neutral')),
      h('td', {}, canManageSchedules() ? h('button', { class: 'btn btn-ghost btn-sm', html: icon('edit', 15), onclick: () => openCorrectionDialog(s, att) }, ' Koreksi') : h('button', { class: 'btn btn-ghost btn-sm', html: icon('eye', 15), onclick: () => navigate(`/schedule?id=${s.id}`) }))
    )))
  );
  card.appendChild(h('div', { class: 'table-wrap' }, table));
  card.appendChild(h('div', { class: 'help mt-2' }, 'Status TIDAK HADIR / ABSENSI BELUM LENGKAP ditandai otomatis setelah jadwal berakhir (memperhitungkan izin disetujui dan penggantian resmi).'));
}

/* ---------------- Dialog koreksi ---------------- */

function openCorrectionDialog(s, att) {
  const statusSel = selectField({ label: 'Status Koreksi', value: att?.status || '', options: [
    { value: '', label: '— Biarkan otomatis —' },
    ...['TEPAT_WAKTU', 'TERLAMBAT', 'SELESAI', 'TIDAK_HADIR', 'ABSENSI_BELUM_LENGKAP', 'IZIN', 'DIGANTIKAN'].map(v => ({ value: v, label: ATT_STATUS_LABEL[v] }))
  ]});
  const noteF = textField({ label: 'Catatan Pelaksanaan (opsional)', value: att?.note || '' });
  const reasonF = textareaField({ label: 'Alasan Koreksi (wajib, tersimpan dalam riwayat)', required: true });
  const beforeBox = h('div', { class: 'audit-detail mb-3' },
    `Data saat ini:\nStatus: ${att?.status || '—'}\nCheck-in: ${att?.checkInAt ? fmtTs(att.checkInAt.toMillis?.() ?? att.checkInAt) : '—'}\nCheck-out: ${att?.checkOutAt ? fmtTs(att.checkOutAt.toMillis?.() ?? att.checkOutAt) : '—'}\nKoreksi sebelumnya: ${(att?.corrections || []).length}`);
  const dlg = openDialog({
    title: 'Koreksi Absensi',
    content: h('div', {},
      h('p', { class: 'text-sm text-muted mb-3' }, `Jadwal: ${fmtDateKey(s.date)} · ${s.location?.name} · ${s.shift?.name}. Data sebelum koreksi tetap tersimpan dalam riwayat.`),
      beforeBox, statusSel, noteF, reasonF),
    footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
      h('button', { class: 'btn btn-primary', onclick: async () => {
        if (!reasonF.input.value.trim()) { toast('Alasan koreksi wajib diisi.', 'error'); return; }
        try {
          const patch = {};
          if (statusSel.input.value) patch.status = statusSel.input.value;
          if (noteF.input.value.trim()) patch.note = noteF.input.value.trim();
          await correctAttendance(s.id, patch, reasonF.input.value.trim());
          toast('Koreksi tersimpan dengan riwayat.', 'success');
          dlg.close(); renderAttendanceList();
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Simpan Koreksi'))
  });
}

/* ================= RIWAYAT PRIBADI MUSYRIF ================= */

async function renderMyAttendance() {
  const content = h('div', {});
  renderPage({ title: 'Riwayat Absensi Saya', content });
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const [maps, schedules, atts, leaveKeys, replacements] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: b.start, end: b.end, uid }),
    fetchAttendances({ start: b.start, end: b.end, uid }),
    fetchApprovedLeaveKeys({ start: b.start, end: b.end }),
    fetchReplacements()
  ]);
  const attById = Object.fromEntries(atts.map(a => [a.scheduleId, a]));
  const replIds = new Set(replacements.map(r => r.originalScheduleId));
  const scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN' && s.shift);
  content.innerHTML = '';
  if (!scheds.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'check-circle', title: 'Belum ada riwayat absensi', desc: 'Riwayat muncul setelah Anda memiliki jadwal diterbitkan dan melakukan check-in.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const s of scheds.sort((a, b2) => b2.date.localeCompare(a.date))) {
    const st = deriveStatus({ dateKey: s.date, shift: s.shift, attendance: attById[s.id], leaveApproved: leaveKeys.has(`${uid}|${s.date}|${s.shiftId}`), isReplaced: replIds.has(s.id), isOriginal: true });
    const att = attById[s.id];
    const li = h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${fmtDateKey(s.date, 'short')} · ${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
        h('div', { class: 'li-sub' }, `Check-in: ${att?.checkInAt ? fmtTs(att.checkInAt.toMillis?.() ?? att.checkInAt) : '—'} · Check-out: ${att?.checkOutAt ? fmtTs(att.checkOutAt.toMillis?.() ?? att.checkOutAt) : '—'}`)),
      badge(ATT_STATUS_LABEL[st.status] || st.status, ATT_STATUS_TONE[st.status] || 'neutral')
    );
    li.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
    list.appendChild(li);
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ================= PEMANTAUAN CHECKLIST ================= */

async function renderChecklists() {
  const content = h('div', {});
  renderPage({ title: 'Checklist', subtitle: 'Progres checklist per jadwal (jumlah dan persentase)', content });
  const b = monthBounds(todayKey());
  const [maps, schedules, templates] = await Promise.all([
    fetchMaps(), fetchSchedules({ start: b.start, end: b.end }), fetchTemplates()
  ]);
  const scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN' && s.shift);
  content.innerHTML = '';
  if (!scheds.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'clipboard', title: 'Belum ada checklist', desc: 'Checklist muncul dari jadwal diterbitkan yang memiliki template checklist shift.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const table = h('table', { class: 'tbl' });
  const tbody = h('tbody', {});
  for (const s of scheds.sort((a, b2) => b2.date.localeCompare(a.date))) {
    const tpl = templates.find(t => t.shiftId === s.shiftId);
    if (!tpl) continue;
    const result = await fetchChecklistResult(s.id);
    const prog = checklistProgress(tpl, result);
    tbody.appendChild(h('tr', {},
      h('td', {}, fmtDateKey(s.date, 'short')),
      h('td', {}, `${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
      h('td', {}, s.musyrif?.name || '—'),
      h('td', { class: 'mono' }, `${prog.done + prog.skipped}/${prog.total}`),
      h('td', { style: { minWidth: '120px' } }, h('div', { class: 'progress' }, h('div', { class: 'fill ' + (prog.pct === 100 ? 'ok' : prog.pct > 0 ? '' : 'warn'), style: { width: prog.pct + '%' } }))),
      h('td', {}, `${prog.pct}%`),
      h('td', {}, h('button', { class: 'btn btn-ghost btn-sm', html: icon('eye', 15), onclick: () => navigate(`/schedule?id=${s.id}`) }))
    ));
  }
  table.append(h('thead', {}, h('tr', {}, h('th', {}, 'Tanggal'), h('th', {}, 'Lokasi · Shift'), h('th', {}, 'Musyrif'), h('th', {}, 'Selesai'), h('th', {}, 'Progres'), h('th', {}, '%'), h('th', {}, ''))), tbody);
  card.appendChild(h('div', { class: 'table-wrap' }, table));
  content.appendChild(card);
}

/* ================= CHECKLIST MUSYRIF ================= */

async function renderMyChecklists() {
  const content = h('div', {});
  renderPage({ title: 'Checklist Saya', subtitle: 'Progres checklist shift Anda bulan ini', content });
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const [maps, schedules, templates] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: b.start, end: b.end, uid }),
    fetchTemplates()
  ]);
  const scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN' && s.shift);
  const mine = scheds.filter(s => s.musyrifUid === uid || (s.actualUid && s.actualUid === uid));
  content.innerHTML = '';
  if (!mine.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'clipboard', title: 'Belum ada checklist', desc: 'Checklist muncul di sini setelah Anda memiliki jadwal diterbitkan. Pengisian dilakukan melalui detail jadwal.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const s of mine.sort((a, b2) => b2.date.localeCompare(a.date))) {
    const tpl = templates.find(t => t.shiftId === s.shiftId);
    if (!tpl) continue;
    const result = await fetchChecklistResult(s.id);
    const prog = checklistProgress(tpl, result);
    const li = h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${fmtDateKey(s.date, 'short')} · ${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
        h('div', { class: 'li-sub' }, `${prog.done + prog.skipped}/${prog.total} item (${prog.pct}%)${prog.pending ? ` · ${prog.pending} belum diisi` : ''}`)),
      h('div', { style: { minWidth: '90px' } }, h('div', { class: 'progress' }, h('div', { class: 'fill ' + (prog.pct === 100 ? 'ok' : ''), style: { width: prog.pct + '%' } })))
    );
    li.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
    list.appendChild(li);
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/attendance': { roles: ['admin', 'koordinator'], render: renderAttendanceList },
  '/my-attendance': { roles: ['musyrif'], render: renderMyAttendance },
  '/checklists': { roles: ['admin', 'koordinator'], render: renderChecklists },
  '/my-checklists': { roles: ['musyrif'], render: renderMyChecklists }
});
