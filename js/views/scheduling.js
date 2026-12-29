/* ============================================================
   views/scheduling.js — Jadwal (kalender, pembuatan, penerbitan),
   Detail Jadwal (absensi, checklist, lookbook), Ketersediaan Musyrif
   ============================================================ */

import { h, icon, toast, confirmDialog, openDialog, emptyState, badge, textField, selectField, textareaField, loadScriptOnce } from '../core/ui.js';
import { state, isAdmin, isKoordinator, isMusyrif, canManageSchedules } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps, hydrateSchedules } from '../services/hydrate.js';
import {
  fetchSchedules, createSchedule, updateSchedule, publishSchedules,
  deleteDraftSchedule, fetchMonthAvailability, submitAvailability, isAvailabilityLate,
  getAvailability
} from '../services/scheduling.js';
import {
  getAttendance, checkIn, checkOut, fetchChecklistResult, saveChecklistItem,
  checklistProgress, fetchAttendances as fAtt
} from '../services/attendance.js';
import { getLookbook, saveLookbook, createIncident } from '../services/journal.js';
import { fetchApprovedLeaveKeys, fetchLeaves } from '../services/leave.js';
import { fetchTemplates } from '../services/master.js';
import { fetchTasks } from '../services/tasks.js';
import { savePhoto, getPhotoSrc } from '../services/photos.js';
import { capturePhoto } from '../core/camera.js';
import { checkPlacement, deriveStatus } from '../core/engine.js';
import {
  todayKey, addDays, monthBounds, monthKeyOf, monthGrid, fmtDateKey, fmtHhmm,
  fmtTs, fmtDurMin, shiftDurationMin, MONTH_NAMES
} from '../core/time.js';
import { SCHEDULE_STATUS, REGIONS, REGION_LABEL, ATT_STATUS_TONE, ATT_STATUS_LABEL, CK_STATUS, CK_STATUS_LABEL, INCIDENT_CATEGORIES } from '../constants.js';

/* ================= JADWAL (ADMIN/KOORDINATOR) ================= */

const schedState = { mode: 'month', cursor: null, filters: { region: '', locationId: '', shiftId: '', musyrifUid: '' } };

async function renderSchedules() {
  if (!schedState.cursor) schedState.cursor = todayKey();
  const content = h('div', {});
  renderPage({ title: 'Jadwal', subtitle: 'Penjadwalan manual oleh koordinator', content });

  /* --- Toolbar --- */
  const modeTabs = h('div', { class: 'tabs' });
  [['month', 'Bulanan'], ['week', 'Mingguan'], ['list', 'Daftar']].forEach(([m, label]) => {
    const b = h('button', { class: schedState.mode === m ? 'active' : '' }, label);
    b.addEventListener('click', () => { schedState.mode = m; renderSchedules(); });
    modeTabs.appendChild(b);
  });
  content.appendChild(modeTabs);

  const filterRow = h('div', { class: 'chip-row mb-3' });
  content.appendChild(filterRow);
  const reloadBtn = h('button', { class: 'btn btn-secondary btn-sm', html: icon('refresh', 15) }, ' Muat Ulang');
  reloadBtn.addEventListener('click', () => renderSchedules());
  content.appendChild(h('div', { class: 'flex-between mb-3' },
    h('div', { class: 'flex' }, h('div', { id: 'sched-view' })),
    h('div', { class: 'flex' }, reloadBtn, createScheduleBtn())
  ));

  await drawSchedulesView(content.querySelector('#sched-view'));
  drawFilters(filterRow);
}

function createScheduleBtn() {
  const b = h('button', { class: 'btn btn-primary', html: icon('plus', 17) }, ' Buat Jadwal');
  b.addEventListener('click', () => openScheduleFormDialog());
  return b;
}

function drawFilters(row) {
  row.innerHTML = '';
  const mk = (label, key, options) => {
    const chip = h('button', { class: 'chip' + (schedState.filters[key] ? ' active' : '') }, label);
    chip.addEventListener('click', () => openFilterDialog(key, label, options, () => { renderSchedules(); }));
    row.appendChild(chip);
  };
  mk('Wilayah', 'region', [{ value: '', label: 'Semua' }, { value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }]);
  mk('Lokasi', 'locationId', 'locations');
  mk('Shift', 'shiftId', 'shifts');
  mk('Musyrif', 'musyrifUid', 'users');
  if (Object.values(schedState.filters).some(Boolean)) {
    const clear = h('button', { class: 'chip active' }, '✕ Bersihkan');
    clear.addEventListener('click', () => { schedState.filters = { region: '', locationId: '', shiftId: '', musyrifUid: '' }; renderSchedules(); });
    row.appendChild(clear);
  }
}

async function openFilterDialog(key, label, source, onDone) {
  let options = [];
  if (Array.isArray(source)) options = source;
  else {
    const maps = await fetchMaps();
    if (source === 'locations') options = maps.locations.map(l => ({ value: l.id, label: l.name }));
    if (source === 'shifts') options = maps.shifts.map(s => ({ value: s.id, label: s.name }));
    if (source === 'users') options = maps.users.filter(u => u.role === 'musyrif').map(u => ({ value: u.id, label: u.name }));
  }
  const sel = selectField({ label, value: schedState.filters[key], options: [{ value: '', label: '— Semua —' }, ...options] });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Tutup'),
    h('button', { class: 'btn btn-primary', onclick: () => { schedState.filters[key] = sel.input.value; dlg.close(); onDone(); } }, 'Terapkan')
  );
  const dlg = openDialog({ title: 'Filter ' + label, content: h('div', {}, sel), footer: foot });
}

