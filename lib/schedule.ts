import { prisma } from "@/lib/prisma";
import { bangkokISO } from "@/lib/format";
import { roomPlace } from "@/lib/room-code";

// Name only: /schedule is open without login (housekeeping staff have no accounts), so no emails.
const USER_PUBLIC = { select: { id: true, name: true } } as const;

/**
 * Active rooms that have PENDING/APPROVED bookings on a Bangkok day, with building/floor.
 * Null when `date` isn't YYYY-MM-DD.
 */
export async function loadSchedule(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const dayStart = new Date(bangkokISO(date, "00:00"));
  if (isNaN(dayStart.getTime())) return null;
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  const rooms = await prisma.room.findMany({
    where: { status: true },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      capacity: true,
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

  const withPlace = rooms.map((r) => ({ ...r, ...roomPlace(r) }));
  // Filters list every building/floor of active rooms, even on a day they have no bookings.
  const places = [...new Map(withPlace.map((r) => [`${r.building}|${r.floor}`, { building: r.building, floor: r.floor }])).values()];
  // Only rooms with bookings that day; empty rooms are noise for the walk-round.
  return { places, rooms: withPlace.filter((r) => r.bookings.length > 0) };
}
