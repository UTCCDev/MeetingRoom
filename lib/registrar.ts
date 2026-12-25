import { prisma } from "@/lib/prisma";
import { sendClassConflictNotice } from "@/lib/email";
import { expandClassSessions, type SemesterInfo, type SessionPattern } from "@/lib/academic-calendar";
import { findCourseRange } from "@/lib/block-course";

// Registrar timetable API: one row = one weekly class period.
export const REGISTRAR_TIMETABLE_URL =
  process.env.REGISTRAR_TIMETABLE_URL || "http://10.7.45.146:8005/building/class_timetable";

const WEEKDAYS: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

export type TimetableRow = {
  roomCode: string;
  weekday: number;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseName: string;
  section: number;
  instructor: string | null;
  enrollSeat: number | null;
  facultyName: string | null;
};

const hhmm = (v: unknown) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? ""));
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};
const str = (v: unknown) => (v == null ? null : String(v).replace(/\s+/g, " ").trim() || null);

export function parseTimetableRow(row: any): TimetableRow | null {
  const roomCode = str(row?.ROOMCODE);
  const weekday = WEEKDAYS[String(row?.weekcall ?? "").toUpperCase()];
  const startTime = hhmm(row?.["systimeslot.timeof"]);
  const endTime = hhmm(row?.["systimeslot_1.timeof"]);
  const courseCode = str(row?.COURSECODE);
  if (!roomCode || weekday === undefined || !startTime || !endTime || !courseCode || startTime >= endTime) return null;
  const seat = Number(row?.ENROLLSEAT);
  return {
    roomCode,
    weekday,
    startTime,
    endTime,
    courseCode,
    courseName: str(row?.COURSENAMEENG) ?? "",
    section: Number(row?.SECTION) || 0,
    instructor: str(row?.Instructure_Name),
    enrollSeat: Number.isFinite(seat) ? seat : null,
    facultyName: str(row?.FACULTYNAME),
  };
}

export type SyncReport = {
  imported: number;
  skipped: number;
  unmatched: { roomCode: string; rows: number }[];
  conflicts: { bookingId: string; roomId: string; title: string; startTime: string; courseCode: string; section: number }[];
  capacityFilled: string[];
  /** Sessions narrowed to a block-course date range. */
  blockCourses?: number;
};

