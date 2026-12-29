/* ============================================================
   views/journal.js — Lookbook & Laporan Kejadian (Bab 13-14)
   ============================================================ */

import { h, icon, toast, emptyState, badge, textField, selectField, photoViewer } from '../core/ui.js';
import { state, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps, hydrateSchedules } from '../services/hydrate.js';
import { fetchSchedules } from '../services/scheduling.js';
import { fetchLookbooks, fetchIncidents, getIncident, addIncidentFollowUp } from '../services/journal.js';
import { getPhotoSrc } from '../services/photos.js';
import { monthBounds, todayKey, fmtDateKey, fmtTs } from '../core/time.js';
import { INCIDENT_CATEGORIES } from '../constants.js';
import { openIncidentForm } from './scheduling.js';

/* ================= LOOKBOOK (ADMIN/KOORDINATOR) ================= */

async function renderLookbooks() {
  const content = h('div', {});
  renderPage({ title: 'Lookbook', subtitle: 'Kepatuhan pengisian lookbook setiap shift', content });
  const b = monthBounds(todayKey());
  const [maps, schedules, lookbooks] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: b.start, end: b.end }),
    fetchLookbooks({ start: b.start, end: b.end })
  ]);
  const scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN');
  content.innerHTML = '';
  if (!scheds.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'book', title: 'Belum ada lookbook', desc: 'Lookbook terhubung dengan jadwal. Buat dan terbitkan jadwal terlebih dahulu.' })));
    return;
  }
  const lookBySched = new Map(lookbooks.map(l => [l.scheduleId, l]));
  const card = h('div', { class: 'card' });
  const table = h('table', { class: 'tbl' });
  const tbody = h('tbody', {});
  let filled = 0;
  for (const s of scheds.sort((a, b2) => b2.date.localeCompare(a.date))) {
    const l = lookBySched.get(s.id);
    if (l) filled++;
    tbody.appendChild(h('tr', {},
      h('td', {}, fmtDateKey(s.date, 'short')),
      h('td', {}, `${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
      h('td', {}, s.musyrif?.name || '—'),
      h('td', {}, l ? badge(l.hasIncident ? 'Ada Kejadian' : 'Nihil', l.hasIncident ? 'warning' : 'success') : badge('Belum Mengisi', 'danger')),
      l ? h('td', { class: 'text-muted text-sm' }, fmtTs((l.createdAt?.seconds || 0) * 1000)) : h('td', {}, '—')
    ));
  }
  table.append(h('thead', {}, h('tr', {}, h('th', {}, 'Tanggal'), h('th', {}, 'Jadwal'), h('th', {}, 'Musyrif'), h('th', {}, 'Status'), h('th', {}, 'Waktu Isi'))), tbody);
  card.appendChild(h('div', { class: 'stat-grid cols-2 mb-3' },
    h('div', { class: 'stat-card' }, h('div', {}, h('div', { class: 'stat-val' }, String(filled)), h('div', { class: 'stat-label' }, 'Sudah Mengisi'))),
    h('div', { class: 'stat-card' }, h('div', {}, h('div', { class: 'stat-val' }, String(scheds.length - filled)), h('div', { class: 'stat-label' }, 'Belum Mengisi')))
  ));
  card.appendChild(h('div', { class: 'table-wrap' }, table));
  content.appendChild(card);
}

/* ================= LOOKBOOK SAYA (MUSYRIF) ================= */

async function renderMyLookbooks() {
  const content = h('div', {});
  renderPage({ title: 'Lookbook Saya', subtitle: 'Riwayat lookbook sesuai kebijakan akses', content });
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const [maps, schedules, myLookbooks] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: b.start, end: b.end, uid }),
    fetchLookbooks({ uid, start: b.start, end: b.end })
  ]);
  content.innerHTML = '';
  const scheds = hydrateSchedules(schedules, maps).filter(s => s.status === 'DITERBITKAN');
  const lookBySched = new Map(myLookbooks.map(l => [l.scheduleId, l]));
  if (!scheds.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'book', title: 'Belum ada lookbook', desc: 'Lookbook diisi melalui detail jadwal setelah shift berjalan atau berakhir.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const s of scheds.sort((a, b2) => b2.date.localeCompare(a.date))) {
    const l = lookBySched.get(s.id);
    list.appendChild(h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${fmtDateKey(s.date, 'short')} · ${s.location?.name || '—'} · ${s.shift?.name || '—'}`),
        h('div', { class: 'li-sub' }, l ? (l.hasIncident ? 'Ada kejadian — lihat detail jadwal' : (l.nihilNote ? 'Nihil: ' + l.nihilNote : 'Nihil kejadian')) : 'Belum mengisi')),
      l ? badge(l.hasIncident ? 'Ada Kejadian' : 'Nihil', l.hasIncident ? 'warning' : 'success') : badge('Belum', 'danger')
    ));
    list.lastChild.addEventListener('click', () => navigate(`/schedule?id=${s.id}`));
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ================= LAPORAN KEJADIAN (ADMIN/KOORDINATOR) ================= */

