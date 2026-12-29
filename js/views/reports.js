/* ============================================================
   views/reports.js — Laporan PDF/Excel, Monitoring Penyimpanan,
   dan Audit Log (Bab 17, 18, 20)
   ============================================================ */

import { h, icon, toast, emptyState, badge, textField, selectField, fmtBytes } from '../core/ui.js';
import { state, isAdmin, isKoordinator } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps } from '../services/hydrate.js';
import {
  REPORT_TYPES, buildDataset, gatherReportData, gatherChecklistDataset, exportExcel, exportPdf
} from '../services/reports.js';
import { storageUsage } from '../services/photos.js';
import { fetchAuditLogs } from '../services/audit.js';
import { todayKey, monthBounds, fmtDateKey, fmtTs, addDays } from '../core/time.js';
import { REGIONS, REGION_LABEL } from '../constants.js';
import { logAudit } from '../services/audit.js';

/* ================= LAPORAN ================= */

async function renderReports() {
  const content = h('div', {});
  renderPage({ title: 'Laporan', subtitle: 'Unduh rekap PDF dan Excel — seluruh data berasal dari database', content });

  const b = monthBounds(todayKey());
  const typeSel = selectField({ label: 'Jenis Laporan', required: true, options: REPORT_TYPES.map(t => ({ value: t.id, label: t.label })) });
  const startF = textField({ label: 'Dari Tanggal', type: 'date', value: b.start });
  const endF = textField({ label: 'Sampai Tanggal', type: 'date', value: b.end });
  const quick = h('div', { class: 'chip-row mb-3' });
  const mkQuick = (label, fn) => { const c = h('button', { class: 'chip' }, label); c.addEventListener('click', fn); quick.appendChild(c); };
  const today = todayKey();
  mkQuick('Hari Ini', () => { startF.input.value = today; endF.input.value = today; });
  mkQuick('Minggu Ini', () => { startF.input.value = addDays(today, -6); endF.input.value = today; });
  mkQuick('Bulan Ini', () => { const bb = monthBounds(today); startF.input.value = bb.start; endF.input.value = bb.end; });

  // Filter opsional
  const uidF = selectField({ label: 'Musyrif', options: [{ value: '', label: '— Semua —' }] });
  const locF = selectField({ label: 'Lokasi', options: [{ value: '', label: '— Semua —' }] });
  const shiftF = selectField({ label: 'Shift', options: [{ value: '', label: '— Semua —' }] });
  const regionF = selectField({ label: 'Wilayah', options: [{ value: '', label: '— Semua —' }, { value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }] });
  fetchMaps().then(({ users, locations, shifts }) => {
    users.filter(u => u.role === 'musyrif').forEach(u => uidF.input.appendChild(h('option', { value: u.id }, u.name)));
    locations.forEach(l => locF.input.appendChild(h('option', { value: l.id }, l.name)));
    shifts.forEach(s => shiftF.input.appendChild(h('option', { value: s.id }, s.name)));
  });

  const previewCard = h('div', { class: 'card mt-3' }, emptyState({ icon: 'download', title: 'Belum ada pratinjau', desc: 'Pilih jenis laporan dan periode, lalu tekan "Tampilkan Pratinjau".' }));

  const genBtn = h('button', { class: 'btn btn-secondary', html: icon('eye', 16) }, ' Tampilkan Pratinjau');
  genBtn.addEventListener('click', async () => {
    await drawPreview(previewCard, {
      type: typeSel.input.value, start: startF.input.value, end: endF.input.value,
      musyrifUid: uidF.input.value, locationId: locF.input.value, shiftId: shiftF.input.value, region: regionF.input.value
    });
  });
  const pdfBtn = h('button', { class: 'btn btn-primary', html: icon('download', 16) }, ' Unduh PDF');
  pdfBtn.addEventListener('click', () => exportCurrent('pdf'));
  const xlsBtn = h('button', { class: 'btn btn-secondary', html: icon('download', 16) }, ' Unduh Excel');
  xlsBtn.addEventListener('click', () => exportCurrent('excel'));

  let current = null;
  async function drawPreview(card, opts) {
    if (!opts.type) { toast('Pilih jenis laporan.', 'error'); return; }
    if (!opts.start || !opts.end || opts.start > opts.end) { toast('Rentang tanggal tidak valid.', 'error'); return; }
    card.innerHTML = ''; card.appendChild(h('div', { class: 'loading-block' }, h('div', { class: 'spinner' }), h('span', {}, 'Mengumpulkan data dari database…')));
    try {
      let dataset;
      if (opts.type === 'checklist') {
        const maps = await fetchMaps();
        dataset = await gatherChecklistDataset({ start: opts.start, end: opts.end }, opts, maps.shiftsById, maps.locationsById, maps.usersById);
      } else {
        const [ctx, maps] = await Promise.all([gatherReportData({ start: opts.start, end: opts.end }), fetchMaps()]);
        dataset = buildDataset(opts.type, ctx, opts, maps.shiftsById, maps.locationsById, maps.usersById);
      }
      if (!dataset) { card.innerHTML = ''; card.appendChild(emptyState({ icon: 'alert-triangle', title: 'Jenis laporan belum tersedia' })); return; }
      current = { dataset, opts };
      card.innerHTML = '';
      card.appendChild(h('div', { class: 'flex-between mb-3' },
        h('div', {}, h('div', { style: { fontWeight: '700' } }, dataset.title),
          h('div', { class: 'text-muted text-sm' }, `${fmtDateKey(opts.start, 'date')} – ${fmtDateKey(opts.end, 'date')} · ${dataset.rows.length} baris`)),
        h('div', { class: 'flex' }, pdfBtn, xlsBtn)));
      if (!dataset.rows.length) {
        card.appendChild(emptyState({ icon: 'list', title: 'Tidak ada data pada rentang ini', desc: 'Laporan hanya berisi data nyata dari database. Coba perluas rentang tanggal atau filter.' }));
        return;
      }
      const table = h('table', { class: 'tbl' });
      table.append(h('thead', {}, h('tr', {}, dataset.columns.map(c => h('th', {}, c)))),
        h('tbody', {}, dataset.rows.map(r => h('tr', {}, r.map(cell => h('td', {}, String(cell)))))));
      card.appendChild(h('div', { class: 'table-wrap' }, table));
    } catch (e) {
      card.innerHTML = '';
      card.appendChild(h('div', { class: 'notice-card warn' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, 'Gagal menyusun laporan: ' + (e.message || e.code))));
    }
  }

  async function exportCurrent(kind) {
    if (!current) { toast('Tampilkan pratinjau terlebih dahulu.', 'info'); return; }
    try {
      const meta = { start: current.opts.start, end: current.opts.end, institution: state.settings.institutionName || 'ABSENSI MUSYRIF' };
      if (kind === 'pdf') await exportPdf(current.dataset, meta); else await exportExcel(current.dataset, meta);
      await logAudit('EXPORT', 'report', current.opts.type, { start: meta.start, end: meta.end, format: kind });
      toast('Laporan diunduh.', 'success');
    } catch (e) {
      toast('Ekspor gagal: ' + (e.message || e.code), 'error');
    }
  }

  content.appendChild(h('div', { class: 'card card-pad-lg' },
    typeSel, quick,
    h('div', { class: 'form-row cols-2' }, startF, endF),
    h('div', { class: 'form-row cols-2' }, regionF, uidF),
    h('div', { class: 'form-row cols-2' }, locF, shiftF),
    h('div', { class: 'flex wrap' }, genBtn)
  ));
  content.appendChild(previewCard);
}

