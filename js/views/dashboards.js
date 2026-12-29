/* ============================================================
   views/dashboards.js — Dashboard Administrator / Koordinator / Musyrif
   ------------------------------------------------------------
   Seluruh angka dihitung dari data Firestore nyata.
   Database kosong → angka 0 dan grafik "data belum tersedia".
   ============================================================ */

import { h, icon, emptyState, badge, loadScriptOnce, toast } from '../core/ui.js';
import { state, role, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps, hydrateSchedules } from '../services/hydrate.js';
import { fetchSchedules } from '../services/scheduling.js';
import { fetchAttendances, finalizeOverdue, fetchAttendances as fAtt } from '../services/attendance.js';
import { fetchApprovedLeaveKeys } from '../services/leave.js';
import { fetchReplacements } from '../services/leave.js';
import { fetchLeaves } from '../services/leave.js';
import { fetchTasks } from '../services/tasks.js';
import { fetchLookbooks } from '../services/journal.js';
import { fetchTemplates, fetchLocations } from '../services/master.js';
import { fetchChecklistResult } from '../services/attendance.js';
import { storageUsage } from '../services/photos.js';
import { fmtBytes } from '../core/ui.js';
import { deriveStatus } from '../core/engine.js';
import { todayKey, addDays, monthBounds, fmtDateKey, monthKeyOf, fmtTs, fmtHhmm } from '../core/time.js';

function statCard(ic, value, label, toneClass = 'b-primary') {
  return h('div', { class: 'stat-card' },
    h('div', { class: `stat-icon badge ${toneClass}`, html: icon(ic, 20) }),
    h('div', {}, h('div', { class: 'stat-val' }, String(value)), h('div', { class: 'stat-label' }, label))
  );
}

/* ---------------- Data bersama ---------------- */

async function loadOperationalData({ month = false, uid = '' } = {}) {
  const today = todayKey();
  const maps = await fetchMaps();
  const bounds = monthBounds(todayKey());
  const schedAll = await fetchSchedules({ start: bounds.start, end: bounds.end, uid: uid || '' });
  const schedToday = uid
    ? schedAll.filter(s => s.date === today && (s.musyrifUid === uid || s.actualUid === uid))
    : schedAll.filter(s => s.date === today);
  const attAll = await fetchAttendances({ start: bounds.start, end: bounds.end, uid: uid || '' });
  const attToday = attAll.filter(a => a.date === today && (uid ? a.uid === uid || a.plannedUid === uid : true));
  const attById = Object.fromEntries(attAll.map(a => [a.scheduleId, a]));
  const [leaveKeys, replacements, leaves, tasks, lookbooks] = await Promise.all([
    fetchApprovedLeaveKeys({ start: bounds.start, end: bounds.end }),
    fetchReplacements(),
    fetchLeaves({}),
    fetchTasks({ start: bounds.start, end: bounds.end }),
    fetchLookbooks({ start: bounds.start, end: bounds.end })
  ]);
  const replIds = new Set(replacements.map(r => r.originalScheduleId));
  const hydrated = hydrateSchedules(schedAll, maps);
  const hydratedToday = hydrateSchedules(schedToday, maps);

  // Finalisasi status otomatis (malas, idempotent) untuk jadwal yang sudah lewat
  if (isAdmin() || isKoordinator()) {
    try { await finalizeOverdue(hydrated, maps.shiftsById, { leavesByUserDate: leaveKeys, replacedIds: replIds, attendanceMap: attById }); }
    catch (e) { console.warn('finalize:', e?.code); }
  }

  return { maps, bounds, schedAll, schedToday: hydratedToday, schedAllH: hydrated, attAll, attToday, attById, leaveKeys, replacements, leaves, tasks, lookbooks, today, replIds };
}

const attStatusOf = (s, attById, leaveKeys, replIds) => {
  if (!s.shift) return { status: '—', checkInStatus: null };
  return deriveStatus({
    dateKey: s.date, shift: s.shift, attendance: attById[s.id],
    leaveApproved: leaveKeys.has(`${s.musyrifUid}|${s.date}|${s.shiftId}`),
    isReplaced: replIds.has(s.id), isOriginal: true
  });
};

/* ---------------- DASHBOARD ADMIN & KOORDINATOR ---------------- */

