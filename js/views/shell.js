/* ============================================================
   views/shell.js — Kerangka aplikasi: appbar, sidebar (desktop),
   bottom nav (mobile), notifikasi, dan profil
   ============================================================ */

import { h, icon, toast, confirmDialog, emptyState, badge, photoViewer } from '../core/ui.js';
import { state, role, isAdmin, isKoordinator, isMusyrif } from '../core/state.js';
import { navigate, handleRoute } from '../core/router.js';
import { MENUS, BOTTOM_NAV, menusFor } from '../menu.js';
import { getStoredTheme, setStoredTheme } from '../core/theme.js';
import { fmtTs } from '../core/time.js';
import { markRead, markAllRead, fetchNotifications } from '../services/notify.js';
import { updateOwnProfile, updateMusyrifProfileFields } from '../services/people.js';
import { updatePassword, reauthenticateWithCredential, EmailAuthProvider, signOut } from '../core/firebase.js';
import { auth } from '../core/firebase.js';
import { authErrorText } from '../core/firebase.js';
import { ROLE_LABEL, USER_STATUS } from '../constants.js';
import { logAudit } from '../services/audit.js';
import { capturePhoto, compressFile } from '../core/camera.js';
import { savePhoto, getPhotoSrc } from '../services/photos.js';

let shellMounted = false;

/* ---------------- Kerangka utama ---------------- */

export function mountShell() {
  const root = document.getElementById('app');
  root.innerHTML = '';
  shellMounted = true;

  const r = role();
  const main = h('main', { class: 'app-main' });
  const sidebar = buildSidebar(r);
  const appbar = buildAppbar();
  const bottomnav = buildBottomNav(r);

  const layout = h('div', { class: 'app-layout' + (sidebar ? ' with-sidebar' : '') },
    appbar, sidebar, main, bottomnav
  );
  root.appendChild(layout);
  return main;
}

export function unmountShell() {
  document.getElementById('app').innerHTML = '';
  shellMounted = false;
}

function themeToggleBtn() {
  const btn = h('button', { class: 'icon-btn', 'aria-label': 'Ganti tema' });
  const paint = () => {
    const cur = document.documentElement.getAttribute('data-theme');
    btn.innerHTML = icon(cur === 'dark' ? 'sun' : 'moon', 20);
    btn.setAttribute('title', cur === 'dark' ? 'Mode Terang' : 'Mode Gelap');
  };
  paint();
  document.addEventListener('themechange', paint);
  btn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    setStoredTheme(cur === 'dark' ? 'light' : 'dark');
    toast(cur === 'dark' ? 'Mode terang diaktifkan.' : 'Mode gelap diaktifkan.', 'success', 1800);
  });
  return btn;
}

function buildAppbar() {
  const bell = h('button', { class: 'icon-btn', 'aria-label': 'Notifikasi', html: icon('bell', 20), onclick: () => navigate('/notifications') });
  const dot = h('span', { class: 'dot', hidden: true });
  bell.appendChild(dot);
  const paintDot = n => { dot.textContent = n > 50 ? '50+' : (n || ''); dot.hidden = !n; };
  paintDot(state.unreadCount);
  document.addEventListener('am-unread', e => paintDot(e.detail));

  const avatar = h('button', { class: 'avatar', 'aria-label': 'Menu pengguna' });
  paintAvatar(avatar);
  avatar.addEventListener('click', () => openUserMenu(avatar));

  const bar = h('header', { class: 'appbar' });
  if (window.innerWidth >= 1024) {
    bar.appendChild(h('div', { class: 'appbar-brand' },
      h('span', { class: 'brand-mark', html: icon('shield', 18) }),
      h('span', { style: { letterSpacing: '.04em' } }, 'ABSENSI MUSYRIF')
    ));
    bar.appendChild(h('div', { class: 'appbar-title', id: 'page-title' }));
  } else {
    bar.appendChild(h('div', { class: 'appbar-title', id: 'page-title' }));
    const actions = h('div', { class: 'appbar-actions' });
    actions.appendChild(bell); actions.appendChild(themeToggleBtn()); actions.appendChild(avatar);
    bar.appendChild(actions);
    return bar;
  }
  const actions = h('div', { class: 'appbar-actions' });
  actions.appendChild(bell); actions.appendChild(themeToggleBtn()); actions.appendChild(avatar);
  bar.appendChild(actions);
  return bar;
}

