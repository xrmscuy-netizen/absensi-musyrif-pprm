/* ============================================================
   views/leave.js — Pengajuan Izin & Penggantian Jadwal (Bab 15)
   ============================================================ */

import { h, icon, toast, confirmDialog, openDialog, emptyState, badge, textField, selectField, textareaField } from '../core/ui.js';
import { state, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps, hydrateSchedules } from '../services/hydrate.js';
import { fetchSchedules } from '../services/scheduling.js';
import { fetchLeaves, createLeaveRequest, reviewLeave, assignReplacement } from '../services/leave.js';
import { savePhoto, getPhotoSrc } from '../services/photos.js';
import { capturePhoto } from '../core/camera.js';
import { todayKey, monthBounds, fmtDateKey, fmtTs, fmtHhmm } from '../core/time.js';
import { LEAVE_STATUS, LEAVE_STATUS_LABEL, LEAVE_STATUS_TONE } from '../constants.js';

/* ================= MUSYRIF — PENGAJUAN IZIN ================= */

async function renderLeaves() {
  const content = h('div', {});
  if (isMusyrif()) {
    renderPage({ title: 'Pengajuan Izin', subtitle: 'Ajukan izin dan pantau statusnya', content });
  } else {
    renderPage({ title: 'Izin', subtitle: 'Kelola pengajuan izin musyrif', content });
  }
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const [maps, leaves, schedules] = await Promise.all([
    fetchMaps(),
    fetchLeaves(isMusyrif() ? { uid } : {}),
    fetchSchedules({ start: b.start, end: b.end, uid: isMusyrif() ? uid : '' })
  ]);
  content.innerHTML = '';

  if (isMusyrif()) {
    const formBtn = h('button', { class: 'btn btn-primary', html: icon('plus', 17) }, ' Ajukan Izin');
    formBtn.addEventListener('click', () => openLeaveForm(schedules));
    content.appendChild(h('div', { class: 'flex-between mb-3' }, h('span', { class: 'text-muted text-sm' }, `${leaves.length} pengajuan`), formBtn));
  } else {
    content.appendChild(h('div', { class: 'flex-between mb-3' },
      h('span', { class: 'text-muted text-sm' }, `${leaves.filter(l => l.status === 'MENUNGGU').length} menunggu · ${leaves.length} total`)));
  }

  if (!leaves.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({
      icon: 'file-text', title: 'Belum ada pengajuan izin',
      desc: isMusyrif() ? 'Ajukan izin bila Anda tidak dapat melaksanakan jadwal tugas. Koordinator akan menyetujui atau menolak.' : 'Pengajuan izin musyrif akan muncul di sini.',
      actionLabel: isMusyrif() ? 'Ajukan Izin' : undefined,
      onAction: isMusyrif() ? () => openLeaveForm(schedules) : undefined
    })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const l of leaves) {
    const shift = maps.shiftsById?.[l.shiftId];
    const li = h('div', { class: 'list-item' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${fmtDateKey(l.date, 'short')} · ${shift?.name || 'Shift'} · ${maps.usersById?.[l.uid]?.name || ''}`),
        h('div', { class: 'li-sub' }, `Alasan: ${l.reason}${l.note ? ' · ' + l.note : ''}`)),
      badge(LEAVE_STATUS_LABEL[l.status] || l.status, LEAVE_STATUS_TONE[l.status] || 'neutral'),
      (isAdmin() || isKoordinator()) && l.status === 'MENUNGGU' ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => openReviewDialog(l, shift) }, 'Proses') : null
    );
    list.appendChild(li);
  }
  card.appendChild(list);
  content.appendChild(card);
}

function openLeaveForm(schedules) {
  const today = todayKey();
  const dateF = textField({ label: 'Tanggal Tugas', type: 'date', required: true, value: today });
  const shiftSel = selectField({ label: 'Shift', required: true });
  const reasonF = textField({ label: 'Alasan (wajib)', required: true });
  const noteF = textareaField({ label: 'Keterangan Tambahan' });
  const attachBtn = h('button', { class: 'btn btn-secondary btn-sm', html: icon('camera', 15) }, ' Lampiran Foto (opsional)');
  let blob = null;
  attachBtn.addEventListener('click', async () => {
    blob = await capturePhoto('Foto lampiran pendukung izin.');
    if (blob) { attachBtn.innerHTML = icon('check', 15) + ' Lampiran Siap'; attachBtn.classList.add('btn-soft'); }
  });
  // Isi pilihan shift dari jadwal milik sendiri (semua shift tersedia sebagai fallback)
  (async () => {
    const { fetchShifts } = await import('../services/master.js');
    const shifts = await fetchShifts({ includeInactive: false });
    shifts.forEach(s => shiftSel.input.appendChild(h('option', { value: s.id }, `${s.name} (${s.startTime}–${s.endTime})`)));
    // Pilih shift otomatis bila tanggal cocok dengan jadwal sendiri
    if (schedules?.length) {
      const match = schedules.find(x => x.date === dateF.input.value && (x.musyrifUid === state.user.uid || x.actualUid === state.user.uid));
      if (match) shiftSel.input.value = match.shiftId;
    }
  })();
  dateF.input.addEventListener('change', () => {
    if (!schedules?.length) return;
    const match = schedules.find(x => x.date === dateF.input.value && (x.musyrifUid === state.user.uid || x.actualUid === state.user.uid));
    if (match) shiftSel.input.value = match.shiftId;
  });
  const dlg = openDialog({
    title: 'Pengajuan Izin',
    content: h('div', {}, dateF, shiftSel, reasonF, noteF, attachBtn),
    footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
      h('button', { class: 'btn btn-primary', onclick: async () => {
        if (!dateF.input.value || !shiftSel.input.value || !reasonF.input.value.trim()) {
          toast('Lengkapi tanggal, shift, dan alasan.', 'error'); return;
        }
        try {
          const match = (schedules || []).find(x => x.date === dateF.input.value && x.shiftId === shiftSel.input.value && (x.musyrifUid === state.user.uid || x.actualUid === state.user.uid));
          await createLeaveRequest({ dateKey: dateF.input.value, shiftId: shiftSel.input.value, scheduleId: match?.id || '', reason: reasonF.input.value, note: noteF.input.value, blob });
          toast('Pengajuan terkirim. Status: MENUNGGU.', 'success');
          dlg.close(); renderLeaves();
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Kirim Pengajuan'))
  });
}

function openReviewDialog(l, shift) {
  const noteF = textField({ label: 'Catatan Review (opsional)' });
  const approveBtn = h('button', { class: 'btn btn-primary', onclick: async () => {
    try {
      await reviewLeave(l.id, 'DISETUJUI', noteF.input.value);
      toast('Izin disetujui. Musyrif dinotifikasi.', 'success');
      dlg.close();
      openReplacementPicker(l);
    } catch (e) { toast(e.message, 'error'); }
  } }, 'Setujui');
  const rejectBtn = h('button', { class: 'btn btn-danger', onclick: async () => {
    if (await confirmDialog({ title: 'Tolak Izin', message: 'Tolak pengajuan izin ini?', okLabel: 'Tolak', danger: true })) {
      try {
        await reviewLeave(l.id, 'DITOLAK', noteF.input.value);
        toast('Izin ditolak. Musyrif dinotifikasi.', 'success');
        dlg.close(); renderLeaves();
      } catch (e) { toast(e.message, 'error'); }
    }
  } }, 'Tolak');
  const dlg = openDialog({
    title: 'Proses Izin',
    content: h('div', {},
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Musyrif'), h('span', { class: 'v' }, l.uid)),
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tanggal · Shift'), h('span', { class: 'v' }, `${fmtDateKey(l.date)} · ${shift?.name || '—'}`)),
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Alasan'), h('span', { class: 'v' }, l.reason)),
      l.note ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Keterangan'), h('span', { class: 'v' }, l.note)) : null,
      l.attachment ? h('div', { class: 'mt-3' }, (() => { const img = h('img', { class: 'photo-thumb' }); getPhotoSrc(l.attachment).then(src => { if (src) { img.src = src; img.addEventListener('click', () => photoViewer(src)); } }); return img; })()) : null,
      h('div', { class: 'mt-3' }, noteF)),
    footer: h('div', { class: 'dialog-foot', style: { justifyContent: 'space-between' } }, rejectBtn, approveBtn)
  });
}

/* ================= PENGGANTI ================= */

async function openReplacementPicker(leave) {
  const maps = await fetchMaps();
  const candidates = maps.users.filter(u => u.role === 'musyrif' && u.status === 'AKTIF' && u.id !== leave.uid);
  if (!candidates.length) { toast('Tidak ada musyrif aktif lain sebagai pengganti.', 'error'); return; }
  const sel = selectField({ label: 'Musyrif Pengganti', required: true, options: candidates.map(u => ({ value: u.id, label: u.name })) });
  const reasonF = textField({ label: 'Alasan Penggantian (opsional)' });
  const schedule = leave.scheduleId
    ? (await fetchSchedules({})).find(s => s.id === leave.scheduleId)
    : null;
  const info = schedule ? h('div', { class: 'notice-card info mb-3' }, h('span', { html: icon('info', 16), style: { flex: 'none' } }), h('span', {}, `Jadwal terkait: ${fmtDateKey(schedule.date)} — pelaksana akan dialihkan; beban rencana tetap tercatat pada musyrif utama.`))
    : h('div', { class: 'notice-card warn mb-3' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, 'Pengajuan ini tidak terhubung ke jadwal spesifik; penggantian dicatat administratif saja.'));
  const dlg = openDialog({
    title: 'Tetapkan Musyrif Pengganti',
    content: h('div', {}, info, sel, reasonF),
    footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Nanti'),
      h('button', { class: 'btn btn-primary', onclick: async () => {
        if (!leave.scheduleId) { dlg.close(); toast('Penggantian memerlukan jadwal terhubung.', 'info'); return; }
        try {
          await assignReplacement({ leaveId: leave.id, scheduleId: leave.scheduleId, originalUid: leave.uid, replacementUid: sel.input.value, reason: reasonF.input.value });
          toast('Musyrif pengganti ditetapkan dan dinotifikasi.', 'success');
          dlg.close(); renderLeaves();
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Tetapkan'))
  });
}

/* ================= RIWAYAT PENGGANTIAN (ADMIN/KOORD) ================= */

async function renderReplacements() {
  const content = h('div', {});
  renderPage({ title: 'Penggantian Jadwal', subtitle: 'Riwayat pengalihan pelaksana tugas', content });
  const { fetchReplacements } = await import('../services/leave.js');
  const [maps, replacements, schedules] = await Promise.all([fetchMaps(), fetchReplacements(), fetchSchedules({})]);
  content.innerHTML = '';
  if (!replacements.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'swap', title: 'Belum ada penggantian jadwal', desc: 'Penggantian dicatat ketika koordinator menetapkan musyrif pengganti atas izin yang disetujui.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const r of replacements) {
    const s = schedules.find(x => x.id === r.originalScheduleId);
    list.appendChild(h('div', { class: 'list-item' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${s ? fmtDateKey(s.date, 'short') : '—'} · ${maps.usersById?.[r.originalUid]?.name || '—'} → ${maps.usersById?.[r.replacementUid]?.name || '—'}`),
        h('div', { class: 'li-sub' }, `Disetujui ${r.approvedByName || ''} · ${fmtTs((r.approvedAt?.seconds || 0) * 1000)}${r.reason ? ' · ' + r.reason : ''}`)),
      badge('Penggantian', 'info')
    ));
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/leaves': { roles: ['admin', 'koordinator', 'musyrif'], render: renderLeaves },
  '/replacements': { roles: ['admin', 'koordinator'], render: renderReplacements }
});