async function drawSchedulesView(box) {
  box.innerHTML = '';
  box.appendChild(h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  const [maps, schedules] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: monthBounds(schedState.cursor).start, end: monthBounds(monthKeyOf(schedState.cursor)).end })
  ]);
  let rows = hydrateSchedules(schedules, maps);
  const f = schedState.filters;
  rows = rows.filter(s => (!f.region || s.region === f.region) && (!f.locationId || s.locationId === f.locationId) && (!f.shiftId || s.shiftId === f.shiftId) && (!f.musyrifUid || s.musyrifUid === f.musyrifUid));
  box.innerHTML = '';

  if (schedState.mode === 'month' || schedState.mode === 'week') {
    box.appendChild(calendarNav());
    box.appendChild(renderCalendar(rows, maps, schedState.mode));
  } else {
    box.appendChild(calendarNav());
    box.appendChild(scheduleList(rows, maps));
  }
}

function calendarNav() {
  const cur = schedState.cursor;
  const b = monthBounds(cur);
  const label = schedState.mode === 'week'
    ? `Pekan ${fmtDateKey(weekStart(cur), 'date')} – ${fmtDateKey(weekEnd(cur), 'date')}`
    : `${MONTH_NAMES[b.mo - 1]} ${b.y}`;
  const nav = h('div', { class: 'cal-head mb-3' },
    h('div', { class: 'cal-title' }, label),
    h('div', { class: 'cal-nav' },
      h('button', { class: 'icon-btn', html: icon('chevron-left', 18), onclick: () => { schedState.cursor = schedState.mode === 'week' ? addDays(cur, -7) : addDays(monthBounds(cur).start, -1); renderSchedules(); } }),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { schedState.cursor = todayKey(); renderSchedules(); } }, 'Hari Ini'),
      h('button', { class: 'icon-btn', html: icon('chevron-right', 18), onclick: () => { schedState.cursor = schedState.mode === 'week' ? addDays(cur, 7) : addDays(monthBounds(cur).end, 1); renderSchedules(); } })
    )
  );
  return nav;
}
function weekStart(key) { const d = new Date(key + 'T00:00:00Z'); const dow = (d.getUTCDay() + 6) % 7; return addDays(key, -dow); }
function weekEnd(key) { return addDays(weekStart(key), 6); }

function renderCalendar(schedules, maps, mode) {
  const today = todayKey();
  const days = mode === 'week'
    ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(schedState.cursor), i))
    : [];
  let cells;
  if (mode === 'week') cells = days.map(k => ({ key: k, out: false }));
  else {
    const b = monthBounds(schedState.cursor);
    const grid = monthGrid(b.y, b.mo);
    cells = grid.weeks.flat();
  }
  const byDate = new Map();
  for (const s of schedules) { if (!byDate.has(s.date)) byDate.set(s.date, []); byDate.get(s.date).push(s); }

  const gridEl = h('div', { class: 'cal-grid' });
  ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(d => gridEl.appendChild(h('div', { class: 'cal-dow' }, d)));
  for (const c of cells) {
    const evs = byDate.get(c.key) || [];
    const cell = h('button', { class: 'cal-cell' + (c.out ? ' dim' : '') + (c.key === today ? ' today' : '') },
      h('span', {}, String(c.day)),
      evs.slice(0, 3).map((s, i) => h('span', { class: `ev ev-${(i % 3) + 1}`, title: `${s.location?.name} · ${s.shift?.name}` }))
    );
    cell.addEventListener('click', () => openDayDialog(c.key, byDate.get(c.key) || [], maps));
    gridEl.appendChild(cell);
  }
  return h('div', { class: 'card' }, gridEl,
    h('div', { class: 'cal-legend' },
      h('span', {}, h('i', { style: { background: 'var(--primary)' } }), 'Timur — MTs'),
      h('span', {}, h('i', { style: { background: 'var(--warning)' } }), 'Selatan/Barat — MA & LBM'),
      h('span', {}, h('i', { style: { background: 'var(--info)' } }), 'Ketiga'))
  );
}

function openDayDialog(dateKey, schedules, maps) {
  const list = h('div', { class: 'list' });
  if (!schedules.length) list.appendChild(h('div', { class: 'text-muted text-sm', style: { padding: '10px 0' } }, 'Belum ada jadwal pada tanggal ini.'));
  for (const s of schedules) {
    const tone = s.status === 'DITERBITKAN' ? 'success' : 'warning';
    list.appendChild(h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
        h('div', { class: 'li-sub' }, `${s.musyrif?.name || s.musyrifUid || '—'} · ${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)}`)),
      badge(s.status, tone),
      h('button', { class: 'btn btn-ghost btn-sm', html: icon('chevron-right', 15), onclick: e => { e.stopPropagation(); dlg.close(); navigate(`/schedule?id=${s.id}`); } })
    ));
    list.lastChild.addEventListener('click', () => { dlg.close(); navigate(`/schedule?id=${s.id}`); });
  }
  const add = h('button', { class: 'btn btn-primary btn-block mt-3', html: icon('plus', 16) }, ' Buat Jadwal di Tanggal Ini');
  add.addEventListener('click', () => { dlg.close(); openScheduleFormDialog({ dateKey }); });
  const dlg = openDialog({ title: fmtDateKey(dateKey), content: h('div', {}, list, add) });
}

function scheduleList(rows, maps) {
  if (!rows.length) {
    return h('div', { class: 'card' }, emptyState({
      icon: 'calendar', title: 'Belum ada jadwal yang diterbitkan',
      desc: 'Buat jadwal dengan memilih tanggal, lokasi, shift, dan musyrif. Jadwal dimulai sebagai DRAFT lalu diterbitkan.',
      actionLabel: 'Buat Jadwal', onAction: () => openScheduleFormDialog()
    }));
  }
  const card = h('div', { class: 'card' });
  const table = h('table', { class: 'tbl' });
  table.append(
    h('thead', {}, h('tr', {}, h('th', {}, 'Tanggal'), h('th', {}, 'Lokasi'), h('th', {}, 'Shift'), h('th', {}, 'Jam'), h('th', {}, 'Musyrif'), h('th', {}, 'Status'), h('th', {}, ''))),
    h('tbody', {}, rows.map(s => {
      const tr = h('tr', {},
        h('td', {}, fmtDateKey(s.date, 'short')),
        h('td', {}, s.location?.name || '—'),
        h('td', {}, s.shift?.name || '—'),
        h('td', { class: 'mono' }, `${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)}`),
        h('td', {}, `${s.musyrif?.name || '—'}${s.actualUid && s.actualUid !== s.musyrifUid ? ' → ' + (s.actualUser?.name || '') : ''}`),
        h('td', {}, badge(s.status, s.status === 'DITERBITKAN' ? 'success' : 'warning')),
        h('td', {}, scheduleRowActions(s, () => renderSchedules()))
      );
      return tr;
    }))
  );
  card.appendChild(h('div', { class: 'table-wrap' }, table));
  return card;
}