function paintAvatar(el) {
  el.innerHTML = '';
  const name = state.profile?.name || 'U';
  if (state.profile?.photoMeta) {
    getPhotoSrc(state.profile.photoMeta).then(src => {
      if (!src) return el.textContent = initials(name);
      el.innerHTML = '';
      el.appendChild(h('img', { src, alt: name }));
    }).catch(() => { el.textContent = initials(name); });
  } else el.textContent = initials(name);
}
const initials = n => n.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');

function openUserMenu(anchor) {
  const menu = h('div', {
    style: {
      position: 'fixed', top: '54px', right: '10px', zIndex: 130,
      background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px',
      boxShadow: 'var(--shadow-3)', minWidth: '220px', padding: '8px', overflow: 'hidden'
    }
  },
    h('div', { style: { padding: '8px 12px 10px', borderBottom: '1px solid var(--border)', marginBottom: '6px' } },
      h('div', { style: { fontWeight: '700', fontSize: '.9rem' } }, state.profile?.name || ''),
      h('div', { class: 'text-muted', style: { fontSize: '.74rem' } }, `${ROLE_LABEL[state.profile?.role] || ''} · ${state.profile?.email || ''}`)
    ),
    h('button', { class: 'nav-item', html: icon('user', 18), onclick: () => { close(); navigate('/profile'); } }, 'Profil Saya'),
    h('button', { class: 'nav-item', html: icon('bell', 18), onclick: () => { close(); navigate('/notifications'); } }, 'Notifikasi'),
    h('button', { class: 'nav-item', onclick: () => {
      close();
      const cur = document.documentElement.getAttribute('data-theme');
      setStoredTheme(cur === 'dark' ? 'light' : 'dark');
    } },
      h('span', { html: icon(document.documentElement.getAttribute('data-theme') === 'dark' ? 'sun' : 'moon', 18), style: { display: 'inline-flex', marginRight: '11px' } }),
      'Ganti Tema'
    ),
    h('div', { style: { height: '1px', background: 'var(--border)', margin: '6px 4px' } }),
    h('button', { class: 'nav-item', style: { color: 'var(--danger)' }, html: icon('logout', 18), onclick: async () => {
      close();
      if (await confirmDialog({ title: 'Keluar', message: 'Keluar dari aplikasi?', okLabel: 'Keluar', danger: true })) {
        await logAudit('LOGOUT', 'session', state.user.uid);
        await signOut(auth);
      }
    } }, 'Keluar')
  );
  function close() { menu.remove(); document.removeEventListener('click', outside, true); }
  function outside(e) { if (!menu.contains(e.target) && e.target !== anchor) close(); }
  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener('click', outside, true), 10);
}

function navButton(item, current) {
  const active = current === item.path;
  const b = h('button', { class: 'nav-item' + (active ? ' active' : '') },
    h('span', { html: icon(item.icon, 18), style: { display: 'inline-flex' } }),
    item.label
  );
  b.addEventListener('click', () => navigate(item.path));
  return b;
}

function buildSidebar(r) {
  if (window.innerWidth < 1024) return null;
  const cur = parsePath();
  const wrap = h('nav', { class: 'sidebar' });
  const items = menusFor(r);
  const core = items.slice(0, 3);
  const ops = items.slice(3, 8);
  const mon = items.slice(8, 12);
  const sys = items.slice(12);
  const sect = (label, list) => {
    if (!list.length) return;
    wrap.appendChild(h('div', { class: 'nav-section' }, label));
    list.forEach(it => {
      if (!it) return;
      const b = navButton(it, cur);
      if (it.badge === 'leaves') attachLeavesDot(b);
      wrap.appendChild(b);
    });
  };
  sect('Utama', core); sect('Operasional', ops); sect('Pemantauan', mon); sect('Lainnya', sys);
  return wrap;
}

function buildBottomNav(r) {
  const cur = parsePath();
  const bar = h('nav', { class: 'bottomnav' });
  for (const it of BOTTOM_NAV[r] || []) {
    const b = h('button', { class: cur === it.path ? 'active' : '' },
      h('span', { html: icon(it.icon, 20), style: { display: 'inline-flex' } }),
      h('span', {}, it.label)
    );
    b.addEventListener('click', () => navigate(it.path));
    if (it.badge === 'unread') {
      const dot = h('span', { class: 'dot', hidden: true });
      b.appendChild(dot);
      paintUnread(dot);
    }
    if (it.badge === 'leaves') attachLeavesDot(b);
    bar.appendChild(b);
  }
  const more = h('button', {},
    h('span', { html: icon('menu', 20), style: { display: 'inline-flex' } }),
    h('span', {}, 'Lainnya')
  );
  more.addEventListener('click', () => openMoreSheet());
  bar.appendChild(more);
  return bar;
}

