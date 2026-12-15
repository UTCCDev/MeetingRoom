import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  booking: { findMany: vi.fn() },
  room: { findMany: vi.fn() },
  semester: { findMany: vi.fn() },
  classSession: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "sa" } })) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
import { GET } from "@/app/api/admin/reports/route";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const room = { id: "r", code: "C210401", name: "21401", description: null };
const call = (q: string) => GET({ nextUrl: new URL(`http://x/api/admin/reports?${q}`) } as any);

beforeEach(() => {
  prisma.user.findUnique.mockResolvedValue({ id: "sa", role: "SYSTEM_ADMIN", active: true });
  prisma.booking.findMany.mockResolvedValue([
    { startTime: new Date("2026-08-04T09:00:00+07:00"), endTime: new Date("2026-08-04T11:00:00+07:00"), attendees: 10, room, department: { id: "d", name: "กองอาคาร" }, user: { department: null } },
  ]);
  prisma.room.findMany.mockResolvedValue([room]);
  prisma.semester.findMany.mockResolvedValue([
    { id: "s", startDate: d("2026-06-15"), endDate: d("2026-10-10"), examPeriods: [{ label: "กลางภาค", startDate: d("2026-08-10"), endDate: d("2026-08-16") }] },
  ]);
  prisma.classSession.findMany.mockResolvedValue([
    { weekday: 1, startTime: "08:30", endTime: "10:55", courseCode: "AC914", section: 1, semesterId: "s", roomId: "r", enrollSeat: 40, facultyName: "คณะบริหารธุรกิจ" },
  ]);
});

describe("GET /api/admin/reports with classes", () => {
  it("adds class rows next to booking rows", async () => {
    const res = await call("from=2026-08-03&to=2026-08-09");
    const { rows } = await res.json();
    const cls = rows.find((r: any) => r.source === "class");
    const bk = rows.find((r: any) => r.source !== "class");
    expect(bk).toMatchObject({ bookings: 1, minutes: 120 });
    expect(cls).toMatchObject({ roomId: "r", bookings: 1, minutes: 145, attendees: 40, departmentName: "คณะบริหารธุรกิจ" });
  });
  it("exam week yields no class rows", async () => {
    const { rows } = await (await call("from=2026-08-10&to=2026-08-16")).json();
    expect(rows.filter((r: any) => r.source === "class")).toHaveLength(0);
  });
});
