/* ============================================================
   views/master.js — Data Musyrif, Pengguna & Hak Akses, Lokasi,
   Shift + Template Checklist, Pengaturan Sistem, Pemerataan Tugas
   ============================================================ */

import { h, icon, toast, confirmDialog, openDialog, emptyState, badge, textField, selectField, textareaField, switchRow } from '../core/ui.js';
import { state, role, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps } from '../services/hydrate.js';
import { fetchUsers, setUserStatus, setUserRole, adminCreateUser, getUser } from '../services/people.js';
import {
  fetchLocations, createLocation, updateLocation, deleteLocationIfUnused,
  fetchShifts, createShift, updateShift, deleteShiftIfUnused,
  fetchTemplates, upsertTemplate,
  getSetupAssistantStatus, createStandardShift, createStandardLocation,
  STANDARD_SHIFTS, STANDARD_LOCATIONS
} from '../services/master.js';
import { saveSettings } from '../core/state.js';
import { fetchSchedules, fetchMonthAvailability } from '../services/scheduling.js';
import { workloadStats, workloadBalance } from '../core/engine.js';
import { monthBounds, monthKeyOf, fmtDateKey, fmtHhmm, shiftDurationMin, fmtDurMin, todayKey } from '../core/time.js';
import { ROLE_LABEL, USER_STATUS, REGIONS, REGION_LABEL, LOCATION_TYPES, LOCATION_TYPE_LABEL } from '../constants.js';
import { savePhoto, getPhotoSrc } from '../services/photos.js';
import { capturePhoto } from '../core/camera.js';

/* ================= DATA MUSYRIF ================= */

async function renderMusyrifData() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({
    title: 'Data Musyrif',
    subtitle: isAdmin() ? 'Kelola data dan status akun musyrif' : 'Data musyrif terdaftar',
    content
  });
  const maps = await fetchMaps();
  const musyrif = maps.users.filter(u => u.role === 'musyrif' || (isAdmin() && u.role === undefined));
  content.innerHTML = '';

  const addBtn = h('button', { class: 'btn btn-primary', html: icon('user-plus', 18) }, 'Tambah Musyrif');
  addBtn.addEventListener('click', () => openCreateUserDialog('musyrif'));
  content.appendChild(h('div', { class: 'flex-between mb-3' },
    h('span', { class: 'text-muted text-sm' }, `${musyrif.length} musyrif terdaftar`),
    isAdmin() ? addBtn : h('span', {})
  ));

  if (!musyrif.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({
      icon: 'users', title: 'Belum ada data musyrif',
      desc: 'Musyrif dapat mendaftar mandiri melalui halaman Registrasi, atau Anda dapat menambahkan langsung.',
      actionLabel: isAdmin() ? 'Tambah Musyrif' : undefined, onAction: isAdmin() ? () => openCreateUserDialog('musyrif') : undefined
    })));
    return;
  }

  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const u of musyrif) {
    list.appendChild(userRow(u));
  }
  card.appendChild(list);
  content.appendChild(card);
}

