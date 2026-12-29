/* ============================================================
   views/tasks.js — Tugas Tambahan MTs (Bab 12 spesifikasi)
   ============================================================ */

import { h, icon, toast, confirmDialog, openDialog, emptyState, badge, textField, textareaField, selectField } from '../core/ui.js';
import { state, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { registerRoutes, navigate } from '../core/router.js';
import { renderPage } from './shell.js';
import { fetchMaps } from '../services/hydrate.js';
import { createTask, fetchTasks, saveTaskItem, setTaskStatus, taskProgress } from '../services/tasks.js';
import { savePhoto, getPhotoSrc } from '../services/photos.js';
import { capturePhoto } from '../core/camera.js';
import { fmtDateKey, todayKey, monthBounds, fmtTs } from '../core/time.js';
import { TASK_STATUS, TASK_STATUS_LABEL } from '../constants.js';

const toneOf = st => ({ SELESAI: 'success', DALAM_PROSES: 'info', BELUM_DIKERJAKAN: 'warning', DILEWATI: 'neutral' }[st] || 'neutral');

/* ================= ADMIN/KOORDINATOR ================= */

async function renderTasksAdmin() {
  const content = h('div', {});
  renderPage({ title: 'Tugas Tambahan MTs', subtitle: 'Hanya berlaku kelompok Timur (MTs) — jumlah dapat berbeda per musyrif', content });

  const addBtn = h('button', { class: 'btn btn-primary', html: icon('plus', 17) }, ' Beri Tugas');
  addBtn.addEventListener('click', () => openTaskForm());
  content.appendChild(h('div', { class: 'flex-between mb-3' }, h('span', { class: 'text-muted text-sm' }, 'Tugas harian yang diberikan koordinator'), addBtn));

  const b = monthBounds(todayKey());
  const [maps, tasks] = await Promise.all([fetchMaps(), fetchTasks({ start: b.start, end: b.end })]);
  content.appendChild(taskList(tasks, maps, true));
}

function taskList(tasks, maps, manageMode) {
  if (!tasks.length) {
    return h('div', { class: 'card' }, emptyState({
      icon: 'briefcase', title: 'Belum ada tugas tambahan',
      desc: manageMode ? 'Beri tugas tambahan kepada musyrif MTs dengan checklist dan tanggal pelaksanaan.' : 'Tugas tambahan yang diberikan koordinator akan muncul di sini.',
      actionLabel: manageMode ? 'Beri Tugas' : undefined, onAction: manageMode ? () => openTaskForm() : undefined
    }));
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const t of tasks.sort((a, b) => b.date.localeCompare(a.date))) {
    const prog = taskProgress(t);
    const li = h('div', { class: 'list-item' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, `${t.title} — ${maps.usersById?.[t.uid]?.name || t.uid}`),
        h('div', { class: 'li-sub' }, `${fmtDateKey(t.date, 'short')} · ${prog.done}/${prog.total} item selesai${prog.skipped ? ` · ${prog.skipped} dilewati` : ''}${t.description ? ' · ' + t.description : ''}`)),
      badge(TASK_STATUS_LABEL[t.status] || t.status, toneOf(t.status)),
      manageMode ? h('button', { class: 'btn btn-ghost btn-sm', html: icon('eye', 15), onclick: () => openTaskDetail(t, maps) }) : null
    );
    list.appendChild(li);
  }
  card.appendChild(list);
  return card;
}

