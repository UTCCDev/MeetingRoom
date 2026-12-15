import { NextRequest, NextResponse } from "next/server";
import { requireSystemAdmin } from "@/lib/actor";
import { syncTimetable } from "@/lib/registrar";

// POST: pull the registrar timetable for this semester and replace its class sessions.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireSystemAdmin();
  if (denied) return denied;
  const { id } = await params;
  try {
    return NextResponse.json(await syncTimetable(id));
  } catch (error: any) {
    console.error("timetable sync failed", error);
    return NextResponse.json({ error: error?.message || "ซิงก์ตารางเรียนไม่สำเร็จ" }, { status: 502 });
  }
}