/* ================= MONITORING PENYIMPANAN ================= */

async function renderStorage() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Penyimpanan', subtitle: 'Monitoring penggunaan kapasitas foto & metadata', content });
  const usage = await storageUsage();
  const s = state.settings;
  const warnAt = Number(s.storageWarnPercent || 80);
  const pct = Math.round((usage.total / usage.capBytes) * 100);
  content.innerHTML = '';
  content.appendChild(h('div', { class: 'stat-grid cols-3' },
    h('div', { class: 'stat-card' }, h('div', {}, h('div', { class: 'stat-val' }, String(usage.count)), h('div', { class: 'stat-label' }, 'Total File (metadata)'))),
    h('div', { class: 'stat-card' }, h('div', {}, h('div', { class: 'stat-val' }, fmtBytes(usage.total)), h('div', { class: 'stat-label' }, 'Terpakai'))),
    h('div', { class: 'stat-card' }, h('div', {}, h('div', { class: 'stat-val' }, fmtBytes(usage.capBytes)), h('div', { class: 'stat-label' }, 'Kapasitas Kuota (paket)')))
  ));
  content.appendChild(h('div', { class: 'card mt-3' },
    h('div', { class: 'card-title' }, 'Kapasitas', h('span', { class: 'tail' }, pct + '%')),
    h('div', { class: 'progress' }, h('div', { class: 'fill ' + (pct >= warnAt ? 'warn' : ''), style: { width: Math.min(100, pct) + '%' } })),
    pct >= warnAt
      ? h('div', { class: 'notice-card warn mt-3' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, `Kapasitas telah melewati ambang peringatan (${warnAt}%). Pertimbangkan migrasi ke Firebase Storage atau pembersihan metadata lama.`))
      : h('div', { class: 'help mt-2' }, `Mode aktif: ${s.storageMode === 'storage' ? 'Firebase Storage' : 'Firestore inline'}. Ambang peringatan ${warnAt}%.`),
    h('div', { class: 'section-title' }, 'Rincian per Jenis Foto'),
    Object.keys(usage.byKind).length
      ? h('div', { class: 'list' }, Object.entries(usage.byKind).map(([kind, v]) => h('div', { class: 'list-item' },
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, kind), h('div', { class: 'li-sub' }, `${v.count} file`)),
          h('span', { class: 'li-badge' }, badge(fmtBytes(v.size), 'neutral')))))
      : emptyState({ icon: 'hard-drive', title: 'Belum ada foto tersimpan', desc: 'Metadata foto akan tercatat otomatis saat ada dokumentasi nyata (check-in, checklist, kejadian).' })
  ));
}

