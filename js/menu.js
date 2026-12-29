/* ============================================================
   menu.js — Struktur menu per peran (Bab 23 spesifikasi)
   ============================================================ */

export const MENUS = {
  admin: [
    { id: 'dashboard', label: 'Dashboard', icon: 'home', path: '/dashboard' },
    { id: 'musyrif', label: 'Data Musyrif', icon: 'users', path: '/musyrif' },
    { id: 'users', label: 'Pengguna & Hak Akses', icon: 'user-check', path: '/users' },
    { id: 'locations', label: 'Lokasi Tugas', icon: 'map-pin', path: '/locations' },
    { id: 'shifts', label: 'Pengaturan Shift', icon: 'clock', path: '/shifts' },
    { id: 'schedules', label: 'Jadwal', icon: 'calendar', path: '/schedules' },
    { id: 'availability', label: 'Ketersediaan', icon: 'list', path: '/availability' },
    { id: 'attendance', label: 'Absensi', icon: 'check-circle', path: '/attendance' },
    { id: 'checklists', label: 'Checklist', icon: 'clipboard', path: '/checklists' },
    { id: 'tasks', label: 'Tugas Tambahan', icon: 'briefcase', path: '/tasks' },
    { id: 'lookbooks', label: 'Lookbook', icon: 'book', path: '/lookbooks' },
    { id: 'incidents', label: 'Laporan Kejadian', icon: 'alert-triangle', path: '/incidents' },
    { id: 'leaves', label: 'Izin', icon: 'file-text', path: '/leaves', badge: 'leaves' },
    { id: 'replacements', label: 'Penggantian Jadwal', icon: 'swap', path: '/replacements' },
    { id: 'reports', label: 'Laporan', icon: 'download', path: '/reports' },
    { id: 'storage', label: 'Penyimpanan', icon: 'hard-drive', path: '/storage' },
    { id: 'audit', label: 'Audit Log', icon: 'shield', path: '/audit' },
    { id: 'settings', label: 'Pengaturan Sistem', icon: 'settings', path: '/settings' }
  ],
  koordinator: [
    { id: 'dashboard', label: 'Dashboard', icon: 'home', path: '/dashboard' },
    { id: 'musyrif', label: 'Data Musyrif', icon: 'users', path: '/musyrif' },
    { id: 'availability', label: 'Ketersediaan', icon: 'list', path: '/availability' },
    { id: 'schedules', label: 'Jadwal', icon: 'calendar', path: '/schedules' },
    { id: 'attendance', label: 'Absensi', icon: 'check-circle', path: '/attendance' },
    { id: 'checklists', label: 'Checklist', icon: 'clipboard', path: '/checklists' },
    { id: 'tasks', label: 'Tugas Tambahan MTs', icon: 'briefcase', path: '/tasks' },
    { id: 'lookbooks', label: 'Lookbook', icon: 'book', path: '/lookbooks' },
    { id: 'incidents', label: 'Laporan Kejadian', icon: 'alert-triangle', path: '/incidents' },
    { id: 'leaves', label: 'Izin', icon: 'file-text', path: '/leaves', badge: 'leaves' },
    { id: 'replacements', label: 'Penggantian', icon: 'swap', path: '/replacements' },
    { id: 'workload', label: 'Pemerataan Tugas', icon: 'bar-chart', path: '/workload' },
    { id: 'reports', label: 'Laporan', icon: 'download', path: '/reports' }
  ],
  musyrif: [
    { id: 'dashboard', label: 'Dashboard', icon: 'home', path: '/dashboard' },
    { id: 'my-schedule', label: 'Jadwal', icon: 'calendar', path: '/my-schedule' },
    { id: 'my-availability', label: 'Ketersediaan Bulanan', icon: 'list', path: '/my-availability' },
    { id: 'my-attendance', label: 'Absensi', icon: 'check-circle', path: '/my-attendance' },
    { id: 'my-checklists', label: 'Checklist', icon: 'clipboard', path: '/my-checklists' },
    { id: 'my-tasks', label: 'Tugas Tambahan', icon: 'briefcase', path: '/my-tasks' },
    { id: 'my-lookbooks', label: 'Lookbook Saya', icon: 'book', path: '/my-lookbooks' },
    { id: 'my-reports', label: 'Laporan Saya', icon: 'file-text', path: '/my-reports' },
    { id: 'leaves', label: 'Pengajuan Izin', icon: 'send', path: '/leaves' },
    { id: 'notifications', label: 'Notifikasi', icon: 'bell', path: '/notifications', badge: 'unread' },
    { id: 'profile', label: 'Profil Saya', icon: 'user', path: '/profile' }
  ]
};

/* Bottom nav mobile: 4 item utama + tombol "Lainnya" (membuka sheet menu). */
export const BOTTOM_NAV = {
  admin: [
    { id: 'dashboard', label: 'Beranda', icon: 'home', path: '/dashboard' },
    { id: 'schedules', label: 'Jadwal', icon: 'calendar', path: '/schedules' },
    { id: 'attendance', label: 'Absensi', icon: 'check-circle', path: '/attendance' },
    { id: 'leaves', label: 'Izin', icon: 'file-text', path: '/leaves', badge: 'leaves' }
  ],
  koordinator: [
    { id: 'dashboard', label: 'Beranda', icon: 'home', path: '/dashboard' },
    { id: 'schedules', label: 'Jadwal', icon: 'calendar', path: '/schedules' },
    { id: 'attendance', label: 'Absensi', icon: 'check-circle', path: '/attendance' },
    { id: 'leaves', label: 'Izin', icon: 'file-text', path: '/leaves', badge: 'leaves' }
  ],
  musyrif: [
    { id: 'dashboard', label: 'Beranda', icon: 'home', path: '/dashboard' },
    { id: 'my-schedule', label: 'Jadwal', icon: 'calendar', path: '/my-schedule' },
    { id: 'my-attendance', label: 'Absensi', icon: 'check-circle', path: '/my-attendance' },
    { id: 'notifications', label: 'Notifikasi', icon: 'bell', path: '/notifications', badge: 'unread' }
  ]
};

/* Halaman khusus (tidak muncul di menu) */
export const EXTRA_ROUTES = {
  '/schedule': { anyRole: true },          // detail jadwal (hub operasional)
  '/notifications': { anyRole: true },
  '/profile': { anyRole: true },
  '/my-availability': { roles: ['musyrif'] },
  '/my-schedule': { roles: ['musyrif'] },
  '/my-attendance': { roles: ['musyrif'] },
  '/my-tasks': { roles: ['musyrif'] },
  '/my-lookbooks': { roles: ['musyrif'] },
  '/my-reports': { roles: ['musyrif'] },
  '/workload': { roles: ['admin', 'koordinator'] },
  '/storage': { roles: ['admin'] },
  '/audit': { roles: ['admin'] },
  '/settings': { roles: ['admin'] },
  '/users': { roles: ['admin'] }
};

export function menusFor(role) { return MENUS[role] || []; }

export function findMenuByPath(path, role) {
  const all = [...menusFor(role), ...(BOTTOM_NAV[role] || [])];
  return all.find(m => m.path === path) || null;
}