function userRow(u) {
  const statusTone = { AKTIF: 'success', MENUNGGU_AKTIVASI: 'warning', NONAKTIF: 'danger' }[u.status] || 'neutral';
  const li = h('div', { class: 'list-item' },
    h('div', { class: 'li-main' },
      h('div', { class: 'li-title' }, u.name || '(tanpa nama)'),
      h('div', { class: 'li-sub' }, `${u.email || ''}${u.phone ? ' · ' + u.phone : ''}`),
      h('div', { style: { marginTop: '6px' } },
        badge(ROLE_LABEL[u.role] || 'Tanpa Peran', u.role === 'admin' ? 'danger' : u.role === 'koordinator' ? 'info' : 'neutral'),
        ' ', badge({ AKTIF: 'Aktif', MENUNGGU_AKTIVASI: 'Menunggu Aktivasi', NONAKTIF: 'Nonaktif' }[u.status] || u.status, statusTone)
      )
    )
  );
  if (isAdmin()) {
    const actions = h('div', { class: 'flex', style: { gap: '6px', flex: 'none' } });
    const st = u.status;
    if (st === 'MENUNGGU_AKTIVASI') {
      const b = h('button', { class: 'btn btn-primary btn-sm' }, 'Aktifkan');
      b.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Aktivasi Akun', message: `Aktifkan akun ${u.name}? Musyrif akan menerima notifikasi.`, okLabel: 'Aktifkan' })) {
          try { await setUserStatus(u.id, 'AKTIF'); toast('Akun diaktifkan.', 'success'); refresh(); } catch (e) { toast(e.message, 'error'); }
        }
      });
      actions.appendChild(b);
    } else if (st === 'AKTIF') {
      const b = h('button', { class: 'btn btn-secondary btn-sm' }, 'Nonaktifkan');
      b.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Nonaktifkan Akun', message: `Nonaktifkan akun ${u.name}? Musyrif tidak dapat lagi menggunakan fitur operasional.`, okLabel: 'Nonaktifkan', danger: true })) {
          try { await setUserStatus(u.id, 'NONAKTIF'); toast('Akun dinonaktifkan.', 'success'); refresh(); } catch (e) { toast(e.message, 'error'); }
        }
      });
      actions.appendChild(b);
    }
    const roleBtn = h('button', { class: 'btn btn-ghost btn-sm', html: icon('shield', 16) });
    roleBtn.addEventListener('click', () => openRoleDialog(u));
    actions.appendChild(roleBtn);
    li.appendChild(actions);
  }
  return li;
}
function refresh() { window.location.hash = window.location.hash; }

function openRoleDialog(u) {
  const sel = selectField({ label: 'Peran', value: u.role, options: [
    { value: 'musyrif', label: 'Musyrif' }, { value: 'koordinator', label: 'Koordinator' }, { value: 'admin', label: 'Administrator' }
  ]});
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      try {
        await setUserRole(u.id, sel.input.value);
        toast('Peran diperbarui.', 'success'); dlg.close(); refresh();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan')
  );
  const dlg = openDialog({ title: 'Peran Pengguna', content: h('div', {}, h('p', { class: 'text-sm text-muted mb-3' }, `Ubah peran untuk ${u.name}. Perubahan berlaku saat pengguna login berikutnya.`), sel), footer: foot });
}

/* ================= TAMBAH AKUN (ADMIN) ================= */

export function openCreateUserDialog(defaultRole = 'musyrif') {
  const nameF = textField({ label: 'Nama Lengkap', required: true });
  const emailF = textField({ label: 'Email', type: 'email', required: true, help: 'Email belum pernah terdaftar di proyek Firebase ini.' });
  const pwF = textField({ label: 'Password Awal (min. 8 karakter)', type: 'password', required: true });
  const phoneF = textField({ label: 'Nomor HP', type: 'tel' });
  const roleF = selectField({ label: 'Peran', value: defaultRole, options: [
    { value: 'musyrif', label: 'Musyrif (langsung aktif)' },
    { value: 'koordinator', label: 'Koordinator' }
  ]});
  const err = h('div', { class: 'form-error', hidden: true });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', html: icon('plus', 16), onclick: async () => {
      err.hidden = true;
      if (!nameF.input.value.trim() || !emailF.input.value.trim() || pwF.input.value.length < 8) {
        err.textContent = 'Lengkapi nama, email, dan password (min. 8 karakter).'; err.hidden = false; return;
      }
      const btn = foot.querySelector('.btn-primary'); btn.disabled = true;
      try {
        await adminCreateUser({ name: nameF.input.value, email: emailF.input.value, password: pwF.input.value, phone: phoneF.input.value, role: roleF.input.value });
        toast('Akun dibuat dan langsung aktif.', 'success');
        dlg.close(); refresh();
      } catch (e) {
        err.textContent = e.code === 'auth/email-already-in-use' ? 'Email sudah terdaftar.' : (e.message || 'Gagal membuat akun.');
        err.hidden = false;
      }
      btn.disabled = false;
    } }, 'Buat Akun')
  );
  const dlg = openDialog({ title: 'Tambah Akun Pengguna', content: h('div', {}, err, nameF, emailF, pwF, phoneF, roleF), footer: foot });
}

