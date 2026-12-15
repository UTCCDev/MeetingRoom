import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { firstError } from "@/lib/validation";
import { semesterSchema } from "@/lib/semester-schema";
import { requireSystemAdmin } from "@/lib/actor";

type Ctx = { params: Promise<{ id: string }> };

// PUT replaces the semester's dates and its whole list of exam periods.
export async function PUT(request: NextRequest, { params }: Ctx) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const { id } = await params;
  const parsed = semesterSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 });
  const { exams, ...s } = parsed.data;
  try {
    const [, updated] = await prisma.$transaction([
      prisma.examPeriod.deleteMany({ where: { semesterId: id } }),
      prisma.semester.update({
        where: { id },
        data: { ...(s as Required<typeof s>), examPeriods: { create: exams as Required<(typeof exams)[number]>[] } },
        include: { examPeriods: true },
      }),
    ]);
    return NextResponse.json(updated);
  } catch (e: any) {
    if (e?.code === "P2002") return NextResponse.json({ error: "มีภาคเรียนนี้อยู่แล้ว" }, { status: 409 });
    if (e?.code === "P2025") return NextResponse.json({ error: "ไม่พบภาคเรียน" }, { status: 404 });
    throw e;
  }
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const { id } = await params;
  await prisma.semester.delete({ where: { id } }).catch(() => null);
  return NextResponse.json({ ok: true });
}
