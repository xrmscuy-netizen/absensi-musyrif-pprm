/* ============================================================
   core/engine.js — Mesin logika domain (murni, dapat diuji)
   ------------------------------------------------------------
   Status absensi, deteksi benturan jadwal, pemerataan beban,
   dan agregat rekap. Tanpa Firebase/DOM.
   ============================================================ */

import {
  shiftWindow, computeCheckInStatus, minutesFromHhmm, tsToPseudo,
  todayKey, monthBounds, fmtDurMin
} from './time.js';

/* ------------------------------------------------------------
   STATUS ABSENSI
   ------------------------------------------------------------ */

/**
 * Turunkan status operasional sebuah jadwal dari data riil.
 * @param {object} p
 *  dateKey      'YYYY-MM-DD' (tanggal mulai tugas, termasuk shift malam)
 *  shift        {startTime, endTime, ...}
 *  attendance   dokumen attendances (boleh null). {checkInAt:{toMillis}|ms, checkOutAt, }
 *  leaveApproved bool — izin musyrif utama disetujui
 *  isReplaced   bool — jadwal ini dialihkan ke musyrif pengganti
 *  isOriginal   bool — sedang menilai musyrif utama (utk DIGANTIKAN)
 *  nowP         pseudo epoch "sekarang" (opsional; default kini)
 * @returns {status, checkInStatus, ended}
 */
export function deriveStatus(p) {
  const { dateKey, shift, attendance, leaveApproved = false, isReplaced = false, isOriginal = true } = p;
  const { startP, endP } = shiftWindow(dateKey, shift);
  const nowP = p.nowP ?? tsToPseudo(Date.now());
  const ended = nowP > endP;

  const att = attendance && (attendance.checkInAt || attendance.checkOutAt) ? attendance : null;

  if (!att) {
    if (leaveApproved && isOriginal) return { status: 'IZIN', checkInStatus: null, ended };
    if (isReplaced && isOriginal) return { status: 'DIGANTIKAN', checkInStatus: null, ended };
    if (!ended) return { status: 'TERJADWAL', checkInStatus: null, ended };
    return { status: 'TIDAK_HADIR', checkInStatus: null, ended: true };
  }

  // Ada aktivitas absensi → pelaksana nyata
  const checkInMs = toMs(att.checkInAt);
  const checkInStatus = checkInMs ? computeCheckInStatus(checkInMs, dateKey, shift) : null;

  if (toMs(att.checkOutAt)) return { status: 'SELESAI', checkInStatus, ended: true };
  if (ended) return { status: 'ABSENSI_BELUM_LENGKAP', checkInStatus, ended: true };
  return { status: 'BERLANGSUNG', checkInStatus, ended: false };
}

function toMs(v) {
  if (!v) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
  return null;
}

/**
 * Status yang layak difinalisasi & disimpan (jadwal sudah berakhir).
 * Untuk TIDAK_HADIR / ABSENSI_BELUM_LENGKAP dsb.
 */
export function finalizeStatus(p) {
  const r = deriveStatus(p);
  return r.ended ? r.status : null;
}

/** Apakah jadwal sudah berakhir (end-of-shift lewat, hitung hari berikutnya utk shift malam). */
export function isScheduleOver(dateKey, shift, nowP) {
  const { endP } = shiftWindow(dateKey, shift);
  return (nowP ?? tsToPseudo(Date.now())) > endP;
}

/* ------------------------------------------------------------
   BENTURAN JADWAL
   ------------------------------------------------------------ */

/**
 * Cek benturan untuk usulan penempatan musyrif.
 * @returns {{duplicateSlot: object|null, timeClashes: object[], notAvailable: bool, overloadWeeks: string[]}}
 */
export function checkPlacement(usulan, existingSchedules, shiftsById, availabilityByDate) {
  const { dateKey, locationId, shiftId, musyrifUid } = usulan;
  const shift = shiftsById[shiftId];
  const res = { duplicateSlot: null, timeClashes: [], notAvailable: false, overloadWeeks: [] };
  if (!shift || !musyrifUid) return res;

  const { startP, endP } = shiftWindow(dateKey, shift);

  for (const s of existingSchedules) {
    if (s.id === usulan.excludeId) continue;
    const sh = shiftsById[s.shiftId];
    if (!sh) continue;
    // Slot lokasi+shift yang sama hanya boleh satu musyrif utama (siapa pun)
    if (s.date === dateKey && s.locationId === locationId && s.shiftId === shiftId) {
      res.duplicateSlot = s;
    }
    // Benturan waktu hanya relevan pada musyrif yang sama
    if (s.musyrifUid !== musyrifUid) continue;
    const w = shiftWindow(s.date, sh);
    if (startP < w.endP && w.startP < endP) {
      res.timeClashes.push(s);
    }
  }

  // Ketersediaan (jika musyrif sudah mengisi): true = tersedia, false = tidak, undefined = belum mengisi
  const av = availabilityByDate && availabilityByDate[dateKey];
  if (av && av.includes(shiftId)) res.notAvailable = false;
  else if (av && Array.isArray(av)) res.notAvailable = av.length === 0 ? true : !av.includes(shiftId);
  else if (av === false) res.notAvailable = true;

  // Kelebihan beban per pekan (Senin–Minggu)
  const overload = new Set();
  for (const s of existingSchedules) {
    if (s.musyrifUid !== musyrifUid) continue;
    const wk = weekKey(s.date);
    overload.add(wk);
  }
  return res;
}