function paintUnread(dot) {
  const paint = n => { dot.textContent = n > 50 ? '50+' : (n || ''); dot.hidden = !n; };
  paint(state.unreadCount);
  document.addEventListener('am-unread', e => paint(e.detail));
}

function attachLeavesDot(el) {
  // titik penanda bila ada izin menunggu (admin/koordinator)
  if (!(isAdmin() || isKoordinator())) return;
  import('../services/leave.js').then(async ({ fetchLeaves }) => {
    try {
      const rows = await fetchLeaves({ status: 'MENUNGGU' });
      const waiting = rows.filter(l => l.status === 'MENUNGGU');
      if (!waiting.length) return;
      const dot = h('span', { class: 'dot' }, String(waiting.length));
      el.appendChild(dot);
    } catch (e) { /* abaikan */ }
  });
}

function openMoreSheet() {
  const r = role();
  const items = menusFor(r).filter(it => !(BOTTOM_NAV[r] || []).some(b => b.path === it.path));
  const content = h('div', { class: 'list', style: { margin: '0 -8px' } },
    items.map(it => {
      const li = h('div', { class: 'list-item clickable' },
        h('span', { html: icon(it.icon, 19), style: { display: 'inline-flex', color: 'var(--text-2)' } }),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, it.label))
      );
      li.addEventListener('click', () => { dlg.close(); navigate(it.path); });
      return li;
    })
  );
  import('../core/ui.js').then(({ openDialog }) => {
    const dlg = openDialog({ title: 'Menu Lainnya', content });
  });
}

function parsePath() {
  const raw = location.hash.replace(/^#/, '') || '/';
  return raw.split('?')[0];
}

/** Render halaman ke dalam shell. */
export function renderPage({ title, content, subtitle = '' }) {
  const main = document.querySelector('.app-main');
  if (!main) return mountShell();
  main.innerHTML = '';
  document.getElementById('page-title').textContent = title;
  main.appendChild(h('div', { class: 'page-head' },
    h('div', {},
      h('h1', { class: 'page-title' }, title),
      subtitle ? h('div', { class: 'page-sub' }, subtitle) : null
    )
  ));
  main.appendChild(content);
  window.scrollTo({ top: 0 });
  return main;
}

/* ---------------- NOTIFIKASI ---------------- */

export async function renderNotifications(root) {
  const listEl = h('div', { class: 'card' }, h('div', { class: 'loading-block' }, h('div', { class: 'spinner' })));
  renderPage({ title: 'Notifikasi', content: h('div', {},
    h('div', { class: 'flex-between mb-3' },
      h('span', { class: 'text-muted text-sm' }, 'Pemberitahuan aplikasi untuk Anda.'),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { await markAllRead(); toast('Semua ditandai sudah dibaca.', 'success'); handleRoute(); } }, 'Tandai semua dibaca')
    ),
    listEl
  ) });

  const rows = await fetchNotifications();
  listEl.innerHTML = '';
  if (!rows.length) {
    listEl.appendChild(emptyState({ icon: 'bell', title: 'Belum ada notifikasi', desc: 'Notifikasi jadwal, izin, dan tugas akan muncul di sini.' }));
    return;
  }
  const TYPE_ICON = { JADWAL_BARU: 'calendar', JADWAL_UBAH: 'calendar', IZIN_SETUJUI: 'check-circle', IZIN_TOLAK: 'x-circle', PENGGANTI: 'swap', TUGAS_TAMBAHAN: 'briefcase', LOOKBOOK_REMINDER: 'book', AKUN_AKTIF: 'user-check', AKUN_NONAKTIF: 'alert-triangle', PERAN: 'shield' };
  for (const n of rows) {
    const li = h('div', { class: 'list-item clickable' + (n.read ? '' : ''), style: n.read ? { opacity: '.72' } : {} },
      h('span', { html: icon(TYPE_ICON[n.type] || 'info', 19), style: { display: 'inline-flex', color: 'var(--text-3)', flex: 'none' } }),
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, n.title || 'Notifikasi'),
        h('div', { class: 'li-sub' }, n.body || ''),
        h('div', { class: 'li-sub' }, fmtTs((n.createdAt?.seconds || 0) * 1000))
      ),
      n.read ? null : h('span', { class: 'badge b-primary' }, 'Baru')
    );
    li.addEventListener('click', async () => {
      try { await markRead(n.id); } catch (e) { /* abaikan */ }
      if (n.link) navigate(n.link); else handleRoute();
    });
    listEl.appendChild(li);
  }
}

