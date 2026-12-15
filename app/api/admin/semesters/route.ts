import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSystemAdmin } from "@/lib/actor";
import { firstError } from "@/lib/validation";
import { semesterSchema } from "@/lib/semester-schema";

export async function GET() {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const semesters = await prisma.semester.findMany({
    include: { examPeriods: { orderBy: { startDate: "asc" } }, _count: { select: { classSessions: true } } },
    orderBy: [{ acadYear: "desc" }, { semester: "desc" }],
  });
  return NextResponse.json(semesters);
}

export async function POST(request: NextRequest) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const parsed = semesterSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 });
  const { exams, ...s } = parsed.data;
  try {
    const created = await prisma.semester.create({
      data: { ...(s as Required<typeof s>), examPeriods: { create: exams as Required<(typeof exams)[number]>[] } },
      include: { examPeriods: true },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (e: any) {
    if (e?.code === "P2002") return NextResponse.json({ error: "มีภาคเรียนนี้อยู่แล้ว" }, { status: 409 });
    throw e;
  }
}
