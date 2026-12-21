import { NextRequest, NextResponse } from "next/server";
import { bangkokISO } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { bookingOpenDate, currentSemester, examAt, findSemester, rangeInterval } from "@/lib/academic-calendar";
import { loadClasses, loadClosures, loadSemesters } from "@/lib/academic-data";

/**
 * GET /api/rooms/blocks?date=YYYY-MM-DD → { [roomId]: { startTime, endTime, kind, label }[] }
 * Busy time that isn't a booking (class periods, exam days in classrooms, repair closures),
 * so the room search can treat it as unavailable. Public, like GET /api/rooms.
 */
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "วันที่ไม่ถูกต้อง" }, { status: 400 });
  const from = new Date(bangkokISO(date, "00:00"));
  const to = new Date(from.getTime() + 86_400_000);

  type Block = { startTime: Date; endTime: Date; kind: "class" | "exam" | "closure" | "closed"; label: string };
  const out: Record<string, Block[]> = {};
  const add = (roomId: string, b: Block) => (out[roomId] ??= []).push(b);

  const now = new Date();
  const semesters = await loadSemesters(now < from ? now : from, to);
  const [classes, closures] = await Promise.all([loadClasses(null, from, to, semesters), loadClosures(null, from, to)]);
  for (const c of classes) add(c.roomId, { startTime: c.start, endTime: c.end, kind: "class", label: `${c.courseCode} sec ${c.section}` });
  for (const c of closures) {
    const iv = rangeInterval(c);
    add(c.roomId, { startTime: iv.start, endTime: iv.end, kind: "closure", label: "ปิดปรับปรุง" });
  }

  // Classrooms all day: exam days, or days outside the booking window (no semester / first 2 weeks).
  const sem = findSemester(semesters, from);
  const exam = sem ? examAt(sem, { start: from, end: to }) : null;
  const current = currentSemester(semesters, now);
  const closedLabel = !sem
    ? "นอกภาคเรียน ไม่เปิดให้จอง"
    : !current || current.id !== sem.id
    ? "ยังไม่เปิดให้จอง (จองได้เฉพาะภาคเรียนปัจจุบัน)"
    : from < bookingOpenDate(sem)
    ? "ยังไม่เปิดให้จอง (2 สัปดาห์แรกของภาคเรียน)"
    : exam
    ? `ช่วง${exam.label} ไม่เปิดให้จอง`
    : null;
  if (closedLabel) {
    const rooms = await prisma.room.findMany({ where: { roomType: "CLASSROOM", status: true }, select: { id: true } });
    for (const r of rooms) add(r.id, { startTime: from, endTime: to, kind: exam ? "exam" : "closed", label: closedLabel });
  }
  return NextResponse.json(out);
}
