import { describe, expect, it } from "vitest";
import {
  bookingOpenDate,
  classroomWindow,
  checkRoomRules,
  expandClassSessions,
  findSemester,
  type RuleContext,
  type SemesterInfo,
  type SessionPattern,
} from "@/lib/academic-calendar";

// @db.Date values come back from Prisma as UTC midnight of the calendar date.
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const bkk = (s: string) => new Date(`${s}+07:00`);

const sem: SemesterInfo = {
  id: "s1",
  startDate: d("2026-06-15"),
  endDate: d("2026-10-10"),
  exams: [{ label: "กลางภาค", startDate: d("2026-08-10"), endDate: d("2026-08-16") }],
};
const monClass: SessionPattern = {
  weekday: 1,
  startTime: "08:30",
  endTime: "10:55",
  courseCode: "AC914",
  section: 1,
  semesterId: "s1",
  roomId: "r1",
};

const ctx = (over: Partial<RuleContext["room"]> = {}, rest: Partial<RuleContext> = {}): RuleContext => ({
  room: { roomType: "CLASSROOM", status: true, bookable: true, roomAdminId: "admin1", approverIds: ["appr1"], ...over },
  semesters: [sem],
  closures: [],
  classes: expandClassSessions([monClass], [sem], bkk("2026-06-01T00:00"), bkk("2026-11-01T00:00")),
  now: bkk("2026-06-20T09:00"),
  ...rest,
});
const user = { id: "u1", role: "USER" };
const iv = (a: string, b: string) => ({ start: bkk(a), end: bkk(b) });

describe("calendar helpers", () => {
  it("booking opens 14 days after semester start", () => {
    expect(bookingOpenDate(sem).toISOString()).toBe(bkk("2026-06-29T00:00").toISOString());
  });
  it("findSemester includes the whole last day", () => {
    expect(findSemester([sem], bkk("2026-10-10T23:00"))?.id).toBe("s1");
    expect(findSemester([sem], bkk("2026-10-11T00:00"))).toBeNull();
  });
  it("expandClassSessions skips exam days", () => {
    const out = expandClassSessions([monClass], [sem], bkk("2026-08-03T00:00"), bkk("2026-08-25T00:00"));
    expect(out.map((o) => o.start.toISOString())).toEqual(
      ["2026-08-03T08:30", "2026-08-17T08:30", "2026-08-24T08:30"].map((s) => bkk(s).toISOString())
    );
    expect(out[0].end.toISOString()).toBe(bkk("2026-08-03T10:55").toISOString());
  });
});

describe("checkRoomRules", () => {
  it("USER before open date → 400", () => {
    expect(checkRoomRules(ctx(), iv("2026-06-20T13:00", "2026-06-20T14:00"), user)?.status).toBe(400);
  });
  it("USER in exam week → 403", () => {
    expect(checkRoomRules(ctx(), iv("2026-08-12T13:00", "2026-08-12T14:00"), user)?.status).toBe(403);
  });
  it("room admin in exam week → ok", () => {
    expect(checkRoomRules(ctx(), iv("2026-08-12T13:00", "2026-08-12T14:00"), { id: "admin1", role: "ROOM_ADMIN" })).toBeNull();
  });
  it("room approver in exam week → ok", () => {
    expect(checkRoomRules(ctx(), iv("2026-08-12T13:00", "2026-08-12T14:00"), { id: "appr1", role: "USER" })).toBeNull();
  });
  it("SYSTEM_ADMIN in exam week → ok", () => {
    expect(checkRoomRules(ctx(), iv("2026-08-12T13:00", "2026-08-12T14:00"), { id: "x", role: "SYSTEM_ADMIN" })).toBeNull();
  });
  it("overlapping class → 409 naming the course", () => {
    const r = checkRoomRules(ctx(), iv("2026-07-06T10:00", "2026-07-06T11:00"), user);
    expect(r?.status).toBe(409);
    expect(r?.error).toContain("AC914 sec 1");
  });
  it("free slot in term → ok", () => {
    expect(checkRoomRules(ctx(), iv("2026-07-06T11:00", "2026-07-06T12:00"), user)).toBeNull();
  });
  it("bookable=false on a meeting room → 403", () => {
    const r = checkRoomRules(ctx({ roomType: "MEETING", bookable: false }), iv("2026-07-06T11:00", "2026-07-06T12:00"), user);
    expect(r).toEqual({ status: 403, error: "ห้องนี้ปิดรับจองชั่วคราว" });
  });
  it("closure overlap → 409", () => {
    const r = checkRoomRules(
      ctx({ roomType: "MEETING" }, { closures: [{ startDate: d("2026-07-06"), endDate: d("2026-07-07") }] }),
      iv("2026-07-07T23:00", "2026-07-07T23:30"),
      user
    );
    expect(r).toEqual({ status: 409, error: "ห้องปิดปรับปรุง" });
  });
  it("checkRoomRules rejects booking that ends after semester end", () => {
    expect(checkRoomRules(ctx(), iv("2026-10-10T23:00", "2026-10-11T01:00"), user)?.status).toBe(400);
  });
  it("non-C room ignores semesters and classes", () => {
    expect(checkRoomRules(ctx({ roomType: "MEETING" }), iv("2026-06-15T09:00", "2026-06-15T10:00"), user)).toBeNull();
  });
  it("C room with no semester → 400", () => {
    expect(checkRoomRules(ctx({}, { semesters: [] }), iv("2026-07-06T11:00", "2026-07-06T12:00"), user)?.status).toBe(400);
  });
  it("inactive room → 404", () => {
    expect(checkRoomRules(ctx({ status: false }), iv("2026-07-06T11:00", "2026-07-06T12:00"), user)?.status).toBe(404);
  });
});

