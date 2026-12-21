import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { bangkokISO } from "@/lib/format";
import { roomPlace } from "@/lib/room-code";
import { loadClasses } from "@/lib/academic-data";
import { groupClasses } from "@/lib/academic-calendar";

// Name only: the page is open without login (housekeeping staff have no accounts), so no emails.
const USER_PUBLIC = { select: { id: true, name: true } } as const;

/**
 * GET /api/schedule?date=YYYY-MM-DD
 * Active rooms that have PENDING/APPROVED bookings that day, with building/floor,
 * for housekeeping staff checking rooms are used as booked. Open without login.
 */
export async function GET(request: NextRequest) {
  try {
    const date = request.nextUrl.searchParams.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "วันที่ไม่ถูกต้อง" }, { status: 400 });
    }
    const dayStart = new Date(bangkokISO(date, "00:00"));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const rooms = await prisma.room.findMany({
      where: { status: true },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        capacity: true,
        roomType: true,
        bookings: {
          where: { status: { in: ["PENDING", "APPROVED"] }, startTime: { lt: dayEnd }, endTime: { gt: dayStart } },
          select: {
            id: true,
            title: true,
            description: true,
            startTime: true,
            endTime: true,
            status: true,
            attendees: true,
            user: USER_PUBLIC,
            bookedFor: USER_PUBLIC,
            department: { select: { name: true } },
          },
          orderBy: { startTime: "asc" },
        },
      },
      orderBy: [{ code: "asc" }, { name: "asc" }],
    });

    // Registrar class periods show as status CLASS entries next to bookings.
    const classRoomIds = rooms.filter((r) => r.roomType === "CLASSROOM").map((r) => r.id);
    const classes = classRoomIds.length ? await loadClasses(classRoomIds, dayStart, dayEnd) : [];
    const withPlace = rooms.map((r) => {
      // Overlapping classes in one room are combined classes (เรียนร่วม): one entry, each course listed in `classes`.
      const own = groupClasses(classes.filter((c) => c.roomId === r.id)).map((g) => {
        const c = g.items[0];
        const joined = (xs: (string | null | undefined)[]) => [...new Set(xs.filter(Boolean))].join(", ") || null;
        return {
          id: `class-${c.id ?? `${c.courseCode}-${c.section}`}-${g.start.getTime()}`,
          title: g.items.length > 1 ? `เรียนร่วม ${g.items.length} วิชา` : `${c.courseCode} sec ${c.section} ${c.courseName ?? ""}`.trim(),
          description: null,
          startTime: g.start,
          endTime: g.end,
          status: "CLASS",
          attendees: 0,
          user: joined(g.items.map((i) => i.instructor)) ? { id: "", name: joined(g.items.map((i) => i.instructor))! } : null,
          bookedFor: null,
          department: joined(g.items.map((i) => i.facultyName)) ? { name: joined(g.items.map((i) => i.facultyName))! } : null,
          classes:
            g.items.length > 1
              ? g.items.map((i) => ({
                  courseCode: i.courseCode,
                  section: i.section,
                  courseName: i.courseName ?? null,
                  instructor: i.instructor ?? null,
                  facultyName: i.facultyName ?? null,
                  enrollSeat: i.enrollSeat ?? null,
                  startTime: i.start,
                  endTime: i.end,
                }))
              : undefined,
        };
      });
      const bookings = [...r.bookings, ...own].sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      return { ...r, bookings, ...roomPlace(r) };
    });
    // Filters list every building/floor of active rooms, even on a day they have no bookings.
    const places = [...new Map(withPlace.map((r) => [`${r.building}|${r.floor}`, { building: r.building, floor: r.floor }])).values()];
    // Only rooms with bookings that day; empty rooms are noise for the walk-round.
    return NextResponse.json({ places, rooms: withPlace.filter((r) => r.bookings.length > 0) });
  } catch (error) {
    console.error("Error fetching schedule:", error);
    return NextResponse.json({ error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" }, { status: 500 });
  }
}