function openTaskForm() {
  const titleF = textField({ label: 'Nama Tugas', required: true });
  const descF = textareaField({ label: 'Deskripsi' });
  const dateF = textField({ label: 'Tanggal', type: 'date', required: true, value: todayKey() });
  const uidF = selectField({ label: 'Musyrif MTs', required: true });
  fetchMaps().then(({ users }) => {
    users.filter(u => u.role === 'musyrif' && u.status === 'AKTIF').forEach(u => uidF.input.appendChild(h('option', { value: u.id }, u.name)));
  });
  const ckRows = h('div', {});
  const items = [{ label: '' }];
  function redraw() {
    ckRows.innerHTML = '';
    items.forEach((it, i) => {
      ckRows.appendChild(h('div', { class: 'flex mb-2' },
        h('input', { class: 'input', placeholder: `Item checklist ${i + 1}`, style: { flex: '1' }, oninput: e => it.label = e.target.value }),
        h('button', { class: 'btn btn-ghost btn-sm', html: icon('x', 15), onclick: () => { items.splice(i, 1); redraw(); } })));
    });
  }
  redraw();
  const add = h('button', { class: 'btn btn-secondary btn-sm btn-block mt-2', html: icon('plus', 15) }, ' Tambah Item Checklist');
  add.addEventListener('click', () => { items.push({ label: '' }); redraw(); });

  const dlg = openDialog({
    title: 'Beri Tugas Tambahan (MTs)',
    content: h('div', {}, titleF, descF, h('div', { class: 'form-row cols-2' }, dateF, uidF), h('div', { class: 'section-title' }, 'Checklist'), ckRows, add),
    footer: h('div', { class: 'dialog-foot' },
      h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Batal'),
      h('button', { class: 'btn btn-primary', onclick: async () => {
        const clean = items.map(i => i.label.trim()).filter(Boolean);
        if (!titleF.input.value.trim() || !dateF.input.value || !uidF.input.value || !clean.length) {
          toast('Lengkapi nama, tanggal, musyrif, dan minimal satu item.', 'error'); return;
        }
        try {
          await createTask({ title: titleF.input.value.trim(), description: descF.input.value.trim(), dateKey: dateF.input.value, uid: uidF.input.value, checklist: clean });
          toast('Tugas dibuat dan musyrif dinotifikasi.', 'success');
          dlg.close(); renderTasksAdmin();
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Buat Tugas'))
  });
}

function openTaskDetail(t, maps) {
  const body = h('div', {});
  for (const item of t.checklist || []) {
    const r = t.itemResults?.[item.id];
    body.appendChild(h('div', { class: 'ck-item' },
      h('div', { class: 'ck-body' },
        h('div', { class: 'ck-label' }, item.label),
        h('div', { class: 'ck-meta' }, r ? `${TASK_STATUS_LABEL[r.status] || r.status} · ${fmtTs((r.at?.seconds || 0) * 1000)}` : 'Belum diisi'),
        r?.photo ? h('img', { class: 'photo-thumb', style: { marginTop: '8px' } }) : null),
      badge(TASK_STATUS_LABEL[r?.status] || 'Belum', toneOf(r?.status))
    ));
  }
  body.querySelectorAll('img.photo-thumb').forEach(img => {
    const key = img.parentElement.querySelector('.ck-label')?.textContent;
    const item = (t.checklist || []).find(x => x.label === key);
    const r = item ? t.itemResults?.[item.id] : null;
    if (r?.photo) getPhotoSrc(r.photo).then(src => { if (src) { img.src = src; img.addEventListener('click', () => photoViewer(src)); } });
  });
  const foot = h('div', { class: 'dialog-foot' },
    h('button', { class: 'btn btn-secondary', onclick: () => dlg.close() }, 'Tutup'),
    h('button', { class: 'btn btn-primary', onclick: async () => {
      await setTaskStatus(t.id, 'DILEWATI', 'Ditandai oleh koordinator');
      toast('Tugas ditandai dilewati.', 'success'); dlg.close(); renderTasksAdmin();
    } }, 'Tandai Dilewati')
  );
  const dlg = openDialog({ title: t.title, content: h('div', {},
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Musyrif'), h('span', { class: 'v' }, maps.usersById?.[t.uid]?.name || t.uid)),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tanggal'), h('span', { class: 'v' }, fmtDateKey(t.date))),
    t.description ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Deskripsi'), h('span', { class: 'v' }, t.description)) : null,
    h('div', { class: 'section-title' }, 'Checklist'), body), footer: foot });
}

/* ================= MUSYRIF ================= */

async function renderMyTasks() {
  const content = h('div', {});
  renderPage({ title: 'Tugas Tambahan Saya', subtitle: 'Tugas tambahan MTs yang ditugaskan kepada Anda', content });
  const uid = state.user.uid;
  const b = monthBounds(todayKey());
  const [maps, tasks] = await Promise.all([fetchMaps(), fetchTasks({ uid, start: b.start, end: b.end })]);
  content.innerHTML = '';
  const mine = tasks.filter(t => t.uid === uid);
  content.appendChild(taskListMine(mine));
}

function taskListMine(tasks) {
  if (!tasks.length) {
    return h('div', { class: 'card' }, emptyState({ icon: 'briefcase', title: 'Belum ada tugas tambahan', desc: 'Tugas tambahan dari koordinator akan muncul di sini beserta checklist-nya.' }));
  }
  const card = h('div', { class: 'card' });
  const list = h('div', { class: 'list' });
  for (const t of tasks.sort((a, b) => b.date.localeCompare(a.date))) {
    const prog = taskProgress(t);
    const li = h('div', { class: 'list-item clickable' },
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, t.title),
        h('div', { class: 'li-sub' }, `${fmtDateKey(t.date, 'short')} · ${prog.done}/${prog.total} selesai`)),
      badge(TASK_STATUS_LABEL[t.status] || t.status, toneOf(t.status))
    );
    li.addEventListener('click', () => openMyTaskDetail(t));
    list.appendChild(li);
  }
  card.appendChild(list);
  return card;
}

function openMyTaskDetail(t) {
  const body = h('div', {});
  for (const item of t.checklist || []) {
    const r = t.itemResults?.[item.id];
    const row = h('div', { class: 'ck-item' },
      h('div', { class: 'ck-body' },
        h('div', { class: 'ck-label' }, item.label),
        h('div', { class: 'ck-meta' }, r ? `${TASK_STATUS_LABEL[r.status]} · ${fmtTs((r.at?.seconds || 0) * 1000)}` : 'Belum diisi'),
        h('div', { class: 'ck-actions' },
          r?.photo ? h('img', { class: 'photo-thumb', style: { width: '56px', height: '56px' } }) : null,
          r?.status !== 'SELESAI' ? h('button', { class: 'btn btn-primary btn-sm', html: icon('camera', 15) }, ' Selesai + Foto') : null,
          r?.status !== 'DILEWATI' ? h('button', { class: 'btn btn-secondary btn-sm' }, 'Lewati') : null)),
      badge(TASK_STATUS_LABEL[r?.status] || 'Belum', toneOf(r?.status))
    );
    if (r?.photo) getPhotoSrc(r.photo).then(src => { const img = row.querySelector('img'); if (img && src) { img.src = src; img.addEventListener('click', () => photoViewer(src)); } });
    const [doneBtn, skipBtn] = row.querySelectorAll('.ck-actions .btn');
    if (doneBtn) doneBtn.addEventListener('click', async () => {
      const blob = await capturePhoto('Foto bukti penyelesaian tugas.');
      if (!blob) return;
      try { await saveTaskItem(t.id, item.id, 'SELESAI', blob); toast('Item tersimpan.', 'success'); dlg.close(); openMyTaskDetail(await (await import('../services/tasks.js')).getTask(t.id)); }
      catch (e) { toast(e.message, 'error'); }
    });
    if (skipBtn) skipBtn.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Lewati Item', message: `Tandai "${item.label}" dilewati?`, okLabel: 'Lewati', danger: true })) {
        try { await saveTaskItem(t.id, item.id, 'DILEWATI', null); toast('Item dilewati.', 'success'); dlg.close(); openMyTaskDetail(await (await import('../services/tasks.js')).getTask(t.id)); }
        catch (e) { toast(e.message, 'error'); }
      }
    });
    body.appendChild(row);
  }
  const dlg = openDialog({ title: t.title, content: h('div', {},
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tanggal'), h('span', { class: 'v' }, fmtDateKey(t.date))),
    t.description ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Deskripsi'), h('span', { class: 'v' }, t.description)) : null,
    h('p', { class: 'text-sm text-muted mb-2' }, 'Setiap item yang selesai wajib disertai foto bukti.'),
    body) });
}

/* ---------------- Registrasi rute ---------------- */

registerRoutes({
  '/tasks': { roles: ['admin', 'koordinator'], render: renderTasksAdmin },
  '/my-tasks': { roles: ['musyrif'], render: renderMyTasks }
});