/* ================= AUDIT LOG ================= */

async function renderAudit() {
  const content = h('div', {});
  renderPage({ title: 'Audit Log', subtitle: 'Jejak aktivitas pengguna (200 terakhir)', content });
  const rows = await fetchAuditLogs({ max: 200 });
  content.innerHTML = '';
  if (!rows.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'shield', title: 'Belum ada aktivitas tercatat', desc: 'Audit log mencatat login, perubahan data, koreksi absensi, penerbitan jadwal, dan lainnya.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  const ACTION_TONE = { LOGIN: 'neutral', CREATE: 'success', UPDATE: 'info', DELETE: 'danger', PUBLISH: 'success', CHECKIN: 'success', CHECKOUT: 'info', CORRECTION: 'warning', APPROVE: 'success', REJECT: 'danger', REPLACE: 'info', EXPORT: 'neutral', ACTIVATE: 'success', DEACTIVATE: 'danger', ROLE: 'info', SETUP_ADMIN: 'primary', FINALIZE: 'neutral', LOGOUT: 'neutral' };
  for (const r of rows) {
    list.appendChild(h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${r.action} — ${r.targetType}${r.targetId ? ' #' + r.targetId.slice(0, 6) : ''}`),
        h('div', { class: 'li-sub' }, `${r.actorName || r.actorUid || 'sistem'} · ${fmtTs((r.at?.seconds || 0) * 1000)}`)),
      badge(r.action, ACTION_TONE[r.action] || 'neutral')
    ));
    const last = list.lastChild;
    last.addEventListener('click', () => {
      const dlg = openDialog({ title: 'Detail Audit', content: h('div', {},
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Aktor'), h('span', { class: 'v' }, `${r.actorName || ''} (${r.actorRole || ''})`)),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Target'), h('span', { class: 'v' }, `${r.targetType} ${r.targetId}`)),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Waktu'), h('span', { class: 'v' }, fmtTs((r.at?.seconds || 0) * 1000, true))),
        h('div', { class: 'section-title' }, 'Detail'), h('div', { class: 'audit-detail' }, r.detail || '—')) });
    });
  }
  card.appendChild(list);
  content.appendChild(card);
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/reports': { roles: ['admin', 'koordinator'], render: renderReports },
  '/storage': { roles: ['admin'], render: renderStorage },
  '/audit': { roles: ['admin'], render: renderAudit }
});
