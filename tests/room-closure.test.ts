import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  room: { findUnique: vi.fn(), findMany: vi.fn() },
  roomClosure: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
  booking: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  user: { findUnique: vi.fn() },
  semester: { findMany: vi.fn() },
  classSession: { findMany: vi.fn() },
}));
const email = vi.hoisted(() => ({
  sendApprovalRequest: vi.fn(async () => {}),
  sendBookingMoved: vi.fn(async () => {}),
  sendBookingCancelledForRepair: vi.fn(async () => {}),
}));
const cal = vi.hoisted(() => ({ isRoomCalendarConfigured: vi.fn(() => false), createRoomEvent: vi.fn(), deleteRoomEvent: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/email", () => email);
vi.mock("@/lib/room-calendar", () => cal);

import { cancelForRepair, createClosure, moveBooking } from "@/lib/room-closure";

const admin = { id: "admin1", role: "ROOM_ADMIN" } as any;
const room = (id: string, over: any = {}) => ({
  id,
  name: `ห้อง ${id}`,
  code: id,
  roomType: "MEETING",
  status: true,
  bookable: true,
  capacity: 20,
  roomAdminId: "admin1",
  autoApprove: false,
  requiresPresidentApproval: false,
  calendarEmail: null,
  approvers: [],
  roomAdmin: { email: "admin1@x" },
  ...over,
});
const booking = {
  id: "b1",
  roomId: "A",
  title: "ประชุม",
  attendees: 10,
  status: "APPROVED",
  graphEventId: null,
  startTime: new Date("2027-01-05T09:00:00+07:00"),
  endTime: new Date("2027-01-05T10:00:00+07:00"),
  userId: "u",
  bookedForId: null,
  departmentId: null,
  user: { name: "u", email: "u@x", role: "USER", departmentId: "d1" },
  bookedFor: null,
  room: room("A"),
};

beforeEach(() => {
  vi.clearAllMocks();
  prisma.semester.findMany.mockResolvedValue([]);
  prisma.classSession.findMany.mockResolvedValue([]);
  prisma.roomClosure.findMany.mockResolvedValue([]);
  prisma.booking.findFirst.mockResolvedValue(null);
  prisma.booking.findUnique.mockResolvedValue(booking);
  prisma.roomClosure.findFirst.mockResolvedValue(null);
  prisma.booking.update.mockImplementation(async ({ data }: any) => ({ ...booking, ...data }));
});

describe("createClosure", () => {
  it("returns bookings that overlap the closure", async () => {
    prisma.room.findUnique.mockResolvedValue(room("A"));
    prisma.roomClosure.create.mockResolvedValue({ id: "c1" });
    prisma.booking.findMany.mockResolvedValue([booking]);
    const r = await createClosure("A", { startDate: "2027-01-05", endDate: "2027-01-06", reason: "แอร์เสีย" }, admin);
    expect(r).toMatchObject({ ok: true, affected: [booking] });
    const where = prisma.booking.findMany.mock.calls[0][0].where;
    expect(where.startTime.lt.toISOString()).toBe(new Date("2027-01-07T00:00:00+07:00").toISOString());
  });
  it("USER cannot create closure → 403", async () => {
    prisma.room.findUnique.mockResolvedValue(room("A"));
    const r = await createClosure("A", { startDate: "2027-01-05", endDate: "2027-01-06", reason: "x" }, { id: "u9", role: "USER" } as any);
    expect(r).toMatchObject({ ok: false, status: 403 });
  });
});

describe("moveBooking", () => {
  it("target with a class at that time → 409", async () => {
    prisma.room.findUnique.mockResolvedValue(room("C1", { roomType: "CLASSROOM" }));
    prisma.semester.findMany.mockResolvedValue([
      { id: "s", startDate: new Date("2026-11-01T00:00:00Z"), endDate: new Date("2027-03-01T00:00:00Z"), examPeriods: [] },
    ]);
    prisma.classSession.findMany.mockResolvedValue([
      { weekday: 2, startTime: "08:30", endTime: "10:55", courseCode: "AC914", section: 1, semesterId: "s", roomId: "C1" },
    ]);
    const r = await moveBooking("b1", "C1", admin);
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });
  it("same approvers keeps APPROVED and tells the booker", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B"));
    const r = await moveBooking("b1", "B", admin);
    expect(r).toMatchObject({ ok: true });
    expect(prisma.booking.update.mock.calls[0][0].data).toMatchObject({ roomId: "B", status: "APPROVED" });
    expect(email.sendBookingMoved).toHaveBeenCalled();
  });
  it("different approvers → PENDING and asks the new room admin", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B", { roomAdminId: "other", roomAdmin: { email: "other@x" } }));
    await moveBooking("b1", "B", admin);
    expect(prisma.booking.update.mock.calls[0][0].data).toMatchObject({ roomId: "B", status: "PENDING", approvedById: null });
    expect(email.sendApprovalRequest).toHaveBeenCalled();
  });
  it("auto-approve target keeps APPROVED even with other approvers", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B", { roomAdminId: "other", autoApprove: true }));
    await moveBooking("b1", "B", admin);
    expect(prisma.booking.update.mock.calls[0][0].data.status).toBe("APPROVED");
  });
  it("target busy with another booking → 409", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B"));
    prisma.booking.findFirst.mockResolvedValue({ id: "other" });
    expect(await moveBooking("b1", "B", admin)).toMatchObject({ ok: false, status: 409 });
  });
  it("too small target → 400", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B", { capacity: 5 }));
    expect(await moveBooking("b1", "B", admin)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("review fixes", () => {
  it("move rejects a target limited to another department", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B", { allowedDepartments: [{ id: "d2" }] }));
    expect(await moveBooking("b1", "B", admin)).toMatchObject({ ok: false, status: 403 });
  });
  it("PENDING booking moved to other approvers asks them", async () => {
    prisma.booking.findUnique.mockResolvedValue({ ...booking, status: "PENDING" });
    prisma.room.findUnique.mockResolvedValue(room("B", { roomAdminId: "other", roomAdmin: { email: "other@x" } }));
    await moveBooking("b1", "B", admin);
    expect(email.sendApprovalRequest).toHaveBeenCalled();
  });
  it("auto-approve target with other admin still notifies that admin", async () => {
    prisma.room.findUnique.mockResolvedValue(room("B", { roomAdminId: "other", autoApprove: true, roomAdmin: { email: "other@x" } }));
    await moveBooking("b1", "B", admin);
    expect(email.sendBookingMoved).toHaveBeenCalledWith(["other@x"], expect.anything(), expect.anything(), expect.anything(), expect.anything(), false);
  });
  it("repair-cancel needs an overlapping closure", async () => {
    expect(await cancelForRepair("b1", admin)).toMatchObject({ ok: false, status: 409 });
    prisma.roomClosure.findFirst.mockResolvedValue({ reason: "แอร์เสีย" });
    expect(await cancelForRepair("b1", admin)).toMatchObject({ ok: true });
    expect(email.sendBookingCancelledForRepair.mock.calls[0][4]).toBe("แอร์เสีย");
  });
});
