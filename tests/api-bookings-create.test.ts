import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  room: { findUnique: vi.fn() },
  booking: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  semester: { findMany: vi.fn() },
  classSession: { findMany: vi.fn() },
  roomClosure: { findMany: vi.fn() },
}));
const session = vi.hoisted(() => ({ value: { user: { id: "u1" } } as any }));
const email = vi.hoisted(() => ({ sendApprovalRequest: vi.fn(async () => {}) }));
const approval = vi.hoisted(() => ({ onBookingApproved: vi.fn(async () => {}) }));

vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => session.value) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/email", () => email);
vi.mock("@/lib/booking-approval", () => approval);

import { POST } from "@/app/api/bookings/route";

type U = { id: string; role?: string; active?: boolean; isPresidentApprover?: boolean; autoApproveBooking?: boolean; departmentId?: string | null };
let users: Record<string, U>;
const user = (u: U) => ({ role: "USER", active: true, isPresidentApprover: false, autoApproveBooking: false, departmentId: "d1", name: u.id, email: `${u.id}@utcc.ac.th`, ...u });

const room = (over = {}) => ({
  id: "r1",
  name: "ห้อง A",
  capacity: 20,
  status: true,
  bookable: true,
  roomType: "MEETING",
  roomAdminId: "admin1",
  requiresPresidentApproval: false,
  roomAdmin: { id: "admin1", email: "admin1@utcc.ac.th" },
  approvers: [],
  allowedDepartments: [],
  ...over,
});

const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const body = (over = {}) => ({ roomId: "r1", title: "ประชุม", attendees: 5, startTime: future(24), endTime: future(25), ...over });
const call = (b: unknown) =>
  POST(new Request("http://x/api/bookings", { method: "POST", body: JSON.stringify(b) }) as any);

beforeEach(() => {
  vi.clearAllMocks();
  users = { u1: user({ id: "u1" }), u2: user({ id: "u2" }) };
  prisma.user.findUnique.mockImplementation(async ({ where }: any) => (users[where.id] ? user(users[where.id]) : null));
  prisma.user.findMany.mockResolvedValue([{ email: "pres@utcc.ac.th" }]);
  prisma.room.findUnique.mockResolvedValue(room());
  prisma.booking.findFirst.mockResolvedValue(null);
  prisma.semester.findMany.mockResolvedValue([]);
  prisma.classSession.findMany.mockResolvedValue([]);
  prisma.roomClosure.findMany.mockResolvedValue([]);
  prisma.booking.create.mockImplementation(async ({ data }: any) => ({ id: "b1", ...data, user: { name: "u1" } }));
});

const created = () => prisma.booking.create.mock.calls[0][0].data;

describe("POST /api/bookings", () => {
  it("plain USER creates PENDING and notifies the room admin", async () => {
    const res = await call(body());
    expect(res.status).toBe(201);
    expect(created().status).toBe("PENDING");
    expect((email.sendApprovalRequest.mock.calls[0] as any[])[0]).toEqual(["admin1@utcc.ac.th"]);
    expect(approval.onBookingApproved).not.toHaveBeenCalled();
  });

  it("booker with autoApproveBooking is APPROVED immediately", async () => {
    users.u1.autoApproveBooking = true;
    await call(body());
    expect(created()).toMatchObject({ status: "APPROVED", autoApproved: true, approvedById: "u1" });
    expect(approval.onBookingApproved).toHaveBeenCalledWith("b1");
  });

  it("beneficiary with autoApproveBooking makes it APPROVED", async () => {
    users.u2.autoApproveBooking = true;
    await call(body({ bookedForId: "u2" }));
    expect(created()).toMatchObject({ status: "APPROVED", bookedForId: "u2" });
  });

  it("president room: booker with both flags is APPROVED", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ requiresPresidentApproval: true }));
    Object.assign(users.u1, { role: "ROOM_ADMIN", autoApproveBooking: true, isPresidentApprover: true });
    await call(body());
    expect(created().status).toBe("APPROVED");
  });

  it("president room: auto flag only stays PENDING and notifies president approvers", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ requiresPresidentApproval: true }));
    users.u1.autoApproveBooking = true;
    await call(body());
    expect(created().status).toBe("PENDING");
    expect((email.sendApprovalRequest.mock.calls[0] as any[])[0]).toEqual(["pres@utcc.ac.th"]);
  });

  it("president room with no president approver logs a warning", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ requiresPresidentApproval: true }));
    prisma.user.findMany.mockResolvedValue([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await call(body());
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("president approver"));
    warn.mockRestore();
  });

  it("auto-approved booking still gets 409 on overlap", async () => {
    users.u1.autoApproveBooking = true;
    prisma.booking.findFirst.mockResolvedValue({ id: "other" });
    const res = await call(body());
    expect(res.status).toBe(409);
    expect(prisma.booking.create).not.toHaveBeenCalled();
  });

  it("unknown beneficiary → 400 on bookedForId", async () => {
    const res = await call(body({ bookedForId: "ghost" }));
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("bookedForId");
  });

  it("inactive beneficiary → 400", async () => {
    users.u2.active = false;
    const res = await call(body({ bookedForId: "u2" }));
    expect(res.status).toBe(400);
  });

  it("booking for yourself stores no beneficiary", async () => {
    await call(body({ bookedForId: "u1" }));
    expect(created().bookedForId).toBeNull();
  });

  it("restricted room rejects other departments → 403", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ allowedDepartments: [{ id: "d9" }] }));
    expect((await call(body())).status).toBe(403);
    expect(prisma.booking.create).not.toHaveBeenCalled();
  });

  it("restricted room accepts a listed department; system admin is exempt", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ allowedDepartments: [{ id: "d1" }] }));
    expect((await call(body())).status).toBe(201);
    prisma.room.findUnique.mockResolvedValue(room({ allowedDepartments: [{ id: "d9" }] }));
    Object.assign(users.u1, { role: "SYSTEM_ADMIN" });
    expect((await call(body())).status).toBe(201);
  });
});