/* ================= PENGGUNA & HAK AKSES (ADMIN) ================= */

async function renderUsers() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Pengguna & Hak Akses', subtitle: 'Kelola seluruh akun dan perannya', content });
  const users = await fetchUsers();
  content.innerHTML = '';

  const addBtn = h('button', { class: 'btn btn-primary', html: icon('user-plus', 18) }, 'Tambah Akun');
  addBtn.addEventListener('click', () => openCreateUserDialog('musyrif'));
  content.appendChild(h('div', { class: 'flex-between mb-3' },
    h('span', { class: 'text-muted text-sm' }, `${users.length} akun terdaftar`),
    addBtn
  ));

  if (!users.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'user-check', title: 'Belum ada pengguna', desc: 'Akun akan muncul setelah administrator dibuat atau musyrif mendaftar.' })));
    return;
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  users.forEach(u => list.appendChild(userRow(u)));
  card.appendChild(list);
  content.appendChild(card);
}

/* ================= LOKASI ================= */

async function renderLocations() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Lokasi Tugas', subtitle: 'Kelompok Timur (MTs) dan Selatan/Barat (MA & LBM)', content });
  const locations = await fetchLocations();
  content.innerHTML = '';

  const addBtn = h('button', { class: 'btn btn-primary', html: icon('plus', 18) }, 'Tambah Lokasi');
  addBtn.addEventListener('click', () => openLocationDialog());
  content.appendChild(h('div', { class: 'flex-between mb-3' }, h('span', { class: 'text-muted text-sm' }, `${locations.length} lokasi`), addBtn));

  if (!locations.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({
      icon: 'map-pin', title: 'Belum ada lokasi',
      desc: 'Tambahkan lokasi seperti Kompleks A/B/C (MTs), MA, dan LBM. Anda juga dapat membuat lokasi standar melalui Asisten Setup di Pengaturan Sistem.',
      actionLabel: 'Tambah Lokasi', onAction: () => openLocationDialog()
    })));
    return;
  }

  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const l of locations) {
    list.appendChild(h('div', { class: 'list-item' },
      h('span', { html: icon('map-pin', 19), style: { display: 'inline-flex', color: 'var(--text-3)' } }),
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, l.name),
        h('div', { class: 'li-sub' }, `${REGION_LABEL[l.region] || l.region} · ${LOCATION_TYPE_LABEL[l.type] || l.type}${l.description ? ' · ' + l.description : ''}`)
      ),
      l.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'success'),
      isAdmin() ? locActions(l) : null
    ));
  }
  card.appendChild(list);
  content.appendChild(card);
}

function locActions(l) {
  const wrap = h('div', { class: 'flex', style: { gap: '4px', flex: 'none' } });
  const edit = h('button', { class: 'btn btn-ghost btn-sm', html: icon('edit', 16) });
  edit.addEventListener('click', () => openLocationDialog(l));
  const toggle = h('button', { class: 'btn btn-ghost btn-sm', html: icon(l.active === false ? 'check' : 'x', 16) });
  toggle.addEventListener('click', async () => {
    try { await updateLocation(l.id, { active: l.active === false }); toast('Status lokasi diperbarui.', 'success'); refresh(); }
    catch (e) { toast(e.message, 'error'); }
  });
  const del = h('button', { class: 'btn btn-ghost btn-sm', style: { color: 'var(--danger)' }, html: icon('trash', 16) });
  del.addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Hapus Lokasi', message: `Hapus permanen "${l.name}"? Lokasi dengan riwayat jadwal tidak boleh dihapus.`, okLabel: 'Hapus', danger: true })) {
      try { await deleteLocationIfUnused(l.id); toast('Lokasi dihapus.', 'success'); refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
  });
  wrap.append(edit, toggle, del);
  return wrap;
}