function scheduleRowActions(s, onDone) {
  const wrap = h('div', { class: 'flex', style: { gap: '2px' } });
  const open = h('button', { class: 'btn btn-ghost btn-sm', html: icon('eye', 15) });
  open.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
  wrap.appendChild(open);
  if (s.status === 'DRAFT') {
    const pub = h('button', { class: 'btn btn-primary btn-sm' }, 'Terbitkan');
    pub.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Terbitkan Jadwal', message: `Terbitkan jadwal ${s.location?.name} — ${s.shift?.name} pada ${fmtDateKey(s.date)}? Musyrif akan menerima notifikasi.`, okLabel: 'Terbitkan' })) {
        try { await publishSchedules([s.id]); toast('Jadwal diterbitkan.', 'success'); onDone(); } catch (e) { toast(e.message, 'error'); }
      }
    });
    wrap.appendChild(pub);
    const del = h('button', { class: 'btn btn-ghost btn-sm', style: { color: 'var(--danger)' }, html: icon('trash', 15) });
    del.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Hapus Draft', message: 'Hapus jadwal draft ini?', okLabel: 'Hapus', danger: true })) {
        try { await deleteDraftSchedule(s.id); toast('Draft dihapus.', 'success'); onDone(); } catch (e) { toast(e.message, 'error'); }
      }
    });
    wrap.appendChild(del);
  } else {
    const edit = h('button', { class: 'btn btn-ghost btn-sm', html: icon('edit', 15) });
    edit.addEventListener('click', () => openScheduleEditDialog(s, onDone));
    wrap.appendChild(edit);
  }
  return wrap;
}

/* ---------------- Formulir pembuatan/edit jadwal ---------------- */

export async function openScheduleFormDialog(prefill = {}) {
  const [maps] = await Promise.all([fetchMaps()]);
  const locations = maps.locations.filter(l => l.active !== false);
  const shifts = maps.shifts.filter(s => s.active !== false);
  const musyrif = maps.users.filter(u => u.role === 'musyrif' && u.status === 'AKTIF');

  if (!locations.length || !shifts.length || !musyrif.length) {
    openDialog({ title: 'Data Belum Lengkap', content: h('div', { class: 'notice-card warn' },
      h('span', { html: icon('alert-triangle', 18), style: { flex: 'none' } }),
      h('span', {}, 'Perlu data lokasi, shift, dan musyrif aktif terlebih dahulu.' +
        (!locations.length ? ' Tambahkan lokasi di menu Lokasi Tugas.' : '') +
        (!shifts.length ? ' Atur shift di menu Pengaturan Shift.' : '') +
        (!musyrif.length ? ' Aktivasi akun musyrif terlebih dahulu.' : ''))) });
    return;
  }

  const dateF = textField({ label: 'Tanggal', type: 'date', required: true, value: prefill.dateKey || schedState.cursor || todayKey() });
  const regionF = selectField({ label: 'Wilayah', required: true, value: prefill.region || '',
    options: [{ value: '', label: '— Pilih —' }, { value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }] });
  const locF = selectField({ label: 'Lokasi', required: true, options: locations.filter(l => !prefill.region || l.region === (prefill.region || '')).map(l => ({ value: l.id, label: l.name })) });
  const shiftF = selectField({ label: 'Shift', required: true, options: shifts.filter(s => !prefill.region || s.region === (prefill.region || '')).map(s => ({ value: s.id, label: `${s.name} (${s.startTime}–${s.endTime})` })) });
  const musF = selectField({ label: 'Musyrif Utama', required: true, options: musyrif.map(u => ({ value: u.id, label: u.name })) });
  const noteF = textField({ label: 'Keterangan (opsional)' });

  regionF.input.addEventListener('change', () => {
    const r = regionF.input.value;
    locF.input.innerHTML = '';
    locations.filter(l => l.region === r).forEach(l => locF.input.appendChild(h('option', { value: l.id }, l.name)));
    shiftF.input.innerHTML = '';
    shifts.filter(s => s.region === r).forEach(s => shiftF.input.appendChild(h('option', { value: s.id }, `${s.name} (${s.startTime}–${s.endTime})`)));
  });
  if (prefill.region) regionF.input.dispatchEvent(new Event('change'));
  if (prefill.locationId) locF.input.value = prefill.locationId;
  if (prefill.shiftId) shiftF.input.value = prefill.shiftId;

  const warnBox = h('div', {});
  const check = async () => {
    warnBox.innerHTML = '';
    const uid = musF.input.value, dk = dateF.input.value, sid = shiftF.input.value, lid = locF.input.value;
    if (!uid || !dk || !sid || !lid) return;
    const existing = await fetchSchedules({ start: dk, end: dk });
    const all = await fetchSchedules({ start: addDays(dk, -1), end: addDays(dk, 1) });
    const av = await fetchMonthAvailability(monthKeyOf(dk));
    const avDoc = av.find(a => a.uid === uid);
    const res = checkPlacement({ dateKey: dk, locationId: lid, shiftId: sid, musyrifUid: uid },
      all, maps.shiftsById, avDoc?.dates);
    if (res.duplicateSlot) warnBox.appendChild(h('div', { class: 'notice-card warn mb-2' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, 'Slot lokasi+shift pada tanggal ini sudah memiliki musyrif utama.')));
    if (res.timeClashes.length) warnBox.appendChild(h('div', { class: 'notice-card warn mb-2' }, h('span', { html: icon('clock', 16), style: { flex: 'none' } }), h('span', {}, `Musyrif ini sudah bertugas pada waktu yang berbenturan (${res.timeClashes.length} jadwal lain).`)));
    if (res.notAvailable) warnBox.appendChild(h('div', { class: 'notice-card warn mb-2' }, h('span', { html: icon('info', 16), style: { flex: 'none' } }), h('span', {}, 'Musyrif tidak mencantumkan ketersediaan untuk tanggal/shift ini.')));
    if (!warnBox.children.length) warnBox.appendChild(h('div', { class: 'notice-card ok' }, h('span', { html: icon('check-circle', 16), style: { flex: 'none' } }), h('span', {}, 'Tidak ada benturan. Slot tersedia.')));
  };
  [dateF, locF, shiftF, musF].forEach(f => f.input.addEventListener('change', check));

  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      const dk = dateF.input.value, lid = locF.input.value, sid = shiftF.input.value, uid = musF.input.value;
      if (!dk || !lid || !sid || !uid) { toast('Lengkapi tanggal, lokasi, shift, dan musyrif.', 'error'); return; }
      const loc = maps.locationsById[lid];
      try {
        const id = await createSchedule({ dateKey: dk, locationId: lid, shiftId: sid, region: loc.region, musyrifUid: uid, note: noteF.input.value.trim() });
        toast('Jadwal DRAFT dibuat. Terbitkan agar musyrif menerima notifikasi.', 'success');
        dlg.close();
        if (prefill.onCreated) prefill.onCreated(id); else renderSchedules();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan sebagai DRAFT')
  );

  const dlg = openDialog({
    title: 'Buat Jadwal',
    content: h('div', {},
      h('div', { class: 'form-row cols-2' }, dateF, regionF),
      locF, shiftF, musF, noteF, warnBox),
    footer: foot
  });
}

