import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  booking: { findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
  room: { findUnique: vi.fn(), findMany: vi.fn(async () => []), update: vi.fn() },
  loginCode: { deleteMany: vi.fn() },
}));
const session = vi.hoisted(() => ({ value: null as any }));
const token = vi.hoisted(() => ({ value: null as any }));
const email = vi.hoisted(() => ({ sendExternalInvite: vi.fn(async () => true), sendBookingNotification: vi.fn(), sendApprovalRequest: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => session.value) }));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn(async () => token.value) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/email", () => email);

import { NextRequest } from "next/server";
import { DELETE, GET, PUT } from "@/app/api/bookings/[id]/route";
import { POST as BOOK } from "@/app/api/bookings/route";
import { GET as SEARCH } from "@/app/api/users/search/route";
import { GET as ADMIN_BOOKINGS } from "@/app/api/admin/bookings/route";
import { GET as REPORTS } from "@/app/api/admin/reports/route";
import { PUT as ROOM_PUT } from "@/app/api/rooms/[id]/route";
import { POST as CREATE_USER, PUT as UPDATE_USER } from "@/app/api/admin/users/route";
import { POST as INVITE } from "@/app/api/admin/users/invite/route";
import { GET as SCHEDULE } from "@/app/api/schedule/route";
import { GET as SIGNED_IN_SCHEDULE } from "@/app/api/bookings-schedule/route";
import { GET as ROOM_BOOKINGS } from "@/app/api/rooms/[id]/bookings/route";
import middleware from "@/middleware";
import { isAccountUsable } from "@/lib/validation";