function openLocationDialog(existing) {
  const nameF = textField({ label: 'Nama Lokasi', required: true, value: existing?.name || '' });
  const regionF = selectField({ label: 'Wilayah', required: true, value: existing?.region || '',
    options: [{ value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }] });
  const typeF = selectField({ label: 'Jenis', required: true, value: existing?.type || '',
    options: [{ value: LOCATION_TYPES.MTS, label: 'MTs (Kompleks A/B/C)' }, { value: LOCATION_TYPES.MA_LBM, label: 'MA & LBM' }] });
  const descF = textField({ label: 'Keterangan', value: existing?.description || '' });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      if (!nameF.input.value.trim() || !regionF.input.value || !typeF.input.value) { toast('Lengkapi nama, wilayah, dan jenis.', 'error'); return; }
      try {
        if (existing) await updateLocation(existing.id, { name: nameF.input.value.trim(), region: regionF.input.value, type: typeF.input.value, description: descF.input.value.trim() });
        else await createLocation({ name: nameF.input.value.trim(), region: regionF.input.value, type: typeF.input.value, description: descF.input.value.trim() });
        toast('Lokasi tersimpan.', 'success'); dlg.close(); refresh();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan')
  );
  const dlg = openDialog({ title: existing ? 'Ubah Lokasi' : 'Tambah Lokasi', content: h('div', {}, nameF, regionF, typeF, descF), footer: foot });
}

/* ================= SHIFT & TEMPLATE CHECKLIST ================= */

async function renderShifts() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Pengaturan Shift', subtitle: 'Jam kerja dan checklist wajib tiap shift', content });
  const [shifts, templates] = await Promise.all([fetchShifts(), fetchTemplates()]);
  content.innerHTML = '';

  const addBtn = h('button', { class: 'btn btn-primary', html: icon('plus', 18) }, 'Tambah Shift');
  addBtn.addEventListener('click', () => openShiftDialog());
  content.appendChild(h('div', { class: 'flex-between mb-3' }, h('span', { class: 'text-muted text-sm' }, `${shifts.length} shift`), addBtn));

  if (!shifts.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({
      icon: 'clock', title: 'Belum ada shift',
      desc: 'Buat shift seperti: MTs 13.00–17.00, MA/LBM 1 14.00–22.00, MA/LBM 2 22.00–06.00 beserta checklist-nya. Bisa juga lewat Asisten Setup.',
      actionLabel: 'Tambah Shift', onAction: () => openShiftDialog()
    })));
    return;
  }

  for (const s of shifts) {
    const tpl = templates.find(t => t.shiftId === s.id);
    const dur = s.startTime && s.endTime ? shiftDurationMin(s) : null;
    const card = h('div', { class: 'card' },
      h('div', { class: 'flex-between' },
        h('div', {},
          h('div', { style: { fontWeight: '700' } }, s.name),
          h('div', { class: 'text-muted text-sm mt-1' }, `${fmtHhmm(s.startTime)} – ${fmtHhmm(s.endTime)} WIB${s.overnight ? ' (masuk hari berikutnya)' : ''} · ${REGION_LABEL[s.region] || s.region}${dur ? ' · ' + fmtDurMin(dur) : ''}`)
        ),
        h('div', { class: 'flex', style: { gap: '4px' } },
          s.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'success'),
          shiftActions(s, tpl)
        )
      ),
      tpl ? h('div', { class: 'mt-3' },
        h('div', { class: 'text-sm', style: { fontWeight: '600' } }, `Checklist (${tpl.items.length} item)`),
        h('div', { class: 'text-muted text-sm mt-1' }, tpl.items.map(i => '• ' + i.label).join('  '))
      ) : h('div', { class: 'notice-card warn mt-3' }, h('span', { html: icon('alert-triangle', 16), style: { flex: 'none' } }), h('span', {}, 'Belum ada template checklist untuk shift ini.'))
    );
    content.appendChild(card);
  }
}

function shiftActions(s, tpl) {
  const wrap = h('div', { class: 'flex', style: { gap: '4px', flex: 'none' } });
  const edit = h('button', { class: 'btn btn-ghost btn-sm', html: icon('edit', 16), title: 'Ubah shift' });
  edit.addEventListener('click', () => openShiftDialog(s));
  const ck = h('button', { class: 'btn btn-ghost btn-sm', html: icon('clipboard', 16), title: 'Checklist' });
  ck.addEventListener('click', () => openTemplateDialog(s, tpl));
  const del = h('button', { class: 'btn btn-ghost btn-sm', style: { color: 'var(--danger)' }, html: icon('trash', 16) });
  del.addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Hapus Shift', message: `Hapus permanen "${s.name}"? Shift dengan riwayat jadwal tidak boleh dihapus.`, okLabel: 'Hapus', danger: true })) {
      try { await deleteShiftIfUnused(s.id); toast('Shift dihapus.', 'success'); refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
  });
  wrap.append(edit, ck, del);
  return wrap;
}