function openScheduleEditDialog(s, onDone) {
  const musyrifSel = selectField({ label: 'Musyrif Utama', required: true, value: s.musyrifUid });
  fetchMaps().then(({ users }) => {
    users.filter(u => u.role === 'musyrif' && u.status === 'AKTIF').forEach(u => musyrifSel.input.appendChild(h('option', { value: u.id }, u.name)));
    musyrifSel.input.value = s.musyrifUid;
  });
  const noteF = textField({ label: 'Keterangan', value: s.note || '' });
  const hist = h('div', { class: 'audit-detail' }, (s.editHistory || []).slice(-5).map(x => `${fmtTs((x.at ? Date.parse(x.at) : 0))} — ${x.by}: ${x.changed}`).join('\n') || 'Belum ada riwayat perubahan.');
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      try {
        await updateSchedule(s.id, { musyrifUid: musyrifSel.input.value, note: noteF.input.value.trim() }, s);
        toast('Jadwal diperbarui dengan riwayat perubahan.', 'success'); dlg.close(); onDone();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan Perubahan')
  );
  const dlg = openDialog({ title: 'Perbarui Jadwal Diterbitkan', content: h('div', {},
    h('p', { class: 'text-sm text-muted mb-3' }, `Perubahan dicatat pada riwayat jadwal dan musyrif baru menerima notifikasi. Jadwal asli: ${fmtDateKey(s.date)} · ${s.location?.name} · ${s.shift?.name}.`),
    musyrifSel, noteF, h('div', { class: 'section-title' }, 'Riwayat Perubahan'), hist), footer: foot });
}

/* ================= DETAIL JADWAL (HUB OPERASIONAL) ================= */

