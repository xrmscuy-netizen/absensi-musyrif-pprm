/* ============================================================
   core/router.js — Router hash SPA dengan guard peran
   ============================================================ */

import { state, role } from './state.js';
import { h, icon } from './ui.js';

const ROUTES = new Map(); // path → { render, roles, anyRole, public, title }
let notFoundHandler = null;
let currentEl = null;

export function registerRoutes(map) {
  for (const [path, cfg] of Object.entries(map)) ROUTES.set(path, cfg);
}
export function setNotFound(fn) { notFoundHandler = fn; }

export function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const params = {};
  new URLSearchParams(qs || '').forEach((v, k) => { params[k] = v; });
  return { path: path || '/', params };
}

export function navigate(path) {
  const target = '#' + path;
  if (location.hash === target) handleRoute();
  else location.hash = target;
}

export function currentRoute() { return parseHash().path; }

function matches(path) {
  if (ROUTES.has(path)) return { cfg: ROUTES.get(path), params: parseHash().params };
  // Pola '/x/:id'
  for (const [p, cfg] of ROUTES.entries()) {
    if (p.includes(':')) {
      const pp = p.split('/'), ap = path.split('/');
      if (pp.length === ap.length && pp.every((seg, i) => seg.startsWith(':') || seg === ap[i])) {
        const params = { ...parseHash().params };
        pp.forEach((seg, i) => { if (seg.startsWith(':')) params[seg.slice(1)] = ap[i]; });
        return { cfg, params };
      }
    }
  }
  return null;
}

export function handleRoute() {
  const { path, params } = parseHash();
  const root = document.getElementById('app');
  const m = matches(path);

  if (!m) {
    if (notFoundHandler) notFoundHandler(root, { path, params });
    return;
  }
  const { cfg } = m;

  // ---- Guard ----
  if (!cfg.public) {
    if (!state.ready) return; // menunggu boot (dijamin oleh app.js)
    if (!state.user) return navigate('/login');
    const prof = state.profile;
    if (!prof) return navigate('/login');
    if (prof.status === 'NONAKTIF') return navigate('/login');
    if (prof.status === 'MENUNGGU_AKTIVASI') {
      const allowed = ['/', '/waiting', '/profile', '/notifications', '/setup'];
      if (!allowed.includes(path)) {
        // Kandidat administrator pertama dibawa ke halaman kode rahasia;
        // musyrif biasa tetap ke halaman menunggu aktivasi.
        return navigate(state.setupPending ? '/setup' : '/waiting');
      }
    }
    if (!cfg.anyRole && cfg.roles && !cfg.roles.includes(role())) {
      return renderForbidden(root);
    }
  } else if (state.ready && state.user && state.profile && cfg.guestOnly) {
    // Sudah login → jangan tampilkan login/register lagi
    if (state.profile.status === 'MENUNGGU_AKTIVASI') return navigate('/waiting');
    return navigate('/dashboard');
  }

  currentEl?.remove();
  root.innerHTML = '';
  const pageRoot = h('div', {});
  // Indikator memuat segera agar tidak ada halaman kosong
  const loadHint = h('div', { class: 'loading-block' }, h('div', { class: 'spinner' }), h('span', {}, 'Memuat halaman…'));
  pageRoot.appendChild(loadHint);
  root.appendChild(pageRoot);
  cfg.render(pageRoot, m.params).then(() => { loadHint.remove(); }).catch(err => {
    loadHint.remove();
    console.error(err);
    pageRoot.innerHTML = '';
    pageRoot.appendChild(h('div', { class: 'notice-card warn', style: { margin: '20px' } },
      h('span', { html: icon('alert-triangle', 18) }),
      h('div', {}, 'Terjadi kesalahan memuat halaman: ' + (err?.message || err?.code || 'tidak diketahui'))
    ));
  });
}

function renderForbidden(root) {
  root.innerHTML = '';
  root.appendChild(h('div', { style: { padding: '60px 20px', textAlign: 'center' } },
    h('div', { html: icon('shield', 44), style: { color: 'var(--text-3)', marginBottom: '12px' } }),
    h('h2', { style: { fontWeight: '800' } }, 'Akses Ditolak'),
    h('p', { class: 'text-muted text-sm', style: { marginTop: '6px' } }, 'Anda tidak memiliki hak akses ke halaman ini.'),
    h('button', { class: 'btn btn-primary mt-4', onclick: () => navigate('/dashboard') }, 'Kembali ke Dashboard')
  ));
}

export function startRouter() {
  window.addEventListener('hashchange', handleRoute);
  handleRoute();
}