/** Replaces the semester's class sessions with the registrar's current timetable. */
export async function syncTimetable(
  semesterId: string,
  fetchImpl: typeof fetch = fetch,
  opts: { force?: boolean } = {}
): Promise<SyncReport> {
  const sem = await prisma.semester.findUnique({ where: { id: semesterId }, include: { examPeriods: true } });
  if (!sem) throw new Error("ไม่พบภาคเรียน");

  const url = `${REGISTRAR_TIMETABLE_URL}?acad_year=${sem.acadYear}&semester=${sem.semester}`;
  const key = process.env.REGISTRAR_API_KEY;
  const res = await fetchImpl(url, { cache: "no-store", headers: key ? { "x-api-key": key } : {} } as RequestInit);
  if (!res.ok) throw new Error(`API ทะเบียนตอบกลับ ${res.status}`);
  const json: any = await res.json();
  if (json?.status !== 200 || !Array.isArray(json?.data)) throw new Error("ข้อมูลจาก API ทะเบียนไม่ถูกต้อง");

  const rooms = await prisma.room.findMany({
    where: { registrarRoomCode: { not: null } },
    select: { id: true, registrarRoomCode: true, capacity: true, roomAdmin: { select: { email: true } } },
  });
  const ranges = await prisma.courseDateRange.findMany({ where: { semesterId } });
  const roomByCode = new Map(rooms.map((r: any) => [r.registrarRoomCode as string, r]));

  let skipped = 0;
  const unmatched = new Map<string, number>();
  const maxSeat = new Map<string, number>();
  const data: (Omit<TimetableRow, "roomCode"> & { semesterId: string; roomId: string; startDate: Date | null; endDate: Date | null })[] = [];
  const byKey = new Map<string, (typeof data)[number]>();
  for (const raw of json.data) {
    const row = parseTimetableRow(raw);
    if (!row) {
      skipped++;
      continue;
    }
    const room: any = roomByCode.get(row.roomCode);
    if (!room) {
      unmatched.set(row.roomCode, (unmatched.get(row.roomCode) ?? 0) + 1);
      continue;
    }
    const { roomCode, ...rest } = row;
    // Co-taught classes come as one row per instructor: keep one session, list every instructor.
    // Same class in the same slot: one row per co-teacher, or cross-listed codes (GE072 / GE5072)
    // that share a course name. Keep one session, list every code and instructor.
    // Same course+section in the same slot = co-teaching rows (one per instructor). Combined classes
    // (different codes, overlapping) stay separate and are grouped at display time.
    const key = `${room.id}|${row.weekday}|${row.startTime}|${row.endTime}|${row.courseCode}|${row.section}`;
    const same = byKey.get(key);
    if (same) {
      if (row.instructor && !(same.instructor ?? "").split(", ").includes(row.instructor))
        same.instructor = (same.instructor ? `${same.instructor}, ${row.instructor}` : row.instructor).slice(0, 190);
      continue;
    }
    const range = findCourseRange(ranges, row.courseCode, row.section);
    const session = { ...rest, semesterId, roomId: room.id, startDate: range?.startDate ?? null, endDate: range?.endDate ?? null };
    byKey.set(key, session);
    data.push(session);
    if (row.enrollSeat) maxSeat.set(room.id, Math.max(maxSeat.get(room.id) ?? 0, row.enrollSeat));
  }

  // An empty result (term not published yet, upstream glitch) must not wipe a working timetable.
  if (!data.length && !opts.force && (await prisma.classSession.count({ where: { semesterId } })) > 0) {
    throw new Error("API ทะเบียนไม่มีคาบเรียนที่ตรงกับห้องในระบบ จึงไม่ลบตารางเดิม");
  }

  const capacityFilled: string[] = [];
  const capUpdates = rooms
    .filter((r: any) => r.capacity === 0 && maxSeat.get(r.id))
    .map((r: any) => {
      capacityFilled.push(r.registrarRoomCode);
      return prisma.room.update({ where: { id: r.id }, data: { capacity: maxSeat.get(r.id)! } });
    });

  await prisma.$transaction([
    prisma.classSession.deleteMany({ where: { semesterId } }),
    prisma.classSession.createMany({ data }),
    ...capUpdates,
  ]);

  // Bookings that now clash with a class: reported, never cancelled automatically.
  const info: SemesterInfo = {
    id: sem.id,
    startDate: sem.startDate,
    endDate: sem.endDate,
    exams: sem.examPeriods.map((e: any) => ({ label: e.label, startDate: e.startDate, endDate: e.endDate })),
  };
  const roomIds = [...new Set(data.map((d) => d.roomId))];
  const bookings = roomIds.length
    ? await prisma.booking.findMany({
        where: { roomId: { in: roomIds }, status: { in: ["PENDING", "APPROVED"] }, endTime: { gt: new Date() } },
        select: { id: true, roomId: true, title: true, startTime: true, endTime: true },
      })
    : [];
  const conflicts: SyncReport["conflicts"] = [];
  const byAdmin = new Map<string, SyncReport["conflicts"]>();
  for (const b of bookings) {
    const patterns = data.filter((d) => d.roomId === b.roomId) as SessionPattern[];
    const clash = expandClassSessions(patterns, [info], b.startTime, b.endTime)[0];
    if (!clash) continue;
    const c = { bookingId: b.id, roomId: b.roomId, title: b.title, startTime: b.startTime.toISOString(), courseCode: clash.courseCode, section: clash.section };
    conflicts.push(c);
    const adminEmail = (rooms.find((r: any) => r.id === b.roomId) as any)?.roomAdmin?.email;
    if (adminEmail) byAdmin.set(adminEmail, [...(byAdmin.get(adminEmail) ?? []), c]);
  }
  for (const [to, items] of byAdmin) {
    await sendClassConflictNotice([to], items).catch((e) => console.error("class conflict email failed", e));
  }

  const report: SyncReport = {
    imported: data.length,
    skipped,
    unmatched: [...unmatched].map(([roomCode, rows]) => ({ roomCode, rows })).sort((a, b) => b.rows - a.rows),
    conflicts,
    capacityFilled,
    blockCourses: data.filter((d) => d.startDate).length,
  };
  await prisma.semester.update({ where: { id: semesterId }, data: { lastSyncAt: new Date(), lastSyncReport: report as any } });
  return report;
}