async function renderScheduleDetail(root, params) {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Detail Jadwal', content });
  const maps = await fetchMaps();
  const { getSchedule } = await import('../services/scheduling.js');
  const s = await getSchedule(params.id);
  if (!s) { content.innerHTML = ''; content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'alert-triangle', title: 'Jadwal tidak ditemukan' }))); return; }
  const sched = hydrateSchedules([s], maps)[0];
  const [att, look, templates, leaves] = await Promise.all([
    getAttendance(s.id), getLookbook(s.id), fetchTemplates(), fetchLeaves({})
  ]);
  const tpl = templates.find(t => t.shiftId === s.shiftId);
  const ckResult = await fetchChecklistResult(s.id);
  const st = sched.shift ? deriveStatus({
    dateKey: s.date, shift: sched.shift, attendance: att,
    leaveApproved: leaves.some(l => l.status === 'DISETUJUI' && l.uid === s.musyrifUid && l.date === s.date && l.shiftId === s.shiftId),
    isReplaced: !!s.replacementId, isOriginal: true
  }) : { status: '—', ended: false, checkInStatus: null };

  const isMine = sched.musyrifUid === state.user.uid || (sched.actualUid && sched.actualUid === state.user.uid);
  const canManage = canManageSchedules();

  content.innerHTML = '';
  content.appendChild(h('div', { class: 'flex-between mb-3' },
    h('div', {},
      h('div', { style: { fontWeight: '800', fontSize: '1.05rem' } }, `${sched.location?.name || '—'} · ${sched.shift?.name || '—'}`),
      h('div', { class: 'text-muted text-sm mt-1' }, `${fmtDateKey(s.date)} · ${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB (${fmtDurMin(sched.shift ? shiftDurationMin(sched.shift) : 0)})`)),
    badge(s.status === 'DITERBITKAN' ? 'Diterbitkan' : 'Draft', s.status === 'DITERBITKAN' ? 'success' : 'warning')
  ));

  // Kartu absensi
  const attCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('check-circle', 18) }), 'Absensi',
      h('span', { class: 'tail' }, badge(ATT_STATUS_LABEL[st.status] || st.status, ATT_STATUS_TONE[st.status] || 'neutral'))),
    attStatusBody(sched, att, st, isMine)
  );
  content.appendChild(attCard);

  // Checklist
  if (tpl) {
    const prog = checklistProgress(tpl, ckResult);
    const ckCard = h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('clipboard', 18) }), 'Checklist Shift',
        h('span', { class: 'tail' }, `${prog.done + prog.skipped}/${prog.total} (${prog.pct}%)`)),
      h('div', { class: 'progress mb-3' }, h('div', { class: 'fill ' + (prog.pct === 100 ? 'ok' : ''), style: { width: prog.pct + '%' } })),
      checklistBody(sched, tpl, ckResult, isMine && st.status !== 'TIDAK_HADIR' && st.status !== 'IZIN')
    );
    content.appendChild(ckCard);
  } else if (canManage || isMine) {
    content.appendChild(h('div', { class: 'notice-card warn' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, 'Shift ini belum memiliki template checklist.')));
  }

  // Tugas tambahan hari itu (MTs)
  if (sched.shift?.type === 'MTS' || sched.region === REGIONS.TIMUR) {
    const tasks = await fetchTasks({ start: s.date, end: s.date });
    const mine = tasks.filter(t => t.uid === sched.musyrifUid || t.uid === sched.actualUid);
    if (mine.length) {
      content.appendChild(h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('span', { html: icon('briefcase', 18) }), 'Tugas Tambahan MTs'),
        mine.map(t => h('div', { class: 'kv' },
          h('span', { class: 'k' }, t.title), h('span', { class: 'v' }, badge((t.status || '').replace(/_/g, ' '), t.status === 'SELESAI' ? 'success' : 'info'))))
      ));
    }
  }

  // Lookbook
  const lbCard = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('book', 18) }), 'Lookbook',
      h('span', { class: 'tail' }, badge(look ? 'Sudah Mengisi' : 'Belum Mengisi', look ? 'success' : 'warning'))),
    lookbookBody(sched, look, st, isMine)
  );
  content.appendChild(lbCard);

  // Riwayat koreksi (untuk admin/koordinator)
  if (canManage && att?.corrections?.length) {
    content.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('shield', 18) }), 'Riwayat Koreksi'),
      att.corrections.map(c => h('div', { class: 'audit-detail' },
        `${fmtTs(Date.parse(c.at))} — ${c.by}\nAlasan: ${c.reason}\nPerubahan: ${JSON.stringify(c.after || {})}`))
    ));
  }
}

function attStatusBody(sched, att, st, isMine) {
  const wrap = h('div', {});
  const canAct = isMine && sched.status === 'DITERBITKAN';
  const rows = h('div', {});
  rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Musyrif Utama'), h('span', { class: 'v' }, sched.musyrif?.name || '—')));
  if (sched.actualUid && sched.actualUid !== sched.musyrifUid) rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Pelaksana (Pengganti)'), h('span', { class: 'v' }, sched.actualUser?.name || '—')));
  rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Check-in'), h('span', { class: 'v' }, att?.checkInAt ? fmtTs(att.checkInAt.toMillis?.() ?? att.checkInAt) : '—')));
  rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Status Check-in'), h('span', { class: 'v' }, att?.checkInStatus ? ATT_STATUS_LABEL[att.checkInStatus] : '—')));
  rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Check-out'), h('span', { class: 'v' }, att?.checkOutAt ? fmtTs(att.checkOutAt.toMillis?.() ?? att.checkOutAt) : '—')));
  wrap.appendChild(rows);

  const photoRow = h('div', { class: 'photo-grid mt-3' });
  wrap.appendChild(photoRow);
  loadPhotos(photoRow, att?.checkInPhoto, 'Foto Check-in');
  loadPhotos(photoRow, att?.checkOutPhoto, 'Foto Check-out');

  if (canAct) {
    const btnRow = h('div', { class: 'flex mt-3', style: { gap: '10px' } });
    if (!att?.checkInAt) {
      const b = h('button', { class: 'btn btn-primary btn-block', html: icon('camera', 17) }, ' Check-in (Kamera)');
      b.addEventListener('click', async () => {
        const blob = await capturePhoto('Foto bukti check-in. Foto wajib dan tidak dapat diunggah dari galeri.');
        if (!blob) return;
        try {
          b.disabled = true;
          await checkIn(sched, blob);
          toast('Check-in tersimpan. Waktu menggunakan jam server.', 'success');
          window.location.reload();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      });
      btnRow.appendChild(b);
    } else if (!att?.checkOutAt) {
      const b = h('button', { class: 'btn btn-primary btn-block', html: icon('camera', 17) }, ' Check-out (Kamera)');
      b.addEventListener('click', async () => {
        const blob = await capturePhoto('Foto bukti check-out.');
        if (!blob) return;
        try {
          b.disabled = true;
          await checkOut(sched, blob);
          toast('Check-out tersimpan.', 'success');
          window.location.reload();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      });
      btnRow.appendChild(b);
    }
    if (btnRow.children.length) wrap.appendChild(btnRow);
  } else if (isMine && sched.status !== 'DITERBITKAN') {
    wrap.appendChild(h('div', { class: 'notice-card info mt-3' }, h('span', { html: icon('info', 16), style: { flex: 'none' } }), h('span', {}, 'Jadwal masih DRAFT — absensi dibuka setelah jadwal diterbitkan koordinator.')));
  }
  return wrap;
}

async function loadPhotos(container, photoMeta, label) {
  if (!photoMeta) return;
  const img = h('img', { class: 'photo-thumb', alt: label });
  container.appendChild(img);
  try {
    const src = await getPhotoSrc(photoMeta);
    if (src) { img.src = src; img.addEventListener('click', () => import('../core/ui.js').then(({ photoViewer }) => photoViewer(src))); }
  } catch (e) { img.replaceWith(h('div', { class: 'text-muted text-sm' }, label + ': gagal memuat')); }
}

function checklistBody(sched, tpl, result, canFill) {
  const wrap = h('div', {});
  for (const item of tpl.items) {
    const r = result?.items?.[item.id];
    const tone = r?.status === 'SELESAI' ? 'success' : r?.status === 'DILEWATI' ? 'warning' : 'neutral';
    const row = h('div', { class: 'ck-item' },
      h('div', { class: 'ck-body' },
        h('div', { class: 'ck-label' }, item.label),
        h('div', { class: 'ck-meta' }, r ? `${CK_STATUS_LABEL[r.status]} · oleh ${r.byName || ''}${r.at ? ' · ' + fmtTs(Date.now()) : ''}` : 'Belum diisi'),
        h('div', { class: 'ck-actions' },
          r?.photo ? h('img', { class: 'photo-thumb', style: { width: '56px', height: '56px' }, src: '', alt: 'bukti' }) : null,
          canFill ? h('button', { class: 'btn btn-primary btn-sm', html: icon('camera', 15) }, ' Selesai + Foto') : null,
          canFill ? h('button', { class: 'btn btn-secondary btn-sm' }, 'Lewati') : null
        )
      ),
      r ? badge(CK_STATUS_LABEL[r.status], tone) : badge('Belum', 'neutral')
    );
    if (r?.photo) getPhotoSrc(r.photo).then(src => { const img = row.querySelector('img.photo-thumb'); if (img && src) { img.src = src; img.addEventListener('click', () => import('../core/ui.js').then(({ photoViewer }) => photoViewer(src))); } });
    if (canFill) {
      const [doneBtn, skipBtn] = row.querySelectorAll('.ck-actions .btn');
      doneBtn.addEventListener('click', async () => {
        const blob = await capturePhoto('Foto bukti penyelesaian item checklist.');
        if (!blob) return;
        try {
          await saveChecklistItem(sched, item.id, 'SELESAI', blob);
          toast('Item tersimpan dengan foto bukti.', 'success');
          window.location.reload();
        } catch (e) { toast(e.message, 'error'); }
      });
      skipBtn.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Lewati Item', message: `Tandai "${item.label}" sebagai DILEWATI? Item tetap terlihat oleh koordinator.`, okLabel: 'Lewati', danger: true })) {
          try { await saveChecklistItem(sched, item.id, 'DILEWATI', null); toast('Item ditandai dilewati.', 'success'); window.location.reload(); }
          catch (e) { toast(e.message, 'error'); }
        }
      });
    }
    wrap.appendChild(row);
  }
  return wrap;
}

