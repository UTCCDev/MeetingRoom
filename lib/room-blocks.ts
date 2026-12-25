import { prisma } from "@/lib/prisma";
import { dayStart, groupClasses, groupTitle, rangeInterval } from "@/lib/academic-calendar";
import { loadClasses, loadClosures, loadSemesters } from "@/lib/academic-data";

/** Non-booking busy blocks on a room's calendar: class periods, exam days (classrooms) and repair closures. */
export type RoomBlock = {
  id: string;
  kind: "class" | "exam" | "closure";
  title: string;
  startTime: string;
  endTime: string;
  status: "BLOCKED";
  /** Class blocks: every class in the period (combined classes share one block). */
  classes?: ClassDetail[];
};
export type ClassDetail = {
  courseCode: string;
  courseName: string;
  section: number;
  instructor: string | null;
  facultyName: string | null;
  enrollSeat: number | null;
};

const DAY = 86_400_000;

export async function roomBlocks(room: { id: string; roomType: string }, from: Date, to: Date): Promise<RoomBlock[]> {
  const start = dayStart(new Date(from.getTime() + 7 * 3600_000));
  const blocks: RoomBlock[] = [];
  const closures = await loadClosures([room.id], start, to);
  for (const c of closures) {
    const iv = rangeInterval(c);
    blocks.push({ id: `closure-${c.id}`, kind: "closure", title: `ปิดปรับปรุง: ${c.reason}`, startTime: iv.start.toISOString(), endTime: iv.end.toISOString(), status: "BLOCKED" });
  }
  if (room.roomType !== "CLASSROOM") return blocks;

  const semesters = await loadSemesters(start, to);
  for (const g of groupClasses(await loadClasses([room.id], start, to, semesters))) {
    const c = g.items[0];
    blocks.push({
      id: `class-${c.id ?? `${c.courseCode}-${c.section}`}-${g.start.getTime()}`,
      kind: "class",
      title: g.items.length > 1 ? groupTitle(g.items) : `${c.courseCode} sec ${c.section}${c.instructor ? ` · ${c.instructor}` : ""}`,
      startTime: g.start.toISOString(),
      endTime: g.end.toISOString(),
      status: "BLOCKED",
      classes: g.items.map((i) => ({
        courseCode: i.courseCode,
        courseName: i.courseName ?? "",
        section: i.section,
        instructor: i.instructor ?? null,
        facultyName: i.facultyName ?? null,
        enrollSeat: i.enrollSeat ?? null,
      })),
    });
  }
  for (const s of semesters) {
    for (const e of s.exams) {
      const iv = rangeInterval(e);
      for (let d = iv.start.getTime(); d < iv.end.getTime(); d += DAY) {
        blocks.push({ id: `exam-${s.id}-${d}`, kind: "exam", title: `ช่วงสอบ (${e.label})`, startTime: new Date(d).toISOString(), endTime: new Date(d + DAY).toISOString(), status: "BLOCKED" });
      }
    }
  }
  return blocks;
}