/* ---------------- PROFIL ---------------- */

export async function renderProfile(root) {
  const p = state.profile;
  const themePref = getStoredTheme() || 'system';
  const nameF = textFieldWrap('Nama Lengkap', p.name);
  const phoneF = textFieldWrap('Nomor HP', p.phone || '', 'tel');
  const addrF = textFieldWrap('Alamat', p.address || '');

  const avatarBig = h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px' } });
  const avEl = h('div', { class: 'avatar', style: { width: '64px', height: '64px', fontSize: '1.4rem' } });
  paintAvatar(avEl); avEl.style.cursor = 'pointer';
  avatarBig.append(avEl, h('div', {},
    h('div', { style: { fontWeight: '700' } }, p.name),
    h('div', { class: 'text-muted text-sm' }, p.email),
    h('div', { style: { marginTop: '6px' } }, badge(ROLE_LABEL[p.role] || '—', p.role === 'admin' ? 'danger' : p.role === 'koordinator' ? 'info' : 'neutral'),
      ' ', badge(statusLabel(p.status), statusTone(p.status)))
  ));
  const camBtn = h('button', { class: 'btn btn-secondary btn-sm', style: { marginTop: '8px' }, html: icon('camera', 16) }, ' Ubah Foto');
  camBtn.addEventListener('click', async () => {
    const blob = await capturePhoto('Ambil foto profil (hadap depan).');
    if (!blob) return;
    const meta = await savePhoto(blob, { kind: 'AVATAR' });
    await updateOwnProfile(state.user.uid, { photoMeta: meta });
    toast('Foto profil diperbarui.', 'success'); handleRoute();
  });

  const themeCards = h('div', { class: 'radio-cards' });
  [['light', 'Terang', 'sun'], ['dark', 'Gelap', 'moon'], ['system', 'Sistem', 'settings']].forEach(([v, label, ic]) => {
    const c = h('div', { class: 'radio-card' + (themePref === v ? ' active' : ''), html: icon(ic, 20) }, label);
    c.addEventListener('click', () => { setStoredTheme(v); themeCards.querySelectorAll('.radio-card').forEach(x => x.classList.remove('active')); c.classList.add('active'); });
    themeCards.appendChild(c);
  });
  const themeNote = h('div', { class: 'help', style: { marginTop: '8px' } }, 'Pilihan tema bersifat pribadi dan tersimpan di perangkat ini. Tidak memengaruhi pengguna lain.');

  const saveBtn = h('button', { class: 'btn btn-primary' }, 'Simpan Perubahan');
  saveBtn.addEventListener('click', async () => {
    try {
      saveBtn.disabled = true;
      await updateOwnProfile(state.user.uid, { name: nameF.input.value, phone: phoneF.input.value, address: addrF.input.value });
      if (isMusyrif()) await updateMusyrifProfileFields(state.user.uid, { address: addrF.input.value });
      state.profile = { ...state.profile, name: nameF.input.value.trim(), phone: phoneF.input.value.trim(), address: addrF.input.value.trim() };
      toast('Profil tersimpan.', 'success');
    } catch (e) { toast(e.message, 'error'); }
    saveBtn.disabled = false;
  });

  // Ganti password
  const curPw = textFieldWrap('Password Saat Ini', '', 'password');
  const newPw = textFieldWrap('Password Baru (min. 8 karakter)', '', 'password');
  const pwBtn = h('button', { class: 'btn btn-secondary' }, 'Ganti Password');
  const pwMsg = h('div', {});
  pwBtn.addEventListener('click', async () => {
    pwMsg.innerHTML = '';
    if (newPw.input.value.length < 8) { toast('Password baru minimal 8 karakter.', 'error'); return; }
    try {
      pwBtn.disabled = true;
      const cred = EmailAuthProvider.credential(state.user.email, curPw.input.value);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, newPw.input.value);
      curPw.input.value = ''; newPw.input.value = '';
      toast('Password berhasil diganti.', 'success');
    } catch (e) {
      pwMsg.appendChild(h('div', { class: 'form-error' }, authErrorText(e.code)));
    }
    pwBtn.disabled = false;
  });

  const content = h('div', {},
    h('div', { class: 'card card-pad-lg' },
      avatarBig, h('div', { style: { marginTop: '10px' } }, camBtn),
      h('hr', { class: 'divider' }),
      h('div', { class: 'form-row cols-2' }, nameF, phoneF),
      addrF, saveBtn
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('moon', 18) }), 'Preferensi Tema'),
      themeCards, themeNote
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', { html: icon('lock', 18) }), 'Keamanan Akun'),
      curPw, newPw, pwBtn, pwMsg
    ),
    h('div', { class: 'card' },
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Email'), h('span', { class: 'v' }, p.email)),
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Peran'), h('span', { class: 'v' }, ROLE_LABEL[p.role] || '—')),
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Status Akun'), h('span', { class: 'v' }, statusLabel(p.status))),
      h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Terdaftar'), h('span', { class: 'v' }, fmtTs((p.createdAt?.seconds || 0) * 1000)))
    ),
    h('div', { style: { marginTop: '16px', textAlign: 'center' } },
      h('button', { class: 'btn btn-danger', onclick: async () => {
        if (await confirmDialog({ title: 'Keluar', message: 'Keluar dari aplikasi?', okLabel: 'Keluar', danger: true })) {
          await logAudit('LOGOUT', 'session', state.user.uid);
          await signOut(auth);
        }
      } }, 'Keluar dari Aplikasi')
    )
  );
  renderPage({ title: 'Profil Saya', content });
}
function statusLabel(s) { return { MENUNGGU_AKTIVASI: 'Menunggu Aktivasi', AKTIF: 'Aktif', NONAKTIF: 'Nonaktif' }[s] || s; }
function statusTone(s) { return { MENUNGGU_AKTIVASI: 'warning', AKTIF: 'success', NONAKTIF: 'danger' }[s] || 'neutral'; }