function lookbookBody(sched, look, st, isMine) {
  const wrap = h('div', {});
  if (look) {
    wrap.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Status'), h('span', { class: 'v' }, look.hasIncident ? 'ADA KEJADIAN' : 'TIDAK ADA KEJADIAN (Nihil)')));
    if (look.nihilNote) wrap.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Catatan Nihil'), h('span', { class: 'v' }, look.nihilNote)));
    wrap.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Diisi'), h('span', { class: 'v' }, fmtTs((look.createdAt?.seconds || 0) * 1000))));
    return wrap;
  }
  const eligible = isMine && (st.status === 'BERLANGSUNG' || st.ended);
  if (!isMine) { wrap.appendChild(h('div', { class: 'text-muted text-sm' }, 'Lookbook diisi oleh musyrif pelaksana setelah shift berjalan/berakhir.')); return wrap; }
  if (!eligible) { wrap.appendChild(h('div', { class: 'text-muted text-sm' }, 'Lookbook dapat diisi setelah check-in dan mendekati/lepas shift.')); return wrap; }
  const btn = h('button', { class: 'btn btn-primary', html: icon('book', 16) }, ' Isi Lookbook');
  btn.addEventListener('click', () => openLookbookDialog(sched));
  wrap.appendChild(btn);
  return wrap;
}

export async function openLookbookDialog(sched) {
  const noteF = textareaField({ label: 'Catatan (opsional untuk nihil)' });
  const foot = h('div', { class: 'dialog-foot' });
  const dlg = openDialog({
    title: 'Lookbook — ' + fmtDateKey(sched.date),
    content: h('div', {},
      h('p', { class: 'text-sm text-muted mb-3' }, 'Wajib diisi setelah setiap shift. Pilih kondisi kejadian:'),
      h('div', { class: 'flex', style: { gap: '10px' } },
        h('button', { class: 'btn btn-secondary', style: { flex: '1' }, html: icon('check', 17) }, ' Tidak Ada Kejadian'),
        h('button', { class: 'btn btn-primary', style: { flex: '1' }, html: icon('alert-triangle', 17) }, ' Ada Kejadian')),
      h('div', { class: 'mt-3' }, noteF)),
    footer: foot
  });
  const [btnNihil, btnKejadian] = dlg.body.querySelectorAll('.flex > .btn');
  btnNihil.addEventListener('click', async () => {
    try {
      await saveLookbook(sched, false, noteF.input.value);
      toast('Laporan nihil kejadian tersimpan.', 'success');
      dlg.close(); window.location.reload();
    } catch (e) { toast(e.message, 'error'); }
  });
  btnKejadian.addEventListener('click', () => {
    dlg.close();
    openIncidentForm(sched);
  });
}

/* ---------------- Formulir laporan kejadian ---------------- */

