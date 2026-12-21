import { prisma } from "@/lib/prisma";
import {
  dayStart,
  expandClassSessions,
  type ClassOccurrence,
  type DateRange,
  type RuleContext,
  type SemesterInfo,
} from "@/lib/academic-calendar";

/** Semesters (with exams) overlapping [from, to). */
export async function loadSemesters(from: Date, to: Date): Promise<SemesterInfo[]> {
  const rows = await prisma.semester.findMany({
    // @db.Date compare: widen by a day each side, exact filtering happens in the pure helpers.
    where: { startDate: { lte: to }, endDate: { gte: new Date(from.getTime() - 86_400_000) } },
    include: { examPeriods: true },
  });
  return rows.map((s: any) => ({
    id: s.id,
    startDate: s.startDate,
    endDate: s.endDate,
    exams: (s.examPeriods ?? []).map((e: any) => ({ label: e.label, startDate: e.startDate, endDate: e.endDate })),
  }));
}

/** Dated class occurrences per room in [from, to). */
export async function loadClasses(
  roomIds: string[] | null,
  from: Date,
  to: Date,
  semesters?: SemesterInfo[]
): Promise<ClassOccurrence[]> {
  const sems = semesters ?? (await loadSemesters(from, to));
  if (!sems.length) return [];
  const patterns = await prisma.classSession.findMany({
    where: { semesterId: { in: sems.map((s) => s.id) }, ...(roomIds ? { roomId: { in: roomIds } } : {}) },
  });
  return expandClassSessions(patterns as any, sems, from, to);
}

/** Repair closures per room overlapping [from, to). */
export async function loadClosures(roomIds: string[] | null, from: Date, to: Date) {
  return prisma.roomClosure.findMany({
    where: {
      ...(roomIds ? { roomId: { in: roomIds } } : {}),
      startDate: { lte: to },
      endDate: { gte: new Date(from.getTime() - 86_400_000) },
    },
    orderBy: { startDate: "asc" },
  });
}

type RoomForRules = {
  id: string;
  roomType: string;
  status: boolean;
  bookable: boolean;
  roomAdminId: string;
  approvers?: { id: string }[];
};

/** Everything checkRoomRules needs for one room around one interval. */
export async function loadRuleContext(room: RoomForRules, start: Date, end: Date): Promise<RuleContext> {
  const from = dayStart(new Date(start.getTime() + 7 * 3600_000));
  // Include today's term too: the term-by-term rule compares the booking's term with the current one.
  const now = new Date();
  const semesters = await loadSemesters(now < from ? now : from, end);
  const [classes, closures] = await Promise.all([
    room.roomType === "CLASSROOM" ? loadClasses([room.id], from, end, semesters) : Promise.resolve([]),
    loadClosures([room.id], from, end),
  ]);
  return {
    room: {
      roomType: room.roomType,
      status: room.status,
      bookable: room.bookable,
      roomAdminId: room.roomAdminId,
      approverIds: (room.approvers ?? []).map((a) => a.id),
    },
    semesters,
    closures: closures as DateRange[],
    classes,
  };
}