/** Kunci pekan 'YYYY-Wnn' (Senin mulai). */
export function weekKey(dateKey) {
  const p = { y: Number(dateKey.slice(0, 4)), mo: Number(dateKey.slice(5, 7)), d: Number(dateKey.slice(8, 10)) };
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d));
  const dow = (dt.getUTCDay() + 6) % 7; // Senin=0
  dt.setUTCDate(dt.getUTCDate() - dow);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
function pad2(n) { return String(n).padStart(2, '0'); }

/* ------------------------------------------------------------
   PEMERATAAN BEBAN
   ------------------------------------------------------------ */

/**
 * Statistik beban per musyrif pada rentang tanggal.
 * @returns Map uid → {count, minutes, hours, label}
 */
export function workloadStats(schedules, shiftsById, uids) {
  const map = new Map();
  for (const uid of uids) map.set(uid, { count: 0, minutes: 0 });
  for (const s of schedules) {
    const sh = shiftsById[s.shiftId];
    if (!sh) continue;
    if (!map.has(s.musyrifUid)) map.set(s.musyrifUid, { count: 0, minutes: 0 });
    const e = map.get(s.musyrifUid);
    e.count += 1;
    e.minutes += minutesFromHhmm(sh.endTime) > minutesFromHhmm(sh.startTime)
      ? minutesFromHhmm(sh.endTime) - minutesFromHhmm(sh.startTime)
      : (1440 - minutesFromHhmm(sh.startTime)) + minutesFromHhmm(sh.endTime);
  }
  for (const [, v] of map) { v.hours = Math.round((v.minutes / 60) * 10) / 10; v.label = fmtDurMin(v.minutes); }
  return map;
}

/** Rata-rata & selisih beban (untuk peringatan ketimpangan). */
export function workloadBalance(statsMap) {
  const arr = [...statsMap.values()];
  if (!arr.length) return { avgCount: 0, maxCount: 0, minCount: 0, spread: 0 };
  const counts = arr.map(v => v.count);
  const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
  return {
    avgCount: Math.round(avg * 10) / 10,
    maxCount: Math.max(...counts),
    minCount: Math.min(...counts),
    spread: Math.max(...counts) - Math.min(...counts)
  };
}

/* ------------------------------------------------------------
   REKAP KEHADIRAN
   ------------------------------------------------------------ */

/**
 * Rekap per musyrif pada rentang jadwal: hadir (tepat/terlambat),
 * terlambat, tidak hadir, belum lengkap, izin, digantikan, jumlah shift, total jam.
 */
export function recapAttendance({ schedules, attendancesByScheduleId, leavesApprovedKeys, replacementsScheduleIds, shiftsById, uids, nowP }) {
  const per = new Map();
  const ensure = uid => {
    if (!per.has(uid)) per.set(uid, blank());
    return per.get(uid);
  };
  function blank() {
    return { shiftCount: 0, onTime: 0, late: 0, absent: 0, incomplete: 0, leave: 0, replaced: 0, minutes: 0 };
  }
  for (const s of schedules) {
    const sh = shiftsById[s.shiftId];
    if (!sh) continue;
    const rec = ensure(s.musyrifUid);
    rec.shiftCount += 1;
    const dur = minutesFromHhmm(sh.endTime) > minutesFromHhmm(sh.startTime)
      ? minutesFromHhmm(sh.endTime) - minutesFromHhmm(sh.startTime)
      : (1440 - minutesFromHhmm(sh.startTime)) + minutesFromHhmm(sh.endTime);
    const att = attendancesByScheduleId[s.id];
    const d = deriveStatus({
      dateKey: s.date, shift: sh, attendance: att,
      leaveApproved: leavesApprovedKeys.has(`${s.musyrifUid}|${s.date}|${s.shiftId}`),
      isReplaced: replacementsScheduleIds.has(s.id),
      isOriginal: true, nowP
    });
    if (d.status === 'SELESAI' || d.status === 'BERLANGSUNG') {
      if (d.checkInStatus === 'TEPAT_WAKTU') rec.onTime += 1; else if (d.checkInStatus === 'TERLAMBAT') rec.late += 1;
      rec.minutes += dur;
    } else if (d.status === 'TIDAK_HADIR') rec.absent += 1;
    else if (d.status === 'ABSENSI_BELUM_LENGKAP') rec.incomplete += 1;
    else if (d.status === 'IZIN') rec.leave += 1;
    else if (d.status === 'DIGANTIKAN') rec.replaced += 1;
  }
  for (const [, v] of per) v.hours = Math.round((v.minutes / 60) * 10) / 10;
  return per;
}