async function renderOpsDashboard(root) {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' }, '')));
  renderPage({ title: 'Dashboard', subtitle: `Ringkasan operasional · ${fmtDateKey(todayKey())}`, content });

  const d = await loadOperationalData({ month: true });
  const users = d.maps.users;
  const active = users.filter(u => u.status === 'AKTIF' && u.role === 'musyrif').length;
  const pending = users.filter(u => u.status === 'MENUNGGU_AKTIVASI').length;
  const leavesWaiting = d.leaves.filter(l => l.status === 'MENUNGGU').length;

  const statuses = { hadir: 0, terlambat: 0, tidakHadir: 0, belumLengkap: 0 };
  const lookbookMissing = [];
  const lookSet = new Set(d.lookbooks.map(l => l.scheduleId));
  for (const s of d.schedToday) {
    if (!s.shift) continue;
    const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds);
    if (['SELESAI', 'BERLANGSUNG'].includes(st.status)) { st.checkInStatus === 'TERLAMBAT' ? statuses.terlambat++ : statuses.hadir++; }
    else if (st.status === 'TIDAK_HADIR') statuses.tidakHadir++;
    else if (st.status === 'ABSENSI_BELUM_LENGKAP') statuses.belumLengkap++;
    if (!lookSet.has(s.id) && st.ended) lookbookMissing.push(s);
  }
  const tasksPending = d.tasks.filter(t => t.status !== 'SELESAI' && t.status !== 'DILEWATI').length;

  content.innerHTML = '';
  content.appendChild(h('div', { class: 'stat-grid cols-4' },
    statCard('users', users.filter(u => u.role === 'musyrif').length, 'Total Musyrif'),
    statCard('user-check', active, 'Musyrif Aktif'),
    statCard('clock', pending, 'Menunggu Aktivasi', 'b-warning'),
    statCard('calendar', d.schedToday.length, 'Jadwal Hari Ini')
  ));
  content.appendChild(h('div', { class: 'stat-grid cols-4', style: { marginTop: '10px' } },
    statCard('check-circle', statuses.hadir, 'Hadir Tepat Waktu', 'b-success'),
    statCard('clock', statuses.terlambat, 'Terlambat', 'b-warning'),
    statCard('x-circle', statuses.tidakHadir, 'Tidak Hadir', 'b-danger'),
    statCard('alert-triangle', statuses.belumLengkap, 'Belum Lengkap', 'b-warning')
  ));
  content.appendChild(h('div', { class: 'stat-grid cols-4', style: { marginTop: '10px' } },
    statCard('file-text', leavesWaiting, 'Izin Menunggu', 'b-warning'),
    statCard('book', lookbookMissing.length, 'Lookbook Belum Diisi', 'b-info'),
    statCard('briefcase', tasksPending, 'Tugas Belum Selesai', 'b-info'),
    statCard('swap', d.schedToday.filter(s => s.actualUid && s.actualUid !== s.musyrifUid).length, 'Pengganti Hari Ini')
  ));

  // Grafik kehadiran bulan berjalan (data nyata; kosong → pesan)
  content.appendChild(h('div', { class: 'card', style: { marginTop: '16px' } },
    h('div', { class: 'card-title' }, h('span', { html: icon('bar-chart', 18) }), `Grafik Kehadiran — ${fmtDateKey(d.bounds.start, 'date')} s.d. ${fmtDateKey(d.bounds.end, 'date')}`),
    chartAttendanceMonth(d)
  ));

  // Daftar jadwal hari ini
  content.appendChild(h('div', { class: 'card', style: { marginTop: '14px' } },
    h('div', { class: 'card-title' }, h('span', { html: icon('calendar', 18) }), 'Jadwal Hari Ini',
      h('span', { class: 'tail' }, `${d.schedToday.length} slot`)),
    scheduleTodayList(d)
  ));
}

function chartAttendanceMonth(d) {
  const byDay = new Map();
  for (const s of d.schedAllH) {
    if (!s.shift) continue;
    const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds);
    const e = byDay.get(s.date) || { hadir: 0, takHadir: 0 };
    if (['SELESAI', 'BERLANGSUNG'].includes(st.status)) e.hadir++;
    else if (['TIDAK_HADIR', 'ABSENSI_BELUM_LENGKAP'].includes(st.status)) e.takHadir++;
    byDay.set(s.date, e);
  }
  const hasData = [...byDay.values()].some(v => v.hadir || v.takHadir);
  if (!hasData) {
    return h('div', { class: 'chart-empty' }, 'Data kehadiran bulan ini belum tersedia.\nGrafik akan terisi otomatis saat ada jadwal dan absensi nyata.');
  }
  const box = h('div', { class: 'chart-box' });
  loadScriptOnce('https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js').then(() => {
    const labels = [...byDay.keys()].sort();
    new window.Chart(box.appendChild(h('canvas')), {
      type: 'bar',
      data: {
        labels: labels.map(k => k.slice(8) + ' ' + fmtDateKey(k, 'day').split(' ')[1]),
        datasets: [
          { label: 'Hadir', data: labels.map(k => byDay.get(k).hadir), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--primary') },
          { label: 'Tidak Hadir / Belum Lengkap', data: labels.map(k => byDay.get(k).takHadir), backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--danger') }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--text-2') } } },
        scales: {
          x: { ticks: { color: getComputedStyle(document.documentElement).getPropertyValue('--text-3'), font: { size: 10 } }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { precision: 0, color: getComputedStyle(document.documentElement).getPropertyValue('--text-3') }, grid: { color: getComputedStyle(document.documentElement).getPropertyValue('--border') } }
        }
      }
    });
  }).catch(() => box.textContent = 'Grafik tidak dapat dimuat (CDN tidak terjangkau).');
  return box;
}

