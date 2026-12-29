/* ============================================================
   core/camera.js — Pengambilan foto lewat kamera langsung
   ------------------------------------------------------------
   Untuk bukti absensi, checklist, dan dokumentasi kejadian.
   Tidak menyediakan akses galeri: hanya kamera (getUserMedia),
   dengan fallback <input capture> bila izin kamera ditolak.
   ============================================================ */

import { h, icon, toast, openDialog } from './ui.js';

const MAX_DIM = 640;   // sisi terpanjang (px)
const QUALITY = 0.62;  // JPEG quality

/**
 * Buka modal kamera. Resolusi: Promise<Blob | null> (null = batal).
 * @param {string} hint Teks petunjuk yang ditampilkan pada kamera.
 */
export function capturePhoto(hint = 'Posisikan objek dalam bingkai, lalu tekan tombol.') {
  return new Promise(resolve => {
    let stream = null;
    let settled = false;

    const video = h('video', { autoplay: true, playsinline: true, muted: true });
    const stage = h('div', { class: 'camera-stage' },
      video,
      h('div', { class: 'camera-hint' }, hint),
      h('button', { class: 'camera-capture-btn', 'aria-label': 'Ambil foto', onclick: () => shoot() })
    );
    const errBox = h('div', { class: 'notice-card warn', style: { display: 'none', margin: '10px 0' } });
    const fallbackBtn = h('button', { class: 'btn btn-secondary btn-block', style: { display: 'none', marginTop: '10px' }, onclick: () => useFallback() }, 'Gunakan kamera sistem');
    const content = h('div', {}, stage, errBox, fallbackBtn);

    const dlg = openCam();

    function openCam() {
      const d = openDialog({
        title: 'Kamera',
        content,
        onClose: () => { stop(); resolve(null); }
      });
      start();
      return d;
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false
        });
        video.srcObject = stream;
        await video.play().catch(() => {});
      } catch (e) {
        stage.style.display = 'none';
        errBox.style.display = 'flex';
        errBox.innerHTML = '';
        errBox.appendChild(h('span', { html: icon('alert-triangle', 18), style: { flex: 'none' } }),
          h('span', {}, 'Kamera tidak dapat diakses: ' + (e.name === 'NotAllowedError' ? 'izin ditolak. Aktifkan izin kamera di pengaturan situs Chrome.' : 'perangkat tidak mendukung atau sedang dipakai aplikasi lain.')));
        fallbackBtn.style.display = 'block';
      }
    }

    function stop() {
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    }

    function finish(blob) {
      if (settled) return;
      settled = true;
      stop();
      dlg.close();
      resolve(blob);
    }

    function shoot() {
      try {
        const w = video.videoWidth, hgt = video.videoHeight;
        if (!w || !hgt) { toast('Kamera belum siap. Tunggu sebentar.', 'info'); return; }
        const scale = Math.min(1, MAX_DIM / Math.max(w, hgt));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(hgt * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          if (!blob) { toast('Gagal memproses foto.', 'error'); return; }
          finish(blob);
        }, 'image/jpeg', QUALITY);
      } catch (e) {
        toast('Gagal mengambil foto: ' + e.message, 'error');
      }
    }

    function useFallback() {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.setAttribute('capture', 'environment'); // paksa kamera, bukan galeri
      inp.style.display = 'none';
      document.body.appendChild(inp);
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        inp.remove();
        if (!f) return;
        compressFile(f).then(blob => finish(blob)).catch(() => toast('Gagal memproses foto.', 'error'));
      });
      inp.click();
    }
  });
}

/** Kompresi File → Blob JPEG kecil (dipakai fallback kamera sistem & avatar). */
export function compressFile(file, maxDim = MAX_DIM, quality = QUALITY) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob gagal')), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bukan berkas gambar yang valid.')); };
    img.src = url;
  });
}