const future = new Date(Date.now() + 30 * 86400_000);
const partner = { id: "ext", role: "EXTERNAL", active: true, expiresAt: future, email: "p@company.com", name: "P", isPresidentApprover: false, autoApproveBooking: false, departmentId: null };
const admin = { ...partner, id: "sys", role: "SYSTEM_ADMIN", expiresAt: null, email: "a@utcc.ac.th" };
const as = (u: any) => {
  session.value = u && { user: { id: u.id, role: u.role } };
  prisma.user.findUnique.mockImplementation(async ({ where }: any) => (where.id === u?.id ? u : null));
};
const req = (url: string, body?: unknown, method = body ? "POST" : "GET") =>
  new NextRequest(`http://x${url}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const ctx = { params: Promise.resolve({ id: "b1" }) };
const full = (over = {}) => ({
  id: "b1", userId: "u1", bookedForId: null, title: "ประชุม", description: "รายละเอียด", status: "APPROVED", attendees: 5,
  startTime: future, endTime: future, createdAt: future, rejectionReason: "SECRET-reason", decisionNote: "SECRET-note", graphEventId: "SECRET-graph",
  room: { id: "r1", code: "M030401", name: "A", description: "", capacity: 10, roomAdminId: "SECRET-admin", calendarEmail: "SECRET-mail", approvers: [{ id: "SECRET-a" }] },
  user: { id: "u1", name: "สมชาย", email: "SECRET-u" }, bookedFor: { id: "u2", name: "สมหญิง", email: "SECRET-b" },
  approvedBy: { id: "u3", name: "SECRET-approver", email: "SECRET-c" }, department: { id: "d", name: "บัญชี" }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  token.value = null;
  as(partner);
  prisma.booking.findUnique.mockResolvedValue(full());
});

describe("isAccountUsable", () => {
  it("needs a future expiry only for EXTERNAL", () => {
    expect(isAccountUsable(partner)).toBe(true);
    expect(isAccountUsable({ ...partner, expiresAt: new Date(0) })).toBe(false);
    expect(isAccountUsable({ ...partner, expiresAt: null })).toBe(false);
    expect(isAccountUsable({ ...partner, active: false })).toBe(false);
    expect(isAccountUsable(admin)).toBe(true);
  });
});

describe("EXTERNAL reads", () => {
  it("booking details without emails, approver or remarks", async () => {
    const text = await (await GET(req("/"), ctx)).text();
    expect(JSON.parse(text)).toMatchObject({ title: "ประชุม", description: "รายละเอียด", user: { name: "สมชาย" }, department: { name: "บัญชี" } });
    expect(text).not.toContain("SECRET");
  });
  it.each(["REJECTED", "CANCELLED"])("404 for a %s booking", async (status) => {
    prisma.booking.findUnique.mockResolvedValue(full({ status }));
    expect((await GET(req("/"), ctx)).status).toBe(404);
  });
  it("401 once the account has expired", async () => {
    as({ ...partner, expiresAt: new Date(0) });
    expect((await GET(req("/"), ctx)).status).toBe(401);
    expect((await SIGNED_IN_SCHEDULE(req("/?date=2026-12-25"))).status).toBe(401);
  });
  it("the schedule, which stays open without login at /api/schedule only", async () => {
    expect((await SIGNED_IN_SCHEDULE(req("/?date=2026-12-25"))).status).toBe(200);
    as(null);
    expect((await SIGNED_IN_SCHEDULE(req("/?date=2026-12-25"))).status).toBe(401);
    expect((await SCHEDULE(req("/?date=2026-12-25"))).status).toBe(200);
    expect((await SCHEDULE(req("/?date=nope"))).status).toBe(400);
  });
  it("email addresses typed into a booking are hidden from EXTERNAL only", async () => {
    const typed = { title: "คุย some.one@utcc.ac.th", description: "[OPF#15@2026-01-02 08:00:00] ติดต่อ a-b@mail.example.com, โทร 1234" };
    const load = async () => {
      prisma.booking.findUnique.mockResolvedValue(full(typed));
      prisma.booking.findMany.mockResolvedValue([full(typed)]);
      prisma.room.findMany.mockResolvedValue([{ id: "r1", code: "M030401", name: "A", bookings: [full(typed)] }] as any);
      const [detail, day, room, open] = await Promise.all([
        GET(req("/"), ctx), SIGNED_IN_SCHEDULE(req("/?date=2026-12-25")), ROOM_BOOKINGS(req("/"), ctx), SCHEDULE(req("/?date=2026-12-25")),
      ]);
      return { detail: await detail.json(), day: (await day.json()).rooms[0].bookings[0], room: (await room.json())[0], open: (await open.json()).rooms[0].bookings[0] };
    };
    const hidden = { title: "คุย [ซ่อนอีเมล]", description: "[OPF#15@2026-01-02 08:00:00] ติดต่อ [ซ่อนอีเมล], โทร 1234" };
    const partnerSees = await load();
    expect(partnerSees.detail).toMatchObject(hidden);
    expect(partnerSees.day).toMatchObject(hidden);
    expect(partnerSees.room.title).toBe(hidden.title);
    expect(partnerSees.open).toMatchObject(typed);
    as(admin);
    const staffSees = await load();
    expect([staffSees.detail, staffSees.day, staffSees.room]).toMatchObject([typed, typed, { title: typed.title }]);
  });
  it("no staff search, booking history or reports", async () => {
    expect((await SEARCH(req("/?q=a"))).status).toBe(403);
    expect((await ADMIN_BOOKINGS(req("/"))).status).toBe(403);
    expect((await REPORTS(req("/"))).status).toBe(403);
  });
});

describe("EXTERNAL writes are refused by the routes themselves", () => {
  it("book, approve, cancel (even a booking that names them), edit a room", async () => {
    expect((await BOOK(req("/", { roomId: "r1" }))).status).toBe(403);
    expect((await PUT(req("/", { status: "APPROVED" }), ctx)).status).toBe(403);
    prisma.booking.findUnique.mockResolvedValue(full({ userId: "ext" }));
    expect((await DELETE(req("/"), ctx)).status).toBe(403);
    prisma.room.findUnique.mockResolvedValue({ id: "b1", roomAdminId: "z" });
    expect((await ROOM_PUT(req("/", { name: "x" }), ctx)).status).toBe(403);
    expect(prisma.booking.updateMany).not.toHaveBeenCalled();
    expect(prisma.room.update).not.toHaveBeenCalled();
  });
});

describe("middleware", () => {
  const run = async (path: string, method: string) => (await middleware(req(path, undefined, method), {} as any))!.status;
  it.each(["/api/bookings", "/api/bookings/b1/cancel", "/api/bookings/b1/decide", "/api/uploads", "/api/some-future-api"])("403 for EXTERNAL: POST %s", async (path) => {
    token.value = { id: "ext", role: "EXTERNAL" };
    expect(await run(path, "POST")).toBe(403);
    expect(await run(path, "DELETE")).toBe(403);
    expect(await run(path, "GET")).toBe(200);
  });
  it("lets EXTERNAL sign out and request a code, and staff write", async () => {
    token.value = { id: "ext", role: "EXTERNAL" };
    expect(await run("/api/auth/signout", "POST")).toBe(200);
    expect(await run("/api/external-login/request", "POST")).toBe(200);
    token.value = { id: "u", role: "USER" };
    expect(await run("/api/bookings", "POST")).toBe(200);
  });
});

describe("admin manages EXTERNAL accounts", () => {
  const input = { name: "คู่งาน", email: "new@company.com", role: "EXTERNAL", expiresAt: "2999-01-31" };
  const target = (u: any) => prisma.user.findUnique.mockImplementation(async ({ where }: any) => (where.id === "sys" ? admin : where.id === u.id ? u : null));
  beforeEach(() => {
    as(admin);
    prisma.user.create.mockImplementation(async ({ data }: any) => ({ id: "n", ...data }));
    prisma.user.update.mockImplementation(async ({ data }: any) => data);
  });

  it("creates without a password and sends the invitation", async () => {
    const res = await CREATE_USER(req("/", input));
    expect(res.status).toBe(201);
    expect((await res.json()).inviteSent).toBe(true);
    expect(prisma.user.create.mock.calls[0][0].data.expiresAt.toISOString()).toBe("2999-01-31T16:59:59.000Z");
  });
  it("still creates the account when mail fails, and says so", async () => {
    email.sendExternalInvite.mockResolvedValueOnce(false);
    const res = await CREATE_USER(req("/", input));
    expect(res.status).toBe(201);
    expect((await res.json()).inviteSent).toBe(false);
  });
  it.each([
    ["no expiry", { expiresAt: undefined }],
    ["expiry in the past", { expiresAt: "2020-01-01" }],
    ["impossible date", { expiresAt: "2999-13-45" }],
    ["university email", { email: "someone@utcc.ac.th" }],
  ])("400: %s", async (_n, over) => {
    expect((await CREATE_USER(req("/", { ...input, ...over }))).status).toBe(400);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
  it("staff accounts still need a password", async () => {
    expect((await CREATE_USER(req("/", { name: "a", email: "b@utcc.ac.th", role: "USER" }))).status).toBe(400);
  });
  it.each([
    ["EXTERNAL → USER", partner, { newRole: "USER" }],
    ["auto-approve on EXTERNAL", partner, { autoApproveBooking: true }],
    ["password on EXTERNAL", partner, { password: "longenough" }],
    ["USER → EXTERNAL", { ...partner, role: "USER" }, { newRole: "EXTERNAL" }],
  ])("400: %s", async (_n, u, change) => {
    target(u);
    expect((await UPDATE_USER(req("/", { userId: u.id, ...change }))).status).toBe(400);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it("changing the email cancels codes sent to the old one", async () => {
    target(partner);
    expect((await UPDATE_USER(req("/", { userId: "ext", email: "other@company.com" }))).status).toBe(200);
    expect(prisma.loginCode.deleteMany).toHaveBeenCalledWith({ where: { userId: "ext" } });
  });
  it("only a system admin can resend an invitation", async () => {
    target(partner);
    expect((await INVITE(req("/", { userId: "ext" }))).status).toBe(200);
    as({ ...admin, id: "ra", role: "ROOM_ADMIN" });
    expect((await INVITE(req("/", { userId: "ext" }))).status).toBe(403);
  });
});
