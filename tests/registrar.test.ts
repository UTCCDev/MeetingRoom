import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => {
  const p: any = {
    semester: { findUnique: vi.fn(), update: vi.fn() },
    room: { findMany: vi.fn(), update: vi.fn() },
    classSession: { deleteMany: vi.fn(), createMany: vi.fn(), count: vi.fn(async () => 5) },
    booking: { findMany: vi.fn() },
    courseDateRange: { findMany: vi.fn(async () => []) },
  };
  p.$transaction = vi.fn(async (ops: any) => (Array.isArray(ops) ? Promise.all(ops) : ops(p)));
  return p;
});
const email = vi.hoisted(() => ({ sendClassConflictNotice: vi.fn(async () => {}) }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/email", () => email);

import { parseTimetableRow, syncTimetable } from "@/lib/registrar";

const row = (over: any = {}) => ({
  FACULTYNAME: "คณะบริหารธุรกิจ",
  COURSECODE: "AC914",
  COURSENAMEENG: "หลักการบัญชี",
  SECTION: 1,
  Instructure_Name: "อาจารย์เมธัส  คลีเมนทส์",
  weekcall: "THU",
  ROOMCODE: "5703",
  "systimeslot.timeof": "11:30:00",
  "systimeslot_1.timeof": "13:55:00",
  ENROLLSEAT: 92,
  ...over,
});
const okFetch = (rows: any[]) =>
  vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 200, count: rows.length, data: rows }) })) as any;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.REGISTRAR_API_KEY = "test-key";
  prisma.semester.findUnique.mockResolvedValue({
    id: "s1",
    acadYear: 2569,
    semester: 1,
    startDate: new Date("2026-06-15T00:00:00Z"),
    endDate: new Date("2026-10-10T00:00:00Z"),
    examPeriods: [],
  });
  prisma.room.findMany.mockResolvedValue([
    { id: "r5703", registrarRoomCode: "5703", capacity: 0, status: true, roomAdmin: { email: "a@x" } },
    { id: "r1402", registrarRoomCode: "1402", capacity: 80, status: false, roomAdmin: { email: "a@x" } },
  ]);
  prisma.booking.findMany.mockResolvedValue([]);
});

describe("parseTimetableRow", () => {
  it("parses the sample row", () => {
    expect(parseTimetableRow(row())).toMatchObject({
      roomCode: "5703",
      weekday: 4,
      startTime: "11:30",
      endTime: "13:55",
      courseCode: "AC914",
      section: 1,
      enrollSeat: 92,
    });
  });
  it("rejects rows without room or time", () => {
    expect(parseTimetableRow(row({ ROOMCODE: null }))).toBeNull();
    expect(parseTimetableRow(row({ weekcall: "XYZ" }))).toBeNull();
  });
});

describe("syncTimetable", () => {
  it("imports matched rows, reports unmatched, matches closed rooms", async () => {
    const f = okFetch([row(), row({ ROOMCODE: "1402", SECTION: 8 }), row({ ROOMCODE: "9999" })]);
    const rep = await syncTimetable("s1", f);
    expect(f.mock.calls[0][0]).toContain("acad_year=2569&semester=1");
    expect(f.mock.calls[0][1].headers["x-api-key"]).toBe("test-key");
    expect(rep.imported).toBe(2);
    expect(rep.unmatched).toEqual([{ roomCode: "9999", rows: 1 }]);
    expect(prisma.classSession.deleteMany).toHaveBeenCalledWith({ where: { semesterId: "s1" } });
    expect(prisma.classSession.createMany.mock.calls[0][0].data).toHaveLength(2);
  });
  it("fills capacity 0 with max ENROLLSEAT, leaves others", async () => {
    await syncTimetable("s1", okFetch([row({ ENROLLSEAT: 50 }), row({ ENROLLSEAT: 92, SECTION: 2 }), row({ ROOMCODE: "1402", ENROLLSEAT: 120 })]));
    expect(prisma.room.update).toHaveBeenCalledTimes(1);
    expect(prisma.room.update).toHaveBeenCalledWith({ where: { id: "r5703" }, data: { capacity: 92 } });
  });
  it("sync keeps existing sessions when fetch fails", async () => {
    const bad = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as any;
    await expect(syncTimetable("s1", bad)).rejects.toThrow();
    expect(prisma.classSession.deleteMany).not.toHaveBeenCalled();
  });
  it("reports bookings that clash with new classes and emails the room admin", async () => {
    prisma.booking.findMany.mockResolvedValue([
      { id: "b1", roomId: "r5703", title: "ติว", startTime: new Date("2026-07-02T12:00:00+07:00"), endTime: new Date("2026-07-02T13:00:00+07:00") },
    ]);
    const rep = await syncTimetable("s1", okFetch([row()]));
    expect(rep.conflicts).toEqual([expect.objectContaining({ bookingId: "b1", courseCode: "AC914" })]);
    expect(email.sendClassConflictNotice).toHaveBeenCalledTimes(1);
  });
});

