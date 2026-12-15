import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  semester: { findMany: vi.fn() },
  classSession: { findMany: vi.fn() },
  roomClosure: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma }));
import { roomBlocks } from "@/lib/room-blocks";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const bkk = (s: string) => new Date(`${s}+07:00`);

beforeEach(() => {
  prisma.semester.findMany.mockResolvedValue([
    { id: "s", startDate: d("2026-06-15"), endDate: d("2026-10-10"), examPeriods: [{ label: "กลางภาค", startDate: d("2026-08-10"), endDate: d("2026-08-16") }] },
  ]);
  prisma.classSession.findMany.mockResolvedValue([
    { weekday: 1, startTime: "08:30", endTime: "10:55", courseCode: "AC914", section: 1, semesterId: "s", roomId: "r" },
  ]);
  prisma.roomClosure.findMany.mockResolvedValue([]);
});

describe("roomBlocks", () => {
  it("returns a class block on a Monday and none in exam week", async () => {
    const b = await roomBlocks({ id: "r", roomType: "CLASSROOM" }, bkk("2026-08-03T00:00"), bkk("2026-08-17T00:00"));
    const classes = b.filter((x) => x.kind === "class");
    expect(classes.map((c) => c.startTime)).toEqual([bkk("2026-08-03T08:30").toISOString()]);
    expect(b.filter((x) => x.kind === "exam")).toHaveLength(7);
  });
  it("meeting rooms get closures only", async () => {
    prisma.roomClosure.findMany.mockResolvedValue([{ id: "c", roomId: "r", startDate: d("2026-08-04"), endDate: d("2026-08-04"), reason: "แอร์" }]);
    const b = await roomBlocks({ id: "r", roomType: "MEETING" }, bkk("2026-08-03T00:00"), bkk("2026-08-17T00:00"));
    expect(b).toEqual([expect.objectContaining({ kind: "closure", startTime: bkk("2026-08-04T00:00").toISOString() })]);
  });
});
