/* ============================================================
   app-env.js — Konfigurasi Firebase (SATU-SATU file yang wajib
   Anda isi sebelum aplikasi dipakai)
   ------------------------------------------------------------
   Cara mendapatkan nilainya:
   Firebase Console → ikon roda gigi (Project settings) →
   General → Your apps → pilih aplikasi web → "SDK setup and
   configuration" → salin seluruh nilai config di bawah ini.
   ============================================================ */

export const firebaseConfig = {
  apiKey:            "ISI_API_KEY_ANDA",
  authDomain:        "ISI_PROJECT_ID.firebaseapp.com",
  projectId:         "ISI_PROJECT_ID",
  storageBucket:     "ISI_PROJECT_ID.appspot.com",
  messagingSenderId: "ISI_SENDER_ID",
  appId:             "ISI_APP_ID"
};

/* Kode setup administrator PERTAMA tidak ditulis di sini.
   Anda memasukkannya ke dokumen `system_settings/setup` di
   Firebase Console (lihat panduan, Langkah 5). */