function scheduleTodayList(d) {
  if (!d.schedToday.length) {
    return emptyState({
      icon: 'calendar', title: 'Belum ada jadwal hari ini',
      desc: 'Belum ada jadwal diterbitkan untuk tanggal ini.',
      actionLabel: isAdmin() || isKoordinator() ? 'Buat Jadwal' : undefined,
      onAction: isAdmin() || isKoordinator() ? () => navigate('/schedules') : undefined
    });
  }
  const list = h('div', { class: 'list' });
  for (const s of d.schedToday) {
    const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds);
    const tone = { SELESAI: 'success', BERLANGSUNG: 'primary', TERJADWAL: 'neutral', TIDAK_HADIR: 'danger', ABSENSI_BELUM_LENGKAP: 'warning', IZIN: 'info', DIGANTIKAN: 'info' }[st.status] || 'neutral';
    const li = h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${s.location?.name || 'Lokasi'} · ${s.shift?.name || 'Shift'}`),
        h('div', { class: 'li-sub' }, `${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB · ${s.musyrif?.name || s.musyrifUid || '—'}${s.actualUid && s.actualUid !== s.musyrifUid ? ' → ' + (s.actualUser?.name || '') : ''}`)
      ),
      h('span', { class: 'li-badge' }, badge(st.status.replace(/_/g, ' '), tone))
    );
    li.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
    list.appendChild(li);
  }
  return list;
}

/* ---------------- DASHBOARD MUSYRIF ---------------- */

async function renderMusyrifDashboard(root) {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Dashboard', subtitle: `Assalamu'alaikum, ${state.profile?.name || ''}`, content });
  const uid = state.user.uid;
  const d = await loadOperationalData({ uid });

  const myTasks = d.tasks.filter(t => t.uid === uid);
  const tasksPending = myTasks.filter(t => t.status !== 'SELESAI' && t.status !== 'DILEWATI').length;
  const myLook = new Set(d.lookbooks.filter(l => l.uid === uid).map(l => l.scheduleId));
  const todaySched = d.schedToday;
  const upcoming = d.schedAllH
    .filter(s => s.date >= d.today && (s.musyrifUid === uid || s.actualUid === uid))
    .sort((a, b) => a.date.localeCompare(b.date));
  const attMine = d.attAll.filter(a => a.uid === uid || a.plannedUid === uid);
  const finalized = attMine.filter(a => a.status).length;

  // Pengingat Lookbook (Bab 22): jadwal saya yang sudah berakhir tanpa lookbook
  const { notifyOnce } = await import('../services/notify.js');
  const overdueNoLook = d.schedAllH
    .filter(s => (s.musyrifUid === uid || (s.actualUid && s.actualUid === uid)) && s.shift && !myLook.has(s.id))
    .filter(s => { const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds); return st.ended && !['IZIN', 'DIGANTIKAN', 'TIDAK_HADIR'].includes(st.status); })
    .slice(0, 5);
  for (const s of overdueNoLook) {
    await notifyOnce(uid, 'LOOKBOOK_REMINDER', 'Pengingat Lookbook',
      `Lookbook untuk jadwal ${fmtDateKey(s.date, 'short')} — ${s.shift?.name || ''} belum diisi.`, `/schedule?id=${s.id}`);
  }

  content.innerHTML = '';
  content.appendChild(h('div', { class: 'stat-grid cols-4' },
    statCard('calendar', todaySched.length, 'Jadwal Hari Ini'),
    statCard('check-circle', finalized, 'Riwayat Absensi (bulan ini)', 'b-success'),
    statCard('briefcase', tasksPending, 'Tugas Belum Selesai', 'b-warning'),
    statCard('book', d.lookbooks.filter(l => l.uid === uid).length, 'Lookbook Diisi', 'b-info')
  ));

  // Kartu jadwal berikutnya / hari ini
  const focus = todaySched[0] || upcoming[0];
  content.appendChild(h('div', { class: 'card', style: { marginTop: '14px' } },
    h('div', { class: 'card-title' }, h('span', { html: icon('calendar', 18) }), todaySched.length ? 'Jadwal Hari Ini' : 'Jadwal Berikutnya'),
    focus ? scheduleFocusCard(focus, d) : emptyState({ icon: 'calendar', title: 'Belum ada jadwal', desc: 'Anda belum memiliki jadwal yang akan datang. Jadwal disusun koordinator — pantau menu Jadwal dan lengkapi ketersediaan bulanan Anda.', actionLabel: 'Isi Ketersediaan', onAction: () => navigate('/my-availability') })
  ));

  content.appendChild(h('div', { class: 'grid-2' },
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('clock', 18) }), 'Tugas Tambahan Terbaru'),
      tasksPending === 0 && myTasks.length === 0
        ? emptyState({ icon: 'briefcase', title: 'Belum ada tugas tambahan', desc: 'Tugas tambahan MTs yang diberikan koordinator akan muncul di sini.' })
        : myTasks.slice(0, 4).map(t => h('div', { class: 'kv' },
            h('span', { class: 'k' }, `${t.title} · ${fmtDateKey(t.date, 'short')}`),
            h('span', { class: 'v' }, badge((t.status || '').replace(/_/g, ' '), t.status === 'SELESAI' ? 'success' : t.status === 'DALAM_PROSES' ? 'info' : 'warning'))
          ))
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('book', 18) }), 'Status Lookbook'),
      d.lookbooks.filter(l => l.uid === uid).length === 0
        ? emptyState({ icon: 'book', title: 'Belum ada lookbook', desc: 'Lookbook diisi setelah setiap shift berakhir, melalui detail jadwal.' })
        : d.lookbooks.filter(l => l.uid === uid).slice(0, 4).map(l => h('div', { class: 'kv' },
            h('span', { class: 'k' }, fmtDateKey(l.date, 'short')),
            h('span', { class: 'v' }, badge(l.hasIncident ? 'Ada Kejadian' : 'Nihil', l.hasIncident ? 'warning' : 'success'))
          ))
    )
  ));

  content.appendChild(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('list', 18) }), 'Seluruh Jadwal Anda (bulan ini)'),
    upcoming.length === 0
      ? emptyState({ icon: 'calendar', title: 'Belum ada jadwal bulan ini', desc: 'Koordinator menerbitkan jadwal berdasarkan ketersediaan musyrif.' })
      : h('div', { class: 'list' }, upcoming.slice(0, 8).map(s => schedRow(s, d)))
  ));
}

