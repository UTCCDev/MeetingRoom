import { NextRequest, NextResponse } from "next/server";
import { loadSchedule } from "@/lib/schedule";

/**
 * GET /api/schedule?date=YYYY-MM-DD
 * For housekeeping staff checking rooms are used as booked. Open without login: the web server
 * must limit this path and /schedule to the campus network. Signed-in users use /api/bookings-schedule.
 */
export async function GET(request: NextRequest) {
  try {
    const schedule = await loadSchedule(request.nextUrl.searchParams.get("date") ?? "");
    if (!schedule) return NextResponse.json({ error: "วันที่ไม่ถูกต้อง" }, { status: 400 });
    return NextResponse.json(schedule);
  } catch (error) {
    console.error("Error fetching schedule:", error);
    return NextResponse.json({ error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" }, { status: 500 });
  }
}
