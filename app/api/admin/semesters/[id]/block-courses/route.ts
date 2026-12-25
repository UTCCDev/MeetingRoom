import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSystemAdmin } from "@/lib/actor";
import { firstError } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const bodySchema = z.object({
  ranges: z
    .array(
      z.object({
        courseCode: z.string().trim().toUpperCase().min(1, "กรุณาระบุรหัสวิชา").max(20),
        section: z.number().int().min(0).max(999).nullable(),
        startDate: ymd,
        endDate: ymd,
      })
    )
    .max(2000),
});
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);

async function list(semesterId: string) {
  const [ranges, sessions] = await Promise.all([
    prisma.courseDateRange.findMany({ where: { semesterId }, orderBy: [{ startDate: "asc" }, { courseCode: "asc" }] }),
    prisma.classSession.findMany({ where: { semesterId }, select: { courseCode: true, section: true } }),
  ]);
  // How many weekly sessions from the registrar each range covers: 0 = typo or not in the API.
  return ranges.map((r: any) => ({
    ...r,
    sessions: sessions.filter((s: any) => s.courseCode === r.courseCode && (r.section == null || s.section === r.section)).length,
  }));
}

export async function GET(_request: NextRequest, { params }: Ctx) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const { id } = await params;
  return NextResponse.json(await list(id));
}

// POST replaces the semester's whole list and applies it to the synced sessions right away.
export async function POST(request: NextRequest, { params }: Ctx) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 });

  const sem = await prisma.semester.findUnique({ where: { id } });
  if (!sem) return NextResponse.json({ error: "ไม่พบภาคเรียน" }, { status: 404 });
  const semStart = sem.startDate.toISOString().slice(0, 10);
  const semEnd = sem.endDate.toISOString().slice(0, 10);
  const seen = new Set<string>();
  for (const r of parsed.data.ranges) {
    const label = `${r.courseCode}${r.section != null ? ` กลุ่ม ${r.section}` : ""}`;
    if (r.endDate < r.startDate) return NextResponse.json({ error: `${label}: วันสิ้นสุดก่อนวันเริ่ม` }, { status: 400 });
    if (r.startDate < semStart || r.endDate > semEnd)
      return NextResponse.json({ error: `${label}: ช่วงเรียนต้องอยู่ภายในภาคเรียน` }, { status: 400 });
    const key = `${r.courseCode}|${r.section}`;
    if (seen.has(key)) return NextResponse.json({ error: `${label} ซ้ำกัน` }, { status: 400 });
    seen.add(key);
  }

  // All-section ranges first so a section-specific range overrides them.
  const ordered = [...parsed.data.ranges].sort((a, b) => Number(a.section != null) - Number(b.section != null));
  await prisma.$transaction([
    prisma.courseDateRange.deleteMany({ where: { semesterId: id } }),
    prisma.courseDateRange.createMany({
      data: ordered.map((r) => ({
        semesterId: id,
        courseCode: r.courseCode as string,
        section: r.section ?? null,
        startDate: asDate(r.startDate as string),
        endDate: asDate(r.endDate as string),
      })),
    }),
    prisma.classSession.updateMany({ where: { semesterId: id }, data: { startDate: null, endDate: null } }),
    ...ordered.map((r) =>
      prisma.classSession.updateMany({
        where: { semesterId: id, courseCode: r.courseCode, ...(r.section != null ? { section: r.section } : {}) },
        data: { startDate: asDate(r.startDate), endDate: asDate(r.endDate) },
      })
    ),
  ]);
  return NextResponse.json(await list(id));
}