describe("POST /api/bookings — classroom & room gates", () => {
  const bkk = (x: string) => new Date(`${x}+07:00`).toISOString();
  const day = (x: string) => new Date(`${x}T00:00:00Z`);
  // Semester around "now" so the booking is in the future: start 30 days ago, exam = 10 days from now.
  const now = new Date();
  const iso = (off: number) => new Date(now.getTime() + off * 86_400_000).toISOString().slice(0, 10);
  const semester = {
    id: "s1",
    startDate: day(iso(-30)),
    endDate: day(iso(90)),
    examPeriods: [{ label: "กลางภาค", startDate: day(iso(10)), endDate: day(iso(12)) }],
  };
  const cRoom = room({ roomType: "CLASSROOM", bookable: true, autoApprove: true, capacity: 0 });
  const at = (off: number, h1: string, h2: string) => ({ startTime: bkk(`${iso(off)}T${h1}`), endTime: bkk(`${iso(off)}T${h2}`) });
  const weekdayOf = (off: number) => new Date(`${iso(off)}T12:00:00+07:00`).getUTCDay();

  beforeEach(() => {
    prisma.semester.findMany.mockResolvedValue([semester]);
    prisma.room.findUnique.mockResolvedValue(cRoom);
  });

  it("bookable=false → 403", async () => {
    prisma.room.findUnique.mockResolvedValue(room({ bookable: false }));
    const res = await call(body());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("ห้องนี้ปิดรับจองชั่วคราว");
  });
  it("C room clashing a class → 409", async () => {
    prisma.classSession.findMany.mockResolvedValue([
      { weekday: weekdayOf(3), startTime: "08:30", endTime: "10:55", courseCode: "AC914", section: 1, semesterId: "s1", roomId: "r1" },
    ]);
    const res = await call(body(at(3, "09:00", "10:00")));
    expect(res.status).toBe(409);
  });
  it("C room before booking opens → 400", async () => {
    prisma.semester.findMany.mockResolvedValue([{ ...semester, startDate: day(iso(-5)) }]);
    expect((await call(body(at(3, "13:00", "14:00")))).status).toBe(400);
  });
  it("C room by USER in exam week → 403", async () => {
    expect((await call(body(at(11, "13:00", "14:00")))).status).toBe(403);
  });
  it("C room by room admin in exam week → 201", async () => {
    users.admin1 = user({ id: "admin1", role: "ROOM_ADMIN" });
    session.value = { user: { id: "admin1" } };
    const res = await call(body(at(11, "13:00", "14:00")));
    session.value = { user: { id: "u1" } };
    expect(res.status).toBe(201);
  });
  it("C room free slot → 201 APPROVED, capacity 0 means unknown", async () => {
    const res = await call(body({ ...at(3, "13:00", "14:00"), attendees: 40 }));
    expect(res.status).toBe(201);
    expect(created().status).toBe("APPROVED");
  });
});