function openShiftDialog(existing) {
  const nameF = textField({ label: 'Nama Shift', required: true, value: existing?.name || '' });
  const regionF = selectField({ label: 'Wilayah', required: true, value: existing?.region || '',
    options: [{ value: REGIONS.TIMUR, label: REGION_LABEL.TIMUR }, { value: REGIONS.SELATAN_BARAT, label: REGION_LABEL.SELATAN_BARAT }] });
  const startF = textField({ label: 'Jam Mulai (WIB)', type: 'time', required: true, value: existing?.startTime || '' });
  const endF = textField({ label: 'Jam Selesai (WIB)', type: 'time', required: true, value: existing?.endTime || '', help: 'Untuk shift malam (mis. 22:00–06:00), jam selesai otomatis dihitung hari berikutnya.' });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      if (!nameF.input.value.trim() || !regionF.input.value || !startF.input.value || !endF.input.value) { toast('Lengkapi semua field.', 'error'); return; }
      try {
        const data = { name: nameF.input.value.trim(), region: regionF.input.value, startTime: startF.input.value, endTime: endF.input.value };
        if (existing) await updateShift(existing.id, data);
        else await createShift(data);
        toast('Shift tersimpan.', 'success'); dlg.close(); refresh();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan')
  );
  const dlg = openDialog({ title: existing ? 'Ubah Shift' : 'Tambah Shift', content: h('div', {}, nameF, regionF, startF, endF), footer: foot });
}

function openTemplateDialog(shift, tpl) {
  const rows = h('div', {});
  const items = tpl ? tpl.items.map(i => ({ label: i.label })) : [];
  function redraw() {
    rows.innerHTML = '';
    items.forEach((it, idx) => {
      const row = h('div', { class: 'flex mb-2' },
        h('input', { class: 'input', value: it.label, placeholder: `Item ${idx + 1}`, oninput: e => it.label = e.target.value, style: { flex: '1' } }),
        h('button', { class: 'btn btn-ghost btn-sm', html: icon('x', 16), onclick: () => { items.splice(idx, 1); redraw(); } })
      );
      rows.appendChild(row);
    });
  }
  redraw();
  const addBtn = h('button', { class: 'btn btn-secondary btn-sm btn-block mt-2', html: icon('plus', 16) }, ' Tambah Item');
  addBtn.addEventListener('click', () => { items.push({ label: '' }); redraw(); });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      const clean = items.map(i => i.label.trim()).filter(Boolean);
      if (!clean.length) { toast('Minimal satu item checklist.', 'error'); return; }
      try {
        await upsertTemplate({ id: tpl?.id || null, name: `Checklist ${shift.name}`, shiftId: shift.id, items: clean.map(label => ({ label })) });
        toast('Template checklist tersimpan.', 'success'); dlg.close(); refresh();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Simpan')
  );
  const dlg = openDialog({
    title: `Checklist — ${shift.name}`,
    content: h('div', {}, h('p', { class: 'text-sm text-muted mb-3' }, 'Setiap item yang diselesaikan musyrif wajib disertai foto bukti. Item dapat dilewati tanpa foto dan tetap terlihat oleh koordinator.'), rows, addBtn),
    footer: foot
  });
}

/* ================= KETERSEDIAAN (MATRIX) ================= */