export async function openIncidentForm(sched = null) {
  const catF = selectField({ label: 'Kategori Laporan', required: true,
    options: [{ value: '', label: '— Pilih —' }, ...Object.entries(INCIDENT_CATEGORIES).map(([v, l]) => ({ value: v, label: l }))] });

  // Field dinamis per kategori
  const dyn = h('div', {});
  const FIELDS = {
    PELANGGARAN_SANTRI: [['namaSantri', 'Nama Santri', 'text'], ['kamar', 'Kamar', 'text'], ['jenis', 'Jenis Pelanggaran', 'text'], ['kronologi', 'Kronologi', 'textarea'], ['penanganan', 'Penanganan', 'textarea']],
    KONDISI_KAMAR: [['namaKamar', 'Nama Kamar', 'text'], ['jenis', 'Jenis Kondisi', 'text'], ['deskripsi', 'Deskripsi', 'textarea'], ['tindakan', 'Tindakan', 'textarea']],
    SANTRI_SAKIT: [['namaSantri', 'Nama Santri', 'text'], ['kamar', 'Kamar', 'text'], ['keluhan', 'Keluhan', 'textarea'], ['penanganan', 'Penanganan', 'textarea'], ['keterangan', 'Keterangan', 'textarea']],
    FASILITAS: [['namaFasilitas', 'Nama Fasilitas', 'text'], ['lokasi', 'Lokasi', 'text'], ['kerusakan', 'Kerusakan', 'text'], ['deskripsi', 'Deskripsi', 'textarea'], ['tindakan', 'Tindakan', 'textarea']],
    LAIN_LAIN: [['judul', 'Judul', 'text'], ['lokasi', 'Lokasi', 'text'], ['kronologi', 'Kronologi', 'textarea'], ['penanganan', 'Penanganan', 'textarea'], ['keterangan', 'Keterangan', 'text']]
  };
  let inputs = [];
  function redraw() {
    dyn.innerHTML = ''; inputs = [];
    const fields = FIELDS[catF.input.value] || [];
    for (const [key, label, type] of fields) {
      const f = type === 'textarea'
        ? textareaField({ label, required: true })
        : textField({ label, required: key !== 'keterangan' });
      f.dataset.key = key;
      inputs.push(f);
      dyn.appendChild(f);
    }
  }
  catF.input.addEventListener('change', redraw);

  const photos = [];
  const photoGrid = h('div', { class: 'photo-grid' });
  const addPhotoBtn = h('button', { class: 'btn btn-secondary btn-sm', html: icon('camera', 15) }, ' Tambah Dokumentasi');
  addPhotoBtn.addEventListener('click', async () => {
    const blob = await capturePhoto('Foto dokumentasi kejadian.');
    if (!blob) return;
    photos.push(blob);
    const url = URL.createObjectURL(blob);
    const img = h('img', { class: 'photo-thumb', src: url });
    img.addEventListener('click', () => img.remove());
    photoGrid.appendChild(img);
    toast(`${photos.length} foto siap diunggah.`, 'info');
  });

  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      if (!catF.input.value) { toast('Pilih kategori laporan.', 'error'); return; }
      const data = {};
      for (const f of inputs) {
        const val = f.input.value.trim();
        if (!val && f.querySelector('label')?.textContent.includes('*')) { toast('Lengkapi field wajib.', 'error'); return; }
        data[f.dataset.key] = val;
      }
      try {
        const { createIncident } = await import('../services/journal.js');
        const savedPhotos = [];
        for (const blob of photos) savedPhotos.push(await savePhoto(blob, { kind: 'INCIDENT', scheduleId: sched?.id || '' }));
        await createIncident({ category: catF.input.value, scheduleId: sched?.id || '', dateKey: sched?.date || todayKey(), data, photos: savedPhotos });
        // Jika dari lookbook: simpan lookbook dengan hasIncident true
        if (sched) {
          try { await saveLookbook(sched, true, ''); } catch (e) { /* sudah ada → abaikan */ }
        }
        toast('Laporan kejadian tersimpan.', 'success');
        dlg.close();
        window.location.reload();
      } catch (e) { toast(e.message || 'Gagal menyimpan laporan.', 'error'); }
    } }, 'Simpan Laporan')
  );

  const dlg = openDialog({
    title: 'Laporan Kejadian' + (sched ? ` — ${fmtDateKey(sched.date, 'short')}` : ''),
    content: h('div', {}, catF, dyn, h('div', { class: 'section-title' }, 'Dokumentasi Foto (opsional)'), photoGrid, addPhotoBtn),
    footer: foot
  });
}

/* ================= JADWAL MUSYRIF ================= */

async function renderMySchedule() {
  const content = h('div', {});
  renderPage({ title: 'Jadwal Saya', subtitle: 'Jadwal pribadi dan seluruh jadwal yang diterbitkan', content });
  const maps = await fetchMaps();
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const all = hydrateSchedules(await fetchSchedules({ start: b.start, end: b.end }), maps)
    .filter(s => s.status === 'DITERBITKAN');
  const mine = all.filter(s => s.musyrifUid === uid || (s.actualUid && s.actualUid === uid));
  const atts = await fAtt({ start: b.start, end: b.end, uid });
  const attById = Object.fromEntries(atts.map(a => [a.scheduleId, a]));
  const leaveKeys = await fetchApprovedLeaveKeys({ start: b.start, end: b.end });
  const { fetchReplacements } = await import('../services/leave.js');
  const repl = new Set((await fetchReplacements()).map(r => r.originalScheduleId));

  content.innerHTML = '';
  content.appendChild(h('div', { class: 'section-title' }, 'Jadwal Pribadi (bulan ini)'));
  if (!mine.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'calendar', title: 'Belum ada jadwal pribadi', desc: 'Koordinator menerbitkan jadwal berdasarkan ketersediaan Anda. Lengkapi ketersediaan bulanan agar dapat dijadwalkan.', actionLabel: 'Isi Ketersediaan', onAction: () => navigate('/my-availability') })));
  } else {
    const card = h('div', { class: 'card' }, h('div', { class: 'list' }));
    for (const s of mine) {
      const st = s.shift ? deriveStatus({ dateKey: s.date, shift: s.shift, attendance: attById[s.id], leaveApproved: leaveKeys.has(`${uid}|${s.date}|${s.shiftId}`), isReplaced: repl.has(s.id), isOriginal: s.musyrifUid === uid }) : { status: '—' };
      const li = h('div', { class: 'list-item clickable' },
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, `${fmtDateKey(s.date, 'short')} · ${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
          h('div', { class: 'li-sub' }, `${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB`)),
        badge(ATT_STATUS_LABEL[st.status] || st.status, ATT_STATUS_TONE[st.status] || 'neutral')
      );
      li.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
      card.firstChild.appendChild(li);
    }
    content.appendChild(card);
  }

  content.appendChild(h('div', { class: 'section-title' }, 'Seluruh Jadwal Musyrif (diterbitkan)'));
  if (!all.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'calendar', title: 'Belum ada jadwal diterbitkan', desc: 'Belum ada jadwal yang diterbitkan untuk bulan ini.' })));
  } else {
    const card = h('div', { class: 'card' }, h('div', { class: 'list' }));
    for (const s of all.sort((a, b2) => a.date.localeCompare(b2.date))) {
      card.firstChild.appendChild(h('div', { class: 'list-item' },
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, `${fmtDateKey(s.date, 'short')} · ${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
          h('div', { class: 'li-sub' }, `${s.musyrif?.name || '—'} · ${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB`)),
        s.musyrifUid === uid || s.actualUid === uid ? badge('Anda', 'primary') : null
      ));
    }
    content.appendChild(card);
  }
}

