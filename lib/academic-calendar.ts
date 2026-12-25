// Semester / exam / class-session rules for classrooms (type C) plus room-level
// booking gates (bookable, repair closures). Pure: callers load data via lib/academic-data.ts.
// Dates stored as @db.Date arrive as UTC midnight of the calendar date and are read as
// Bangkok calendar days (UTC+7, no DST).

const BKK_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 24 * 3600_000;
export const BOOKING_OPEN_AFTER_DAYS = 14;

export type ExamInfo = { label: string; startDate: Date; endDate: Date };
export type SemesterInfo = { id: string; startDate: Date; endDate: Date; exams: ExamInfo[] };
export type SessionPattern = {
  id?: string; // ClassSession id when loaded from the DB
  weekday: number; // 0 = Sunday
  startTime: string; // "HH:mm"
  endTime: string;
  courseCode: string;
  section: number;
  semesterId: string;
  roomId: string;
  courseName?: string;
  instructor?: string | null;
  facultyName?: string | null;
  enrollSeat?: number | null;
  /** Block course: taught only from startDate to endDate (inclusive, @db.Date). */
  startDate?: Date | null;
  endDate?: Date | null;
};
export type Interval = { start: Date; end: Date };
export type ClassOccurrence = SessionPattern & Interval;
export type DateRange = { startDate: Date; endDate: Date };

export type RuleContext = {
  room: { roomType: string; status: boolean; bookable: boolean; roomAdminId: string; approverIds: string[] };
  semesters: SemesterInfo[];
  closures: DateRange[];
  classes: ClassOccurrence[];
  /** Defaults to the real clock; tests pin it. */
  now?: Date;
};
export type RuleError = { status: 400 | 403 | 404 | 409; error: string };

/** Bangkok 00:00 of the calendar day stored in a @db.Date value. */
export function dayStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - BKK_OFFSET_MS);
}

/** The Bangkok calendar day of an instant, as a @db.Date value (UTC midnight). */
export function bangkokDate(at: Date): Date {
  const b = new Date(at.getTime() + BKK_OFFSET_MS);
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
}

/** Bangkok 00:00 of the day after the (inclusive) last day. */
export function dayEndExclusive(date: Date): Date {
  return new Date(dayStart(date).getTime() + DAY_MS);
}