describe("classroomWindow", () => {
  it("before open date → starts at open date", () => {
    expect(classroomWindow([sem], bkk("2026-06-20T10:00"))).toEqual({
      from: "2026-06-29",
      to: "2026-10-10",
      exams: [{ label: "กลางภาค", from: "2026-08-10", to: "2026-08-16" }],
    });
  });
  it("mid-semester → starts today", () => {
    expect(classroomWindow([sem], bkk("2026-07-03T10:00"))).toMatchObject({ from: "2026-07-03", to: "2026-10-10" });
  });
  it("after semester → null", () => {
    expect(classroomWindow([sem], bkk("2026-10-11T10:00"))).toBeNull();
  });
});

describe("term-by-term booking", () => {
  const sem2: SemesterInfo = { id: "s2", startDate: d("2026-11-02"), endDate: d("2027-03-01"), exams: [] };
  const both = (now: string) => ({ ...ctx({}, { semesters: [sem, sem2] }), now: bkk(now) });
  it("next term is not bookable while the current term runs", () => {
    expect(checkRoomRules(both("2026-07-01T09:00"), iv("2026-12-01T13:00", "2026-12-01T14:00"), user)?.status).toBe(400);
  });
  it("current term still bookable", () => {
    expect(checkRoomRules(both("2026-07-01T09:00"), iv("2026-07-06T11:00", "2026-07-06T12:00"), user)).toBeNull();
  });
  it("next term opens once the current term has ended", () => {
    expect(checkRoomRules(both("2026-10-12T09:00"), iv("2026-12-01T13:00", "2026-12-01T14:00"), user)).toBeNull();
  });
});

describe("groupClasses", () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 15, h - 7, m));
  it("merges overlapping classes in the same room into one group with union span", async () => {
    const { groupClasses } = await import("../lib/academic-calendar");
    const g = groupClasses([
      { roomId: "r1", start: at(13), end: at(17, 55), courseCode: "GE403" },
      { roomId: "r1", start: at(11, 30), end: at(17, 55), courseCode: "BL201" },
      { roomId: "r2", start: at(13), end: at(14), courseCode: "X" },
      { roomId: "r1", start: at(18), end: at(19), courseCode: "Y" },
    ]);
    expect(g).toHaveLength(3);
    expect(g[0].items.map((i) => i.courseCode)).toEqual(["BL201", "GE403"]);
    expect(g[0].start).toEqual(at(11, 30));
    expect(g[0].end).toEqual(at(17, 55));
  });
});

describe("block course sessions", () => {
  it("expandClassSessions keeps only days inside the course's own range", () => {
    const block = { ...monClass, startDate: d("2026-07-06"), endDate: d("2026-07-13") };
    const out = expandClassSessions([block], [sem], bkk("2026-06-01T00:00"), bkk("2026-11-01T00:00"));
    expect(out.map((o) => o.start.toISOString())).toEqual(
      ["2026-07-06T08:30", "2026-07-13T08:30"].map((s) => bkk(s).toISOString())
    );
  });
});
