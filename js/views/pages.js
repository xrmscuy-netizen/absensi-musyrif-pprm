/* ============================================================
   views/pages.js — Rute lintas-peran: Notifikasi, Profil, 404
   ============================================================ */

import { h, icon, emptyState } from '../core/ui.js';
import { registerRoutes, setNotFound, navigate } from '../core/router.js';
import { renderNotifications, renderProfile } from './shell.js';

registerRoutes({
  '/notifications': { anyRole: true, render: async () => renderNotifications() },
  '/profile': { anyRole: true, render: async () => renderProfile() }
});

setNotFound((root, { path }) => {
  root.innerHTML = '';
  root.appendChild(h('div', { style: { minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '24px' } },
    h('div', { class: 'card card-pad-lg', style: { maxWidth: '380px', textAlign: 'center' } },
      h('div', { style: { color: 'var(--text-3)', marginBottom: '10px' }, html: icon('search', 40) }),
      h('h2', { style: { fontWeight: '800' } }, 'Halaman Tidak Ditemukan'),
      h('p', { class: 'text-muted text-sm mt-2' }, `Alamat "${path}" tidak dikenal.`),
      h('button', { class: 'btn btn-primary mt-4', onclick: () => navigate('/dashboard') }, 'Ke Dashboard')
    )
  ));
});