async function renderAvailabilityMatrix() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Ketersediaan Musyrif', subtitle: 'Matriks ketersediaan bulanan per tanggal & shift', content });
  const [maps, avail, schedules] = await Promise.all([
    fetchMaps(),
    fetchMonthAvailability(monthKeyOf(todayKey())),
    fetchSchedules({ start: monthBounds(monthKeyOf(todayKey())).start, end: monthBounds(monthKeyOf(todayKey())).end })
  ]);
  content.innerHTML = '';
  const musyrif = maps.users.filter(u => u.role === 'musyrif');
  if (!musyrif.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'list', title: 'Belum ada musyrif', desc: 'Ketersediaan muncul setelah musyrif terdaftar dan mengisi formulir ketersediaan bulanan.' })));
    return;
  }
  const b = monthBounds(monthKeyOf(todayKey()));
  const table = h('table', { class: 'tbl' });
  const thead = h('thead', {}, h('tr', {}, h('th', {}, 'Musyrif'), h('th', { style: { textAlign: 'center' } }, 'Hari Mengisi'), h('th', {}, 'Rincian')));
  const tbody = h('tbody', {});
  for (const u of musyrif) {
    const av = avail.find(a => a.uid === u.id);
    const dates = av?.dates || {};
    const count = Object.keys(dates).length;
    const detail = Object.entries(dates).slice(0, 6).map(([k, v]) => `${k.slice(8)}: ${v.length} shift`).join(', ');
    tbody.appendChild(h('tr', {},
      h('td', {}, h('b', {}, u.name)),
      h('td', { class: 'mono', style: { textAlign: 'center' } }, String(count)),
      h('td', { class: 'text-muted text-sm' }, count ? detail + (count > 6 ? ' …' : '') : 'Belum mengisi')
    ));
  }
  table.append(thead, tbody);
  content.appendChild(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, `Periode ${fmtDateKey(b.start, 'date')} – ${fmtDateKey(b.end, 'date')}`),
    h('div', { class: 'table-wrap' }, table)
  ));
}

/* ================= PEMERATAAN TUGAS ================= */

async function renderWorkload() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Pemerataan Tugas', subtitle: 'Perbandingan beban shift antar musyrif (bulan berjalan)', content });
  const b = monthBounds(monthKeyOf(todayKey()));
  const [maps, schedules] = await Promise.all([
    fetchMaps(),
    fetchSchedules({ start: b.start, end: b.end })
  ]);
  const published = schedules.filter(s => s.status === 'DITERBITKAN');
  const musyrif = maps.users.filter(u => u.role === 'musyrif');
  content.innerHTML = '';
  if (!musyrif.length || !published.length) {
    content.appendChild(h('div', { class: 'card' }, emptyState({ icon: 'bar-chart', title: 'Belum ada data beban', desc: 'Pemerataan dihitung dari jadwal yang sudah DITERBITKAN. Buat dan terbitkan jadwal terlebih dahulu.', actionLabel: isAdmin() || isKoordinator() ? 'Buat Jadwal' : undefined, onAction: isAdmin() || isKoordinator() ? () => navigate('/schedules') : undefined })));
    return;
  }
  const stats = workloadStats(published, maps.shiftsById, musyrif.map(u => u.id));
  const bal = workloadBalance(stats);
  const card = h('div', { class: 'card' });
  card.appendChild(h('div', { class: 'stat-grid cols-4' },
    statMini('Total Shift', published.length),
    statMini('Rata-rata', bal.avgCount + ' shift'),
    statMini('Terbanyak', bal.maxCount + ' shift'),
    statMini('Selisih Max–Min', bal.spread + ' shift')
  ));
  const table = h('table', { class: 'tbl' });
  const tbody = h('tbody', {});
  const maxCount = bal.maxCount || 1;
  for (const u of musyrif) {
    const st = stats.get(u.id) || { count: 0, label: '0 menit' };
    tbody.appendChild(h('tr', {},
      h('td', {}, h('b', {}, u.name)),
      h('td', { class: 'mono' }, String(st.count)),
      h('td', {}, st.label),
      h('td', { style: { minWidth: '120px' } }, h('div', { class: 'progress' }, h('div', { class: 'fill', style: { width: Math.round((st.count / maxCount) * 100) + '%' } })))
    ));
  }
  table.append(h('thead', {}, h('tr', {}, h('th', {}, 'Musyrif'), h('th', {}, 'Shift'), h('th', {}, 'Total Jam'), h('th', {}, 'Proporsi'))), tbody);
  card.appendChild(h('div', { class: 'mt-3' }, h('div', { class: 'table-wrap' }, table)));
  card.appendChild(h('div', { class: 'help mt-2' }, 'Sistem hanya menampilkan rekomendasi pemerataan; keputusan penugasan tetap pada koordinator.'));
  content.appendChild(card);
}
function statMini(label, value) {
  return h('div', {}, h('div', { class: 'stat-val' }, value), h('div', { class: 'stat-label' }, label));
}