export function rangeInterval(r: DateRange): Interval {
  return { start: dayStart(r.startDate), end: dayEndExclusive(r.endDate) };
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && a.end > b.start;

export function bookingOpenDate(s: SemesterInfo): Date {
  return new Date(dayStart(s.startDate).getTime() + BOOKING_OPEN_AFTER_DAYS * DAY_MS);
}

export function findSemester(semesters: SemesterInfo[], at: Date): SemesterInfo | null {
  return semesters.find((s) => at >= dayStart(s.startDate) && at < dayEndExclusive(s.endDate)) ?? null;
}

export function examAt(s: SemesterInfo, iv: Interval): ExamInfo | null {
  return s.exams.find((e) => overlaps(iv, rangeInterval(e))) ?? null;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Weekly patterns → dated occurrences within [from, to), inside their semester and outside exams. */
export function expandClassSessions(
  patterns: SessionPattern[],
  semesters: SemesterInfo[],
  from: Date,
  to: Date
): ClassOccurrence[] {
  const out: ClassOccurrence[] = [];
  const byId = new Map(semesters.map((s) => [s.id, s]));
  for (const p of patterns) {
    const s = byId.get(p.semesterId);
    if (!s) continue;
    // Block courses run only within their own date range inside the semester.
    const first = Math.max(
      dayStart(s.startDate).getTime(),
      p.startDate ? dayStart(p.startDate).getTime() : 0,
      dayStart(new Date(from.getTime() + BKK_OFFSET_MS)).getTime()
    );
    const last = Math.min(
      dayEndExclusive(s.endDate).getTime(),
      p.endDate ? dayEndExclusive(p.endDate).getTime() : Infinity,
      to.getTime()
    );
    for (let day = first; day < last; day += DAY_MS) {
      // Bangkok weekday of this day start
      if (new Date(day + BKK_OFFSET_MS).getUTCDay() !== p.weekday) continue;
      const occ = {
        start: new Date(day + minutes(p.startTime) * 60_000),
        end: new Date(day + minutes(p.endTime) * 60_000),
      };
      if (occ.end <= from || occ.start >= to) continue;
      if (s.exams.some((e) => overlaps({ start: new Date(day), end: new Date(day + DAY_MS) }, rangeInterval(e)))) continue;
      out.push({ ...p, ...occ });
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

const fmtDate = (d: Date) =>
  d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" });

/** First failing booking rule for this room and time, or null. Order follows the design spec. */
export function checkRoomRules(ctx: RuleContext, iv: Interval, actor: { id: string; role: string }): RuleError | null {
  const { room } = ctx;
  if (!room.status) return { status: 404, error: "ไม่พบห้องนี้หรือห้องปิดใช้งาน" };
  if (!room.bookable) return { status: 403, error: "ห้องนี้ปิดรับจองชั่วคราว" };
  if (ctx.closures.some((c) => overlaps(iv, rangeInterval(c)))) return { status: 409, error: "ห้องปิดปรับปรุง" };
  if (room.roomType !== "CLASSROOM") return null;

  const sem = findSemester(ctx.semesters, iv.start);
  // The last instant of the booking must also fall in the same semester.
  if (!sem || iv.end > dayEndExclusive(sem.endDate)) {
    return { status: 400, error: "ห้องเรียนจองได้เฉพาะช่วงภาคเรียน" };
  }
  // Term by term: only the current term (earliest not yet ended) is bookable, even if the next is set up.
  const current = currentSemester(ctx.semesters, ctx.now ?? new Date());
  if (!current || current.id !== sem.id) {
    return { status: 400, error: "ห้องเรียนจองได้เฉพาะภาคเรียนปัจจุบัน" };
  }
  const opens = bookingOpenDate(sem);
  if (iv.start < opens) return { status: 400, error: `ห้องเรียนเปิดให้จองตั้งแต่วันที่ ${fmtDate(opens)}` };
  const isRoomAdmin =
    actor.role === "SYSTEM_ADMIN" || actor.id === room.roomAdminId || room.approverIds.includes(actor.id);
  const exam = examAt(sem, iv);
  if (exam && !isRoomAdmin) return { status: 403, error: `ช่วงสอบ (${exam.label}) ไม่เปิดให้จอง` };
  const clash = ctx.classes.find((c) => overlaps(iv, c));
  if (clash) return { status: 409, error: `ช่วงเวลานี้มีคาบเรียน ${clash.courseCode} sec ${clash.section}` };
  return null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The classroom booking window still ahead: from max(today, open date) to the semester's last day,
 * as Bangkok "YYYY-MM-DD" keys. Null when no semester is open now or later.
 */
export type ClassroomWindow = { from: string; to: string; exams: { label: string; from: string; to: string }[] };

/** The term bookings are open for: the earliest one whose last day hasn't passed. */
export function currentSemester(semesters: SemesterInfo[], now: Date): SemesterInfo | null {
  const today = bangkokDate(now);
  return (
    [...semesters].filter((s) => s.endDate >= today).sort((a, b) => a.startDate.getTime() - b.startDate.getTime())[0] ?? null
  );
}

export function classroomWindow(semesters: SemesterInfo[], now: Date): ClassroomWindow | null {
  const today = bangkokDate(now);
  const next = currentSemester(semesters, now);
  if (!next) return null;
  const open = bangkokDate(bookingOpenDate(next));
  return {
    from: ymd(open > today ? open : today),
    to: ymd(next.endDate),
    exams: next.exams.map((e) => ({ label: e.label, from: ymd(e.startDate), to: ymd(e.endDate) })),
  };
}

export type ClassGroup<T extends Interval> = { start: Date; end: Date; items: T[] };

/** Clusters overlapping classes (combined classes, "เรียนร่วม") per room; callers pass one room's classes or key by roomId. */
export function groupClasses<T extends Interval & { roomId?: string }>(classes: T[]): ClassGroup<T>[] {
  const sorted = [...classes].sort((a, b) => (a.roomId ?? "").localeCompare(b.roomId ?? "") || a.start.getTime() - b.start.getTime());
  const groups: ClassGroup<T>[] = [];
  let cur: ClassGroup<T> | null = null;
  for (const c of sorted) {
    if (cur && (cur.items[0].roomId ?? "") === (c.roomId ?? "") && c.start < cur.end) {
      cur.items.push(c);
      if (c.end > cur.end) cur.end = c.end;
    } else {
      cur = { start: c.start, end: c.end, items: [c] };
      groups.push(cur);
    }
  }
  return groups;
}

export const groupTitle = (items: { courseCode: string; section: string | number }[]) =>
  items.length > 1 ? `เรียนร่วม ${items.length} วิชา: ${items.map((i) => `${i.courseCode} sec ${i.section}`).join(", ")}` : `${items[0].courseCode} sec ${items[0].section}`;