async function renderIncidents() {
  const content = h('div', {});
  renderPage({ title: 'Laporan Kejadian', subtitle: 'Seluruh laporan dari musyrif', content });
  const b = monthBounds(todayKey());
  const [maps, incidents] = await Promise.all([fetchMaps(), fetchIncidents({ start: b.start, end: b.end })]);
  content.innerHTML = '';
  content.appendChild(h('div', { class: 'flex-between mb-3' },
    h('span', { class: 'text-muted text-sm' }, `${incidents.length} laporan bulan ini`),
    (() => { const b = h('button', { class: 'btn btn-secondary btn-sm', html: icon('refresh', 15) }, ' Muat Ulang'); b.addEventListener('click', () => renderIncidents()); return b; })()
  ));
  if (!incidents.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'alert-triangle', title: 'Belum ada laporan kejadian', desc: 'Laporan kejadian dibuat musyrif melalui detail jadwal (Lookbook → Ada Kejadian) atau menu Lookbook.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const i of incidents) {
    const d = i.data || {};
    const subject = d.namaSantri || d.namaKamar || d.namaFasilitas || d.judul || '—';
    list.appendChild(h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${INCIDENT_CATEGORIES[i.category] || i.category} — ${subject}`),
        h('div', { class: 'li-sub' }, `${fmtDateKey(i.date, 'short')} · pelapor: ${maps.usersById?.[i.uid]?.name || i.uid}`)),
      i.followUp ? badge('Ada Tindak Lanjut', 'success') : badge('Perlu Tindak Lanjut', 'warning')
    ));
    list.lastChild.addEventListener('click', () => openIncidentDetail(i));
  }
  card.appendChild(list);
  content.appendChild(card);
}

async function openIncidentDetail(inc) {
  const fresh = await getIncident(inc.id);
  const d = fresh.data || {};
  const rows = h('div', {});
  const LABELS = { namaSantri: 'Nama Santri', kamar: 'Kamar', jenis: 'Jenis', kronologi: 'Kronologi', penanganan: 'Penanganan', deskripsi: 'Deskripsi', tindakan: 'Tindakan', keluhan: 'Keluhan', keterangan: 'Keterangan', namaKamar: 'Nama Kamar', namaFasilitas: 'Nama Fasilitas', lokasi: 'Lokasi', kerusakan: 'Kerusakan', judul: 'Judul' };
  for (const [k, v] of Object.entries(d)) {
    if (!v) continue;
    rows.appendChild(h('div', { class: 'kv' }, h('span', { class: 'k' }, LABELS[k] || k), h('span', { class: 'v' }, v)));
  }
  const photoGrid = h('div', { class: 'photo-grid mt-3' });
  for (const p of fresh.photos || []) {
    const img = h('img', { class: 'photo-thumb' });
    photoGrid.appendChild(img);
    getPhotoSrc(p).then(src => { if (src) { img.src = src; img.addEventListener('click', () => photoViewer(src)); } });
  }
  const fu = fresh.followUp;
  const fuBox = h('div', { class: 'audit-detail' }, fu ? `Tindak lanjut oleh ${fu.by}:\n${fu.note}` : 'Belum ada tindak lanjut.');
  const fuInput = textField({ label: fu ? 'Tambah Tindak Lanjut' : 'Tindak Lanjut', placeholder: 'Tulis tindak lanjut…' });
  const fuBtn = h('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
    if (!fuInput.input.value.trim()) { toast('Tulis tindak lanjut.', 'error'); return; }
    try { await addIncidentFollowUp(fresh.id, fuInput.input.value.trim()); toast('Tindak lanjut tersimpan.', 'success'); dlg.close(); renderIncidents(); }
    catch (e) { toast(e.message, 'error'); }
  } }, 'Simpan');
  const dlg = openDialog({ title: INCIDENT_CATEGORIES[fresh.category] || fresh.category, content: h('div', {},
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tanggal'), h('span', { class: 'v' }, fmtDateKey(fresh.date))),
    rows,
    (fresh.photos || []).length ? h('div', { class: 'section-title' }, 'Dokumentasi') : null,
    photoGrid,
    h('div', { class: 'section-title' }, 'Tindak Lanjut'), fuBox, h('div', { class: 'mt-3' }, fuInput), fuBtn) });
}

/* ================= LAPORAN SAYA (MUSYRIF) ================= */

async function renderMyReports() {
  const content = h('div', {});
  renderPage({ title: 'Laporan Saya', subtitle: 'Laporan kejadian milik Anda', content });
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const incidents = await fetchIncidents({ start: b.start, end: b.end, uid });
  content.innerHTML = '';
  if (!incidents.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({
      icon: 'file-text', title: 'Belum ada laporan kejadian',
      desc: 'Buat laporan melalui detail jadwal (Lookbook → Ada Kejadian).',
      actionLabel: 'Buat Laporan', onAction: () => openIncidentForm(null)
    })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const i of incidents) {
    const d = i.data || {};
    list.appendChild(h('div', { class: 'list-item' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${INCIDENT_CATEGORIES[i.category] || i.category} — ${d.namaSantri || d.namaKamar || d.namaFasilitas || d.judul || '—'}`),
        h('div', { class: 'li-sub' }, fmtDateKey(i.date, 'short') + (i.followUp ? ' · ada tindak lanjut' : ''))),
      i.followUp ? badge('Ditindaklanjuti', 'success') : badge('Menunggu', 'warning')
    ));
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/lookbooks': { roles: ['admin', 'koordinator'], render: renderLookbooks },
  '/my-lookbooks': { roles: ['musyrif'], render: renderMyLookbooks },
  '/incidents': { roles: ['admin', 'koordinator'], render: renderIncidents },
  '/my-reports': { roles: ['musyrif'], render: renderMyReports }
});
