import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadActor } from "@/lib/actor";
import { loadSchedule } from "@/lib/schedule";

/** GET /api/bookings-schedule?date=YYYY-MM-DD. Same data as /api/schedule, for signed-in users anywhere (staff and EXTERNAL). */
export async function GET(request: NextRequest) {
  try {
    const actor = await loadActor((await getServerSession(authOptions)) as any);
    if (!actor) return NextResponse.json({ error: "ไม่ได้รับอนุญาต" }, { status: 401 });

    const schedule = await loadSchedule(request.nextUrl.searchParams.get("date") ?? "");
    if (!schedule) return NextResponse.json({ error: "วันที่ไม่ถูกต้อง" }, { status: 400 });
    return NextResponse.json(schedule);
  } catch (error) {
    console.error("Error fetching schedule:", error);
    return NextResponse.json({ error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" }, { status: 500 });
  }
}
