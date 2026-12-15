// Import classrooms (type C) from scripts/classrooms.tsv (registrar room list; 26101 excluded on request).
// Building/floor from scripts/utcc-rooms.json (https://opf.utcc.ac.th/APi/UTCCjson.json), else derived.
//
//   node scripts/import-classrooms.js            -> dry run, prints the plan
//   node scripts/import-classrooms.js --commit   -> create missing rooms, refresh status of existing ones
//
// Rooms are matched by registrarRoomCode. Existing rooms keep their code, name and capacity
// (admins may have edited them); only new rooms are created. Capacity 0 is filled by the
// timetable sync from the highest ENROLLSEAT.
//
// Always pass DATABASE_URL explicitly for the target DB.
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const { planClassrooms } = require("./classroom-plan");

const ADMIN_EMAIL = process.env.CLASSROOM_ADMIN_EMAIL || "room_241500@utcc.ac.th"; // ห้องประชุมสภา
const commit = process.argv.includes("--commit");
const prisma = new PrismaClient();

function readRows() {
  const lines = fs.readFileSync(path.join(__dirname, "classrooms.tsv"), "utf8").split(/\r?\n/).slice(1);
  return lines
    .filter((l) => l.trim())
    .map((l) => {
      const [roomNumber, , detail, capacity] = l.split("\t");
      return { roomNumber: roomNumber.trim(), detail: (detail || "").trim(), capacity: capacity ? Number(capacity) : null };
    });
}

async function main() {
  console.log(`target DB: ${(process.env.DATABASE_URL || "").replace(/:[^:@/]*@/, ":***@")}`);
  const admin = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  if (!admin) throw new Error(`room admin ${ADMIN_EMAIL} not found — create that user first`);

  const rows = readRows();
  const located = JSON.parse(fs.readFileSync(path.join(__dirname, "utcc-rooms.json"), "utf8"));
  const existing = await prisma.room.findMany({ select: { code: true, registrarRoomCode: true } });
  const already = new Set(existing.map((r) => r.registrarRoomCode).filter(Boolean));
  const newRows = rows.filter((r) => !already.has(r.roomNumber));
  const plan = planClassrooms(newRows, located, new Set(existing.map((r) => r.code).filter(Boolean)));

  for (const p of plan.filter((p) => p.derived || p.running)) {
    console.log(`check code: ${p.registrarRoomCode} -> ${p.code}${p.derived ? " (derived building/floor)" : ""}${p.running ? " (running number)" : ""}`);
  }
  const closeSet = new Set(rows.filter((r) => r.detail === "Close").map((r) => r.roomNumber));
  console.log(`rows ${rows.length}, existing ${already.size}, to create ${plan.length}`);
  if (!commit) return console.log("dry run — pass --commit to write");

  for (const p of plan) {
    await prisma.room.create({
      data: {
        code: p.code,
        roomType: "CLASSROOM",
        roomNumber: p.roomNumber,
        name: p.name,
        description: `อาคาร ${p.building} ชั้น ${p.floor}`,
        capacity: p.capacity,
        pricePerHour: 0,
        roomAdminId: admin.id,
        status: p.status,
        autoApprove: true,
        requiresPresidentApproval: false,
        registrarRoomCode: p.registrarRoomCode,
      },
    });
  }
  // Keep Open/Close in step for rooms imported earlier.
  for (const no of already) {
    if (!rows.some((r) => r.roomNumber === no)) continue;
    await prisma.room.update({ where: { registrarRoomCode: no }, data: { status: !closeSet.has(no) } });
  }
  console.log(`created ${plan.length}`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
