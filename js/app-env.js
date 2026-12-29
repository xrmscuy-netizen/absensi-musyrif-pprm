/* ============================================================
   app-env.js — Konfigurasi Firebase (SATU-SATU file yang wajib
   Anda isi sebelum aplikasi dipakai)
   ------------------------------------------------------------
   Cara mendapatkan nilainya:
   Firebase Console → ikon roda gigi (Project settings) →
   General → Your apps → pilih aplikasi web → "SDK setup and
   configuration" → salin seluruh nilai config di bawah ini.
   ============================================================ */

<script type="module">
  // Import the functions you need from the SDKs you need
  import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
  // TODO: Add SDKs for Firebase products that you want to use
  // https://firebase.google.com/docs/web/setup#available-libraries

  // Your web app's Firebase configuration
  const firebaseConfig = {
    apiKey: "AIzaSyCXTqsa_dNxzruyJoaML0n6mVfulQiFHe4",
    authDomain: "absensi-musyrif-4fcdb.firebaseapp.com",
    projectId: "absensi-musyrif-4fcdb",
    storageBucket: "absensi-musyrif-4fcdb.firebasestorage.app",
    messagingSenderId: "34282573393",
    appId: "1:34282573393:web:a8b8371ad780d70c673270"
  };

  // Initialize Firebase
  const app = initializeApp(firebaseConfig);
</script>

/* Kode setup administrator PERTAMA tidak ditulis di sini.
   Anda memasukkannya ke dokumen `system_settings/setup` di
   Firebase Console (lihat panduan, Langkah 5). */
