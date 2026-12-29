/* ============================================================
   core/time.js — Logika waktu murni (zona Asia/Jakarta / WIB)
   ------------------------------------------------------------
   Modul 100% murni (tanpa Firebase/DOM) agar dapat diuji unit
   dengan Node. Zona WIB = UTC+7 tetap (tanpa DST).

   Konvensi "pseudo epoch": waktu dinding Jakarta direpresentasikan
   sebagai epoch milidetik seolah-olah UTC. Karena WIB tanpa DST,
   perbandingan antar waktu dinding cukup dilakukan pada pseudo
   epoch ini — konsisten dan bebas dari pengaruh zona perangkat.
   ============================================================ */

export const JKT_OFFSET_MIN = 7 * 60;
export const DOW_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function pad2(n) { return String(n).padStart(2, '0'); }

/** Pecah epoch (ms) menjadi komponen waktu dinding Jakarta. */
export function jktParts(ms) {
  const d = new Date(ms + JKT_OFFSET_MIN * 60000);
  return {
    y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(),
    dow: d.getUTCDay() // 0=Minggu
  };
}

/** 'YYYY-MM-DD' Jakarta dari epoch ms. */
export function dateKeyOf(ms) {
  const p = jktParts(ms);
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)}`;
}

export function nowMs() { return Date.now(); }
export function nowJkt() { return jktParts(nowMs()); }
export function todayKey() { return dateKeyOf(nowMs()); }

/** Pecah 'YYYY-MM-DD' → {y, mo, d} (angka). */
export function keyToParts(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
}

/** Validasi format tanggal & keberadaan kalender (mis. 31-02 ditolak). */
export function isValidDateKey(key) {
  const p = keyToParts(key);
  if (!p) return false;
  if (p.mo < 1 || p.mo > 12 || p.d < 1) return false;
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d));
  return dt.getUTCFullYear() === p.y && dt.getUTCMonth() === p.mo - 1 && dt.getUTCDate() === p.d;
}

export function isValidHhmm(v) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(v || '');
}

/** Pseudo epoch (ms) dari tanggal dinding + 'HH:mm'. */
export function pseudoMs(dateKey, hhmm) {
  const p = keyToParts(dateKey);
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '00:00');
  return Date.UTC(p.y, p.mo - 1, p.d, Number(m[1]), Number(m[2]));
}

/** Konversi epoch server (ms) → pseudo epoch dinding Jakarta (presisi menit). */
export function tsToPseudo(ms) {
  const p = jktParts(ms);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
}

export function minutesFromHhmm(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '00:00');
  return Number(m[1]) * 60 + Number(m[2]);
}

export function hhmmFromMinutes(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** Durasi shift dalam menit; shift melewati tengah malam (end < start) otomatis +24 jam. */
export function shiftDurationMin(shift) {
  const s = minutesFromHhmm(shift.startTime);
  const e = minutesFromHhmm(shift.endTime);
  return e > s ? e - s : (1440 - s) + e;
}

/** Window shift: {startP, endP} pseudo epoch; shift malam berakhir hari berikutnya. */
export function shiftWindow(dateKey, shift) {
  const startP = pseudoMs(dateKey, shift.startTime);
  const endP = startP + shiftDurationMin(shift) * 60000;
  return { startP, endP };
}

/**
 * Status check-in. Tanpa toleransi: tepat pada jam mulai (presisi menit)
 * dianggap TEPAT_WAKTU; melewati jam mulai dianggap TERLAMBAT.
 */
export function computeCheckInStatus(checkInServerMs, dateKey, shift) {
  const inP = tsToPseudo(checkInServerMs);
  const { startP } = shiftWindow(dateKey, shift);
  return inP <= startP ? 'TEPAT_WAKTU' : 'TERLAMBAT';
}

/** Tambah hari pada dateKey. */
export function addDays(key, n) {
  const p = keyToParts(key);
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d + n));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function rangeKeys(startKey, endKey) {
  const out = [];
  let k = startKey;
  let guard = 0;
  while (k <= endKey && guard < 1000) { out.push(k); k = addDays(k, 1); guard++; }
  return out;
}

/** Kunci awal & akhir bulan dari dateKey atau 'YYYY-MM'. */
export function monthBounds(keyOrMonth) {
  const base = /^\d{4}-\d{2}$/.test(keyOrMonth) ? `${keyOrMonth}-01` : keyOrMonth;
  const p = keyToParts(base);
  const start = `${p.y}-${pad2(p.mo)}-01`;
  const last = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate();
  return { start, end: `${p.y}-${pad2(p.mo)}-${pad2(last)}`, y: p.y, mo: p.mo, days: last };
}

export function monthKeyOf(dateKey) { return dateKey.slice(0, 7); }

/**
 * Grid kalender bulanan (pekan mulai Senin). Sel di luar bulan
 * dikembalikan juga dengan flag out=true agar UI bisa meredupkan.
 */
export function monthGrid(year, mo) { // mo: 1-12
  const first = new Date(Date.UTC(year, mo - 1, 1));
  const jsDow = first.getUTCDay();           // 0=Minggu
  const lead = (jsDow + 6) % 7;              // geser ke Senin=0
  const daysInMonth = new Date(Date.UTC(year, mo, 0)).getUTCDate();
  const cells = [];
  const start = new Date(Date.UTC(year, mo - 1, 1 - lead));
  for (let i = 0; i < 42; i++) {
    const dt = new Date(start.getTime() + i * 86400000);
    const key = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    cells.push({ key, day: dt.getUTCDate(), out: dt.getUTCMonth() !== mo - 1 });
  }
  // Pangkas pekan terakhir jika penuh dan seluruhnya di luar bulan
  const weeks = [];
  for (let i = 0; i < 6; i++) {
    const w = cells.slice(i * 7, i * 7 + 7);
    if (w.every(c => c.out)) break;
    weeks.push(w);
  }
  return { weeks, daysInMonth };
}

/* ---------- Format tampilan ---------- */

export function fmtDateKey(key, style = 'long') {
  const p = keyToParts(key);
  if (!p) return key || '—';
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d));
  const dow = DOW_NAMES[dt.getUTCDay()];
  if (style === 'short') return `${dow}, ${p.d} ${MONTH_SHORT[p.mo - 1]}`;
  if (style === 'date') return `${p.d} ${MONTH_SHORT[p.mo - 1]} ${p.y}`;
  if (style === 'day') return `${p.d} ${MONTH_SHORT[p.mo - 1]}`;
  return `${dow}, ${p.d} ${MONTH_NAMES[p.mo - 1]} ${p.y}`;
}

export function fmtHhmm(hhmm) { return hhmm || '—'; }

/** Format epoch ms → '12 Mei 2025 13:05' WIB. */
export function fmtTs(ms, withSec = false) {
  if (!ms) return '—';
  const p = jktParts(ms);
  return `${p.d} ${MONTH_SHORT[p.mo - 1]} ${p.y} ${pad2(p.h)}:${pad2(p.mi)}${withSec ? `:${pad2(p.s)}` : ''} WIB`;
}

/** Format pseudo epoch → '13:00 WIB'. */
export function fmtPseudoClock(p) {
  if (p == null) return '—';
  const d = new Date(p);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} WIB`;
}

export function fmtDurMin(min) {
  const h = Math.floor(min / 60), m = min % 60;
  if (h && m) return `${h} j ${m} m`;
  if (h) return `${h} jam`;
  return `${m} menit`;
}

export function relDaysLabel(key) {
  const t = todayKey();
  if (key === t) return 'Hari ini';
  if (key === addDays(t, 1)) return 'Besok';
  if (key === addDays(t, -1)) return 'Kemarin';
  return fmtDateKey(key, 'short');
}
