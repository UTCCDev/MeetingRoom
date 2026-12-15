// Pure planner for scripts/import-classrooms.js: registrar room number → classroom (type C) fields.
// Building/floor come from scripts/utcc-rooms.json when known; otherwise derived from the number:
// last 2 digits = room; 3-digit heads ≤ 24 → 2-digit building + floor, > 24 → building digit, wing, floor;
// shorter heads → 1-digit building + floor.
const pad = (n) => String(n).padStart(2, "0");

function locate(digits, located) {
  if (located) return { building: located.building, floor: located.floor, derived: false };
  const head = digits.slice(0, -2);
  const two = Number(head.slice(0, 2));
  if (head.length === 3 && two > 24) {
    // e.g. 71008 / 73021: building 7, a wing digit, then the floor (OPF: 71008 = ตึก7 ชั้น0).
    return { building: Number(head[0]), floor: Number(head[2]), derived: true };
  }
  const bLen = head.length > 2 ? 2 : 1;
  return { building: Number(head.slice(0, bLen)), floor: Number(head.slice(bLen) || 0), derived: true };
}

/**
 * rows: [{ roomNumber, detail, capacity }], located: { [roomNumber]: { building, floor } },
 * existingCodes: Set of codes already used by other rooms.
 */
function planClassrooms(rows, located, existingCodes) {
  const taken = new Set(existingCodes);
  const out = [];
  for (const row of rows) {
    const m = /^(\d{3,})([A-Z]*)$/.exec(row.roomNumber.trim().toUpperCase());
    if (!m) throw new Error(`bad room number ${row.roomNumber}`);
    const [, digits, suffix] = m;
    const loc = locate(digits, located[row.roomNumber]);
    const prefix = `C${pad(loc.building)}${pad(loc.floor)}`;
    let roomNo = Number(digits.slice(-2));
    let running = !!suffix;
    if (!suffix && taken.has(prefix + pad(roomNo))) running = true;
    if (running) while (taken.has(prefix + pad(roomNo))) roomNo++;
    const code = prefix + pad(roomNo);
    taken.add(code);
    out.push({
      registrarRoomCode: row.roomNumber,
      name: row.roomNumber,
      code,
      roomNumber: pad(roomNo),
      building: loc.building,
      floor: loc.floor,
      status: (row.detail || "").trim() !== "Close",
      capacity: Number(row.capacity) > 0 ? Number(row.capacity) : 0,
      derived: loc.derived,
      running,
    });
  }
  return out;
}

module.exports = { planClassrooms };
