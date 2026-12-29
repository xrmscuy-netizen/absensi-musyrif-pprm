/* ============================================================
   services/hydrate.js — Penggabungan data master ke entri operasional
   ============================================================ */

import { collection, getDocs, query, limit } from '../core/firebase.js';
import { db } from '../core/firebase.js';
import { fetchLocations, fetchShifts } from './master.js';
import { fetchUsers } from './people.js';

export async function fetchMaps() {
  const [locations, shifts, users] = await Promise.all([
    fetchLocations(), fetchShifts(), fetchUsers()
  ]);
  const locationsById = Object.fromEntries(locations.map(l => [l.id, l]));
  const shiftsById = Object.fromEntries(shifts.map(s => [s.id, s]));
  const usersById = Object.fromEntries(users.map(u => [u.id, u]));
  return { locations, shifts, users, locationsById, shiftsById, usersById };
}

/** Sisipkan objek shift & lokasi ke dokumen jadwal. */
export function hydrateSchedules(schedules, maps) {
  return schedules.map(s => ({
    ...s,
    shift: maps.shiftsById[s.shiftId] || null,
    location: maps.locationsById[s.locationId] || null,
    musyrif: maps.usersById[s.musyrifUid] || null,
    actualUser: s.actualUid ? maps.usersById[s.actualUid] : null
  }));
}