/* ================= PENGATURAN SISTEM ================= */

async function renderSettings() {
  const content = h('div', {}, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Pengaturan Sistem', subtitle: 'Konfigurasi lembaga, penyimpanan, dan kebijakan aplikasi', content });
  const s = state.settings;
  content.innerHTML = '';

  const instF = textField({ label: 'Nama Lembaga', value: s.institutionName || '', help: 'Tampil pada laporan PDF/Excel dan header aplikasi.' });
  const logoBtn = h('button', { class: 'btn btn-secondary', html: icon('camera', 16) }, ' Ambil Foto Logo');
  const logoPrev = h('img', { class: 'photo-thumb', style: { display: s.logoMeta ? '' : 'none' } });
  if (s.logoMeta) getPhotoSrc(s.logoMeta).then(src => { if (src) logoPrev.src = src; });
  logoBtn.addEventListener('click', async () => {
    const blob = await capturePhoto('Ambil logo lembaga (latar polos lebih baik).');
    if (!blob) return;
    const meta = await savePhoto(blob, { kind: 'LOGO' });
    await saveSettings({ logoMeta: meta }, state.user.uid);
    toast('Logo tersimpan.', 'success'); refresh();
  });

  const deadlineF = textField({ label: 'Batas Tanggal Pengajuan Ketersediaan', type: 'number', value: String(s.availabilityDeadlineDay || 25), min: 1, max: 28, help: 'Tanggal batas dalam sebulan (1–28). Setelah tanggal ini, pengisian ditandai terlambat.' });
  const workloadF = textField({ label: 'Peringatan Beban Maksimum per Pekan', type: 'number', value: String(s.workloadWarnPerWeek || 5), min: 1, max: 14 });

  const storageModeF = selectField({ label: 'Mode Penyimpanan Foto', value: s.storageMode || 'inline',
    options: [{ value: 'inline', label: 'Firestore inline (paket gratis, untuk uji coba)' }, { value: 'storage', label: 'Firebase Storage (butuh paket Blaze)' }],
    help: 'Mode inline menyimpan foto terkompresi sebagai dokumen Firestore (kuota 1 GiB). Mode Storage memerlukan paket Blaze dengan kuota gratis 5 GB. Metadata selalu dicatat untuk monitoring.' });
  const warnF = textField({ label: 'Ambang Peringatan Kapasitas (%)', type: 'number', value: String(s.storageWarnPercent || 80), min: 10, max: 99 });

  const lookbookF = selectField({ label: 'Kebijakan Akses Lookbook Musyrif', value: s.lookbookPolicy || 'pribadi',
    options: [{ value: 'pribadi', label: 'Hanya milik sendiri (default)' }, { value: 'semua', label: 'Dapat melihat lookbook musyrif lain' }] });
  const themeF = selectField({ label: 'Tema Default Aplikasi', value: s.defaultTheme || 'system',
    options: [{ value: 'light', label: 'Terang' }, { value: 'dark', label: 'Gelap' }, { value: 'system', label: 'Mengikuti Perangkat' }],
    help: 'Dipakai hanya bila pengguna belum menetapkan preferensi tema pribadinya.' });
  const notifSwitch = switchRow('Aktifkan notifikasi aplikasi', s.notificationsEnabled !== false, () => {});

  const saveBtn = h('button', { class: 'btn btn-primary', html: icon('check', 16) }, ' Simpan Pengaturan');
  saveBtn.addEventListener('click', async () => {
    try {
      await saveSettings({
        institutionName: instF.input.value.trim(),
        availabilityDeadlineDay: Math.min(28, Math.max(1, Number(deadlineF.input.value) || 25)),
        workloadWarnPerWeek: Math.max(1, Number(workloadF.input.value) || 5),
        storageMode: storageModeF.input.value,
        storageWarnPercent: Math.min(99, Math.max(10, Number(warnF.input.value) || 80)),
        lookbookPolicy: lookbookF.input.value,
        defaultTheme: themeF.input.value,
        notificationsEnabled: notifSwitch.querySelector('input').checked
      }, state.user.uid);
      toast('Pengaturan tersimpan.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  content.appendChild(h('div', { class: 'card card-pad-lg' },
    h('div', { class: 'card-title' }, h('span', { html: icon('settings', 18) }), 'Identitas Lembaga'),
    instF,
    h('div', { class: 'flex' }, logoPrev, logoBtn),
    saveBtn
  ));

  content.appendChild(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('calendar', 18) }), 'Ketersediaan & Beban'),
    deadlineF, workloadF
  ));

  content.appendChild(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('hard-drive', 18) }), 'Penyimpanan Foto'),
    storageModeF, warnF
  ));

  content.appendChild(h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('shield', 18) }), 'Kebijakan & Tampilan'),
    lookbookF, themeF, notifSwitch
  ));

  /* --- Asisten Setup Awal --- */
  const st = await getSetupAssistantStatus();
  const help = h('div', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', { html: icon('list', 18) }), 'Asisten Setup Awal'),
    h('p', { class: 'text-sm text-muted mb-3' }, 'Membuat konfigurasi standar sesuai kebijakan pondok. Setiap item dibuat HANYA saat tombol ditekan dan jika belum ada — aplikasi tidak pernah menanam data secara otomatis.'),
    h('div', { class: 'section-title' }, 'Shift Standar + Checklist'),
    h('div', { class: 'list' }, STANDARD_SHIFTS.map((sh, i) => {
      const exists = st.shiftNames.includes(sh.name);
      const b = h('button', { class: 'btn btn-secondary btn-sm', disabled: exists }, exists ? 'Sudah Ada' : 'Buat');
      b.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Buat Shift Standar', message: `Buat "${sh.name}" (${sh.startTime}–${sh.endTime} WIB) beserta template checklist ${sh.checklist.length} item?`, okLabel: 'Buat' })) {
          try { await createStandardShift(i); toast('Shift & checklist dibuat.', 'success'); refresh(); } catch (e) { toast(e.message, 'error'); }
        }
      });
      return h('div', { class: 'list-item' },
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, sh.name),
          h('div', { class: 'li-sub' }, `${sh.startTime}–${sh.endTime} WIB · checklist ${sh.checklist.length} item`)),
        b);
    })),
    h('div', { class: 'section-title' }, 'Lokasi Standar'),
    h('div', { class: 'list' }, STANDARD_LOCATIONS.map((lc, i) => {
      const exists = st.locationNames.includes(lc.name);
      const b = h('button', { class: 'btn btn-secondary btn-sm', disabled: exists }, exists ? 'Sudah Ada' : 'Buat');
      b.addEventListener('click', async () => {
        if (await confirmDialog({ title: 'Buat Lokasi Standar', message: `Buat lokasi "${lc.name}" (${REGION_LABEL[lc.region]})?`, okLabel: 'Buat' })) {
          try { await createStandardLocation(i); toast('Lokasi dibuat.', 'success'); refresh(); } catch (e) { toast(e.message, 'error'); }
        }
      });
      return h('div', { class: 'list-item' },
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, lc.name), h('div', { class: 'li-sub' }, REGION_LABEL[lc.region])),
        b);
    }))
  );
  content.appendChild(help);
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/musyrif': { roles: ['admin', 'koordinator'], render: renderMusyrifData },
  '/users': { roles: ['admin'], render: renderUsers },
  '/locations': { roles: ['admin'], render: renderLocations },
  '/shifts': { roles: ['admin'], render: renderShifts },
  '/availability': { roles: ['admin', 'koordinator'], render: renderAvailabilityMatrix },
  '/workload': { roles: ['admin', 'koordinator'], render: renderWorkload },
  '/settings': { roles: ['admin'], render: renderSettings }
});
