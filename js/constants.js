/* ============================================================
   ABSENSI MUSYRIF — Konstanta Domain Aplikasi
   ------------------------------------------------------------
   Konfigurasi Firebase (API key, project ID, dst.) berada di
   file terpisah: js/app-env.js — di sanalah satu-satunya
   tempat yang wajib Anda isi sebelum aplikasi dipakai.
   ============================================================ */

export const APP = {
  name: 'ABSENSI MUSYRIF',
  timezone: 'Asia/Jakarta', // tetap; spesifikasi zona waktu WIB
  version: '1.0.0',

  // Nilai awal pengaturan sistem; dapat diubah oleh Administrator
  // melalui menu Pengaturan Sistem (disimpan di system_settings/app).
  defaultSettings: {
    institutionName: '',                 // diisi admin melalui Pengaturan Sistem
    availabilityDeadlineDay: 25,         // batas tanggal pengajuan ketersediaan bulanan
    storageMode: 'inline',               // 'inline' (Firestore, gratis) | 'storage' (Firebase Storage, butuh Blaze)
    storageWarnPercent: 80,              // ambang peringatan kapasitas (%)
    lookbookPolicy: 'pribadi',           // 'pribadi' | 'semua' (akses musyrif ke lookbook milik musyrif lain)
    defaultTheme: 'system',              // 'light' | 'dark' | 'system'
    workloadWarnPerWeek: 5,              // peringatan beban shift per minggu
    notificationsEnabled: true
  }
};

/* ---------- Konstanta domain ---------- */

export const ROLES = { ADMIN: 'admin', KOORDINATOR: 'koordinator', MUSYRIF: 'musyrif' };

export const ROLE_LABEL = {
  admin: 'Administrator',
  koordinator: 'Koordinator',
  musyrif: 'Musyrif'
};

export const USER_STATUS = {
  MENUNGGU_AKTIVASI: 'MENUNGGU_AKTIVASI',
  AKTIF: 'AKTIF',
  NONAKTIF: 'NONAKTIF'
};

export const REGIONS = {
  TIMUR: 'TIMUR',            // MTs — Kompleks A, B, C
  SELATAN_BARAT: 'SELATAN_BARAT' // MA & LBM (satu kelompok operasional)
};

export const REGION_LABEL = {
  TIMUR: 'Timur — MTs',
  SELATAN_BARAT: 'Selatan/Barat — MA & LBM'
};

export const LOCATION_TYPES = { MTS: 'MTS', MA_LBM: 'MA_LBM' };
export const LOCATION_TYPE_LABEL = { MTS: 'MTs', MA_LBM: 'MA & LBM' };

export const SCHEDULE_STATUS = { DRAFT: 'DRAFT', DITERBITKAN: 'DITERBITKAN' };

export const ATT_STATUS = {
  TEPAT_WAKTU: 'TEPAT_WAKTU',
  TERLAMBAT: 'TERLAMBAT',
  TIDAK_HADIR: 'TIDAK_HADIR',
  ABSENSI_BELUM_LENGKAP: 'ABSENSI_BELUM_LENGKAP',
  IZIN: 'IZIN',
  DIGANTIKAN: 'DIGANTIKAN',
  SELESAI: 'SELESAI'
};

export const ATT_STATUS_LABEL = {
  TEPAT_WAKTU: 'Tepat Waktu',
  TERLAMBAT: 'Terlambat',
  TIDAK_HADIR: 'Tidak Hadir',
  ABSENSI_BELUM_LENGKAP: 'Absensi Belum Lengkap',
  IZIN: 'Izin',
  DIGANTIKAN: 'Digantikan',
  SELESAI: 'Selesai',
  BERLANGSUNG: 'Sedang Bertugas',
  TERJADWAL: 'Terjadwal'
};

// Warna badge status absensi
export const ATT_STATUS_TONE = {
  TEPAT_WAKTU: 'success', TERLAMBAT: 'warning', TIDAK_HADIR: 'danger',
  ABSENSI_BELUM_LENGKAP: 'warning', IZIN: 'info', DIGANTIKAN: 'info',
  SELESAI: 'success', BERLANGSUNG: 'primary', TERJADWAL: 'neutral'
};

export const CK_STATUS = { SELESAI: 'SELESAI', DILEWATI: 'DILEWATI', BELUM: 'BELUM' };
export const CK_STATUS_LABEL = { SELESAI: 'Selesai', DILEWATI: 'Dilewati', BELUM: 'Belum Diisi' };

export const TASK_STATUS = {
  BELUM_DIKERJAKAN: 'BELUM_DIKERJAKAN',
  DALAM_PROSES: 'DALAM_PROSES',
  SELESAI: 'SELESAI',
  DILEWATI: 'DILEWATI'
};
export const TASK_STATUS_LABEL = {
  BELUM_DIKERJAKAN: 'Belum Dikerjakan',
  DALAM_PROSES: 'Dalam Proses',
  SELESAI: 'Selesai',
  DILEWATI: 'Dilewati'
};

export const LOOKBOOK_LABEL = { SUDAH: 'Sudah Mengisi', BELUM: 'Belum Mengisi' };

export const INCIDENT_CATEGORIES = {
  PELANGGARAN_SANTRI: 'Pelanggaran Santri',
  KONDISI_KAMAR: 'Kondisi Kamar',
  SANTRI_SAKIT: 'Santri Sakit',
  FASILITAS: 'Fasilitas',
  LAIN_LAIN: 'Lain-lain'
};

export const LEAVE_STATUS = { MENUNGGU: 'MENUNGGU', DISETUJUI: 'DISETUJUI', DITOLAK: 'DITOLAK' };
export const LEAVE_STATUS_LABEL = { MENUNGGU: 'Menunggu', DISETUJUI: 'Disetujui', DITOLAK: 'Ditolak' };
export const LEAVE_STATUS_TONE = { MENUNGGU: 'warning', DISETUJUI: 'success', DITOLAK: 'danger' };

export const NOTIF_TYPES = {
  JADWAL_BARU: 'JADWAL_BARU',
  JADWAL_UBAH: 'JADWAL_UBAH',
  IZIN_SETUJUI: 'IZIN_SETUJUI',
  IZIN_TOLAK: 'IZIN_TOLAK',
  PENGGANTI: 'PENGGANTI',
  TUGAS_TAMBAHAN: 'TUGAS_TAMBAHAN',
  LOOKBOOK_REMINDER: 'LOOKBOOK_REMINDER',
  AKUN_AKTIF: 'AKUN_AKTIF',
  AKUN_NONAKTIF: 'AKUN_NONAKTIF',
  PERAN: 'PERAN'
};

export const AUDIT_ACTIONS_LABEL = {
  LOGIN: 'Login', LOGOUT: 'Logout', SETUP_ADMIN: 'Inisialisasi Administrator',
  CREATE: 'Tambah', UPDATE: 'Ubah', DELETE: 'Hapus', PUBLISH: 'Terbitkan Jadwal',
  CHECKIN: 'Check-in', CHECKOUT: 'Check-out', CORRECTION: 'Koreksi Absensi',
  APPROVE: 'Setujui', REJECT: 'Tolak', REPLACE: 'Tunjuk Pengganti',
  EXPORT: 'Unduh Laporan', ACTIVATE: 'Aktivasi Akun', DEACTIVATE: 'Nonaktifkan Akun',
  ROLE: 'Ubah Peran', FINALIZE: 'Finalisasi Status'
};