describe("syncTimetable empty result", () => {
  it("refuses to wipe existing sessions when nothing matched", async () => {
    await expect(syncTimetable("s1", okFetch([]))).rejects.toThrow();
    expect(prisma.classSession.deleteMany).not.toHaveBeenCalled();
  });
  it("force=true allows clearing", async () => {
    await syncTimetable("s1", okFetch([]), { force: true });
    expect(prisma.classSession.deleteMany).toHaveBeenCalled();
  });
});

describe("co-taught classes", () => {
  it("merges rows that differ only by instructor", async () => {
    const rep = await syncTimetable(
      "s1",
      okFetch([row({ Instructure_Name: "อ.ก" }), row({ Instructure_Name: "อ.ข" }), row({ SECTION: 2, Instructure_Name: "อ.ค" })])
    );
    const data = prisma.classSession.createMany.mock.calls[0][0].data;
    expect(rep.imported).toBe(2);
    expect(data).toHaveLength(2);
    expect(data.find((x: any) => x.section === 1).instructor).toBe("อ.ก, อ.ข");
  });
});

describe("cross-listed classes", () => {
  it("keeps combined classes with different codes as separate sessions", async () => {
    await syncTimetable("s1", okFetch([row({ COURSECODE: "GE072", ENROLLSEAT: 3 }), row({ COURSECODE: "GE5072", ENROLLSEAT: 50 }), row({ COURSECODE: "BL201", COURSENAMEENG: "อื่น" })]));
    const data = prisma.classSession.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(3);
    expect(data.map((d: { courseCode: string }) => d.courseCode)).toEqual(["GE072", "GE5072", "BL201"]);
  });
});

describe("syncTimetable block courses", () => {
  it("narrows matching sessions to the saved date range, exact section first", async () => {
    const jan12 = new Date("2026-07-01T00:00:00Z");
    const jan22 = new Date("2026-07-10T00:00:00Z");
    prisma.courseDateRange.findMany.mockResolvedValueOnce([
      { courseCode: "AC914", section: null, startDate: new Date("2026-08-01T00:00:00Z"), endDate: new Date("2026-08-10T00:00:00Z") },
      { courseCode: "AC914", section: 2, startDate: jan12, endDate: jan22 },
    ]);
    const r = await syncTimetable("s1", okFetch([row(), row({ SECTION: 2 }), row({ COURSECODE: "BA103" })]));
    const data = prisma.classSession.createMany.mock.calls[0][0].data;
    expect(data.find((d: any) => d.section === 2)).toMatchObject({ startDate: jan12, endDate: jan22 });
    expect(data.find((d: any) => d.courseCode === "AC914" && d.section === 1).startDate.toISOString()).toBe("2026-08-01T00:00:00.000Z");
    expect(data.find((d: any) => d.courseCode === "BA103")).toMatchObject({ startDate: null, endDate: null });
    expect(r.blockCourses).toBe(2);
  });
});