/* ================= KETERSEDIAAN MUSYRIF ================= */

async function renderMyAvailability() {
  const content = h('div', {});
  const now = new Date();
  let month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  renderPage({ title: 'Ketersediaan Bulanan', subtitle: 'Pilih tanggal dan shift yang Anda dapat kerjakan', content });

  const maps = await fetchMaps();
  const shifts = maps.shifts.filter(s => s.active !== false);
  if (!shifts.length) {
    content.innerHTML = '';
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'clock', title: 'Shift belum diatur', desc: 'Administrator belum mengatur shift. Hubungi koordinator.' })));
    return;
  }

  const existing = await getAvailability(state.user.uid, month);
  const selection = new Map(Object.entries(existing?.dates || {}).map(([k, v]) => [k, new Set(v)]));
  const late = isAvailabilityLate(month);

  const head = h('div', { class: 'flex-between mb-3' },
    h('div', { class: 'cal-title' }, MONTH_NAMES[now.getMonth()] + ' ' + now.getFullYear()),
    h('span', { class: 'badge ' + (late ? 'b-warning' : 'b-neutral') }, late ? 'Melewati batas pengajuan (' + (state.settings.availabilityDeadlineDay || 25) + ') — masih dapat mengisi' : `Batas pengajuan: tanggal ${state.settings.availabilityDeadlineDay || 25}`)
  );
  content.appendChild(head);

  const gridWrap = h('div', { class: 'card' });
  content.appendChild(gridWrap);
  drawAvailabilityGrid();

  const legend = h('div', { class: 'cal-legend' }, shifts.map(s => h('span', {}, h('i', { style: { background: shiftColor(s) } }), `${s.name} (${s.startTime}–${s.endTime})`)));
  content.appendChild(legend);

  const saveBtn = h('button', { class: 'btn btn-primary btn-block', style: { marginTop: '14px' }, html: icon('send', 16) }, ' Simpan Ketersediaan');
  const countEl = h('span', { class: 'text-muted text-sm' });
  saveBtn.addEventListener('click', async () => {
    const dates = {};
    for (const [k, set] of selection.entries()) if (set.size) dates[k] = [...set];
    try {
      saveBtn.disabled = true;
      await submitAvailability(state.user.uid, month, dates);
      toast(`Ketersediaan tersimpan (${Object.keys(dates).length} tanggal).`, 'success');
    } catch (e) { toast(e.message, 'error'); }
    saveBtn.disabled = false;
  });
  content.appendChild(saveBtn);

  function shiftColor(s) { return s.region === REGIONS.TIMUR ? 'var(--primary)' : 'var(--info)'; }

  function drawAvailabilityGrid() {
    const b = monthBounds(month);
    const grid = monthGrid(b.y, b.mo);
    const gridEl = h('div', { class: 'cal-grid' });
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(d => gridEl.appendChild(h('div', { class: 'cal-dow' }, d)));
    for (const c of grid.weeks.flat()) {
      const sel = selection.get(c.key) || new Set();
      const cell = h('button', { class: 'cal-cell' + (c.out ? ' dim' : '') + (c.key === todayKey() ? ' today' : '') },
        h('span', {}, String(c.day)),
        [...sel].slice(0, 3).map((sid, i) => h('span', { class: `ev ev-${(i % 3) + 1}` }))
      );
      cell.addEventListener('click', () => {
        if (c.out) return;
        openShiftPicker(c.key, sel);
      });
      gridEl.appendChild(cell);
    }
    gridWrap.innerHTML = '';
    gridWrap.appendChild(gridEl);
  }

  function openShiftPicker(dateKey, sel) {
    const rows = h('div', {});
    for (const s of shifts) {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = sel.has(s.id);
      cb.addEventListener('change', () => { if (cb.checked) sel.add(s.id); else sel.delete(s.id); });
      rows.appendChild(h('label', { class: 'switch-row' },
        h('div', {}, h('div', { style: { fontWeight: '600', fontSize: '.88rem' } }, s.name), h('div', { class: 'help' }, `${s.startTime}–${s.endTime} WIB · ${fmtDurMin(shiftDurationMin(s))}`)),
        h('label', { class: 'switch' }, cb, h('span', { class: 'track' }))
      ));
    }
    const clearBtn = h('button', { class: 'btn btn-ghost btn-sm btn-block mt-2' }, 'Kosongkan tanggal ini');
    clearBtn.addEventListener('click', () => { sel.clear(); dlg.close(); drawAvailabilityGrid(); });
    const dlg = openDialog({ title: fmtDateKey(dateKey), content: h('div', {}, rows, clearBtn) });
  }
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/schedules': { roles: ['admin', 'koordinator'], render: renderSchedules },
  '/schedule': { anyRole: true, render: renderScheduleDetail },
  '/my-schedule': { roles: ['musyrif'], render: renderMySchedule },
  '/my-availability': { roles: ['musyrif'], render: renderMyAvailability }
});