function schedRow(s, d) {
  const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds);
  const tone = { SELESAI: 'success', BERLANGSUNG: 'primary', TERJADWAL: 'neutral', TIDAK_HADIR: 'danger', ABSENSI_BELUM_LENGKAP: 'warning', IZIN: 'info', DIGANTIKAN: 'info' }[st.status] || 'neutral';
  const li = h('div', { class: 'list-item clickable' },
    h('div', { class: 'li-main' },
      h('div', { class: 'li-title' }, fmtDateKey(s.date, 'short') + ' — ' + (s.location?.name || 'Lokasi') + ' · ' + (s.shift?.name || 'Shift')),
      h('div', { class: 'li-sub' }, `${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB`)
    ),
    h('span', { class: 'li-badge' }, badge(st.status.replace(/_/g, ' '), tone))
  );
  li.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
  return li;
}

function scheduleFocusCard(s, d) {
  const st = attStatusOf(s, d.attById, d.leaveKeys, d.replIds);
  const started = st.status !== 'TERJADWAL';
  const btn = h('button', { class: 'btn btn-primary btn-block', style: { marginTop: '12px' } }, 'Buka Detail & Absensi');
  btn.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
  return h('div', {},
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tanggal'), h('span', { class: 'v' }, fmtDateKey(s.date))),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Lokasi'), h('span', { class: 'v' }, s.location?.name || '—')),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Shift'), h('span', { class: 'v' }, `${s.shift?.name || '—'} (${fmtHhmm(s.shift?.startTime)}–${fmtHhmm(s.shift?.endTime)} WIB)`)),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Status Absensi'), h('span', { class: 'v' }, badge(st.status.replace(/_/g, ' '), { SELESAI: 'success', BERLANGSUNG: 'primary', TERJADWAL: 'neutral', TIDAK_HADIR: 'danger', ABSENSI_BELUM_LENGKAP: 'warning', IZIN: 'info', DIGANTIKAN: 'info' }[st.status]))),
    btn
  );
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/dashboard': {
    roles: ['admin', 'koordinator', 'musyrif'],
    render: async () => {
      if (isMusyrif()) return renderMusyrifDashboard();
      return renderOpsDashboard();
    }
  }
});