function textFieldWrap(label, value, type = 'text') {
  const f = h('div', { class: 'field' }, h('label', {}, label),
    h('input', { class: 'input', type, value: value || '' }));
  f.input = f.querySelector('input');
  return f;
}

/* ---------------- WAITING (menunggu aktivasi) ---------------- */

export function renderWaiting(root) {
  const p = state.profile;
  const el = h('div', { class: 'auth-wrap' },
    h('div', { class: 'auth-card', style: { textAlign: 'center' } },
      h('div', { style: { display: 'grid', placeItems: 'center', marginBottom: '12px', color: 'var(--warning)' }, html: icon('clock', 42) }),
      h('div', { class: 'auth-title' }, 'Menunggu Aktivasi'),
      h('div', { class: 'auth-sub' }, `Akun Anda sudah terdaftar sebagai musyrif. Administrator akan mengaktifkan akun "${p?.name || ''}" sebelum fitur operasional dapat digunakan.`),
      h('div', { class: 'notice-card warn', style: { textAlign: 'left' } },
        h('span', { html: icon('info', 18), style: { flex: 'none' } }),
        h('span', {}, 'Anda tetap dapat melengkapi profil, mengatur tema, dan melihat notifikasi.')
      ),
      state.setupPending ? h('div', { class: 'notice-card ok', style: { textAlign: 'left', marginTop: '12px' } },
        h('span', { html: icon('shield', 18), style: { flex: 'none' } }),
        h('span', {}, 'Administrator pertama belum dibuat. Jika akun ini adalah akun admin Anda, buka halaman setup untuk memasukkan kode rahasia.')
      ) : null,
      h('div', { class: 'flex', style: { justifyContent: 'center', gap: '10px', marginTop: '18px', flexWrap: 'wrap' } },
        state.setupPending ? h('button', { class: 'btn btn-primary', onclick: () => navigate('/setup') }, 'Setup Administrator') : null,
        h('button', { class: 'btn btn-secondary', onclick: () => navigate('/profile') }, 'Lengkapi Profil'),
        h('button', { class: 'btn btn-ghost', onclick: async () => { await signOut(auth); } }, 'Keluar')
      )
    )
  );
  document.getElementById('app').innerHTML = '';
  document.getElementById('app').appendChild(el);
}
