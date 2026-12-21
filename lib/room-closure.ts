import { prisma } from "@/lib/prisma";
import { sendApprovalRequest, sendBookingCancelledForRepair, sendBookingMoved } from "@/lib/email";
import { createRoomEvent, deleteRoomEvent, isRoomCalendarConfigured } from "@/lib/room-calendar";
import { bangkokDate, checkRoomRules, dayStart, rangeInterval } from "@/lib/academic-calendar";
import { mayBookRoom } from "@/lib/validation";
import { loadClasses, loadClosures, loadRuleContext, loadSemesters } from "@/lib/academic-data";

type Actor = { id: string; role: string };
type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

/** Room admin, the room's approvers, or a system admin. */
export function canManageRoom(actor: Actor, room: { roomAdminId: string; approvers?: { id: string }[] }): boolean {
  return actor.role === "SYSTEM_ADMIN" || room.roomAdminId === actor.id || !!room.approvers?.some((a) => a.id === actor.id);
}

const day = (s: string) => new Date(`${s}T00:00:00Z`); // @db.Date
const ACTIVE = { in: ["PENDING", "APPROVED"] as ("PENDING" | "APPROVED")[] };

/** Bookings (pending/approved) in a room that overlap the closure's whole days. */
export function affectedBookings(roomId: string, c: { startDate: Date; endDate: Date }) {
  const iv = rangeInterval(c);
  return prisma.booking.findMany({
    where: { roomId, status: ACTIVE, startTime: { lt: iv.end }, endTime: { gt: iv.start } },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { startTime: "asc" },
  });
}

export async function createClosure(
  roomId: string,
  input: { startDate: string; endDate: string; reason: string },
  actor: Actor
) {
  const room = await prisma.room.findUnique({ where: { id: roomId }, include: { approvers: { select: { id: true } } } });
  if (!room) return fail(404, "ไม่พบห้องนี้");
  if (!canManageRoom(actor, room)) return fail(403, "ไม่มีสิทธิ์จัดการห้องนี้");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate) || input.endDate < input.startDate)
    return fail(400, "ช่วงวันที่ไม่ถูกต้อง");
  const reason = (input.reason || "").trim();
  if (!reason) return fail(400, "กรุณาระบุเหตุผลที่ปิดซ่อม");
  const dates = { startDate: day(input.startDate), endDate: day(input.endDate) };
  const closure = await prisma.roomClosure.create({
    data: { roomId, ...dates, reason: reason.slice(0, 190), createdById: actor.id },
  });
  return { ok: true as const, closure, affected: await affectedBookings(roomId, dates) };
}

const roomInclude = {
  approvers: { select: { id: true, email: true } },
  allowedDepartments: { select: { id: true } },
  roomAdmin: { select: { email: true } },
} as const;

/** Why this booking can't go to the target room, or null. Same rules as a new booking. */
async function targetProblem(booking: any, target: any, actor: Actor): Promise<Fail | null> {
  if (target.id === booking.roomId) return fail(400, "เป็นห้องเดิม");
  if (target.capacity > 0 && booking.attendees > target.capacity) return fail(400, `ห้องปลายทางจุได้ ${target.capacity} คน`);
  if (booking.user && !mayBookRoom(booking.user, target.allowedDepartments ?? [])) return fail(403, "ห้องปลายทางจองได้เฉพาะหน่วยงานที่กำหนด");
  const rule = checkRoomRules(await loadRuleContext(target, booking.startTime, booking.endTime), { start: booking.startTime, end: booking.endTime }, actor);
  if (rule) return fail(rule.status, rule.error);
  const clash = await prisma.booking.findFirst({
    where: { roomId: target.id, id: { not: booking.id }, status: ACTIVE, startTime: { lt: booking.endTime }, endTime: { gt: booking.startTime } },
  });
  if (clash) return fail(409, "ห้องปลายทางไม่ว่างในช่วงเวลานี้");
  return null;
}

const sameApprovers = (a: any, b: any) => {
  const ids = (r: any) => [r.roomAdminId, ...(r.approvers ?? []).map((x: any) => x.id)].sort().join(",");
  return !a.requiresPresidentApproval && !b.requiresPresidentApproval && ids(a) === ids(b);
};

export async function moveBooking(bookingId: string, targetRoomId: string, actor: Actor) {
  const booking: any = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      room: { include: roomInclude },
      user: { select: { name: true, email: true, role: true, departmentId: true } },
      bookedFor: { select: { name: true, email: true } },
    },
  });
  if (!booking) return fail(404, "ไม่พบการจอง");
  if (!["PENDING", "APPROVED"].includes(booking.status)) return fail(400, "ย้ายได้เฉพาะการจองที่ยังไม่ถูกยกเลิก");
  if (!canManageRoom(actor, booking.room)) return fail(403, "ไม่มีสิทธิ์จัดการการจองนี้");
  const target: any = await prisma.room.findUnique({ where: { id: targetRoomId }, include: roomInclude });
  if (!target) return fail(404, "ไม่พบห้องปลายทาง");
  const problem = await targetProblem(booking, target, actor);
  if (problem) return problem;

  const keep =
    booking.status === "PENDING" ||
    (!target.requiresPresidentApproval && target.autoApprove) ||
    sameApprovers(booking.room, target);
  const status = keep ? booking.status : "PENDING";

  // The old door display event goes; a new one is made only if it stays approved.
  if (booking.graphEventId && booking.room.calendarEmail && isRoomCalendarConfigured()) {
    await deleteRoomEvent(booking.room.calendarEmail, booking.graphEventId).catch((e) => console.error("delete event failed", e));
  }
  const updated = await prisma.booking.update({
    where: { id: bookingId },
    data: { roomId: target.id, status, graphEventId: null, ...(status === "PENDING" && { approvedById: null }) },
  });
  if (status === "APPROVED" && target.calendarEmail && isRoomCalendarConfigured()) {
    try {
      const graphEventId = await createRoomEvent(target.calendarEmail, { ...booking, room: target, user: booking.bookedFor ?? booking.user });
      await prisma.booking.update({ where: { id: bookingId }, data: { graphEventId } });
    } catch (e) {
      console.error("create event failed after move", e);
    }
  }

  const people = [...new Set([booking.user.email, booking.bookedFor?.email].filter(Boolean))] as string[];
  await sendBookingMoved(people, booking.title, booking.room.name, target.name, booking.startTime, status === "PENDING").catch((e) =>
    console.error("move email failed", e)
  );
  const otherApprovers = !sameApprovers(booking.room, target);
  if (status === "PENDING" && otherApprovers) {
    const approverEmails = [target.roomAdmin?.email, ...target.approvers.map((a: any) => a.email)].filter(Boolean);
    await sendApprovalRequest(approverEmails, booking, target.name, booking.user.name, { code: target.code }).catch((e) =>
      console.error("approval email failed", e)
    );
  }
  // Auto-approve room run by someone else: its admin should still know the slot was taken.
  if (status === "APPROVED" && otherApprovers && target.roomAdmin?.email) {
    await sendBookingMoved([target.roomAdmin.email], booking.title, booking.room.name, target.name, booking.startTime, false).catch((e) =>
      console.error("target admin email failed", e)
    );
  }
  return { ok: true as const, booking: updated };
}

/** Rooms the booking could move to: usable, big enough, free, passing all room rules. Same type first. */
export async function moveCandidates(bookingId: string, actor: Actor) {
  const booking: any = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { room: { include: roomInclude }, user: { select: { role: true, departmentId: true } } },
  });
  if (!booking) return fail(404, "ไม่พบการจอง");
  if (!["PENDING", "APPROVED"].includes(booking.status)) return fail(400, "ย้ายได้เฉพาะการจองที่ยังไม่ถูกยกเลิก");
  if (!canManageRoom(actor, booking.room)) return fail(403, "ไม่มีสิทธิ์จัดการการจองนี้");
  const rooms: any[] = await prisma.room.findMany({
    where: {
      status: true,
      bookable: true,
      id: { not: booking.roomId },
      OR: [{ capacity: 0 }, { capacity: { gte: booking.attendees } }],
      bookings: { none: { status: ACTIVE, startTime: { lt: booking.endTime }, endTime: { gt: booking.startTime } } },
    },
    include: roomInclude,
    orderBy: [{ capacity: "asc" }, { code: "asc" }],
  });
  // Load rule data for all candidates at once instead of per room.
  const iv = { start: booking.startTime, end: booking.endTime };
  const from = dayStart(new Date(iv.start.getTime() + 7 * 3600_000));
  const ids = rooms.map((r) => r.id);
  const now = new Date();
  const semesters = await loadSemesters(now < from ? now : from, iv.end);
  const [classes, closures] = await Promise.all([
    loadClasses(rooms.filter((r) => r.roomType === "CLASSROOM").map((r) => r.id), from, iv.end, semesters),
    loadClosures(ids, from, iv.end),
  ]);
  const ok = rooms.filter(
    (r) =>
      mayBookRoom(booking.user, r.allowedDepartments ?? []) &&
      !checkRoomRules(
        {
          room: { roomType: r.roomType, status: r.status, bookable: r.bookable, roomAdminId: r.roomAdminId, approverIds: r.approvers.map((a: any) => a.id) },
          semesters,
          closures: closures.filter((c: any) => c.roomId === r.id),
          classes: classes.filter((c) => c.roomId === r.id),
        },
        iv,
        actor
      )
  );
  ok.sort((a, b) => Number(b.roomType === booking.room.roomType) - Number(a.roomType === booking.room.roomType));
  return {
    ok: true as const,
    candidates: ok.map((r) => ({ id: r.id, name: r.name, code: r.code, capacity: r.capacity, roomType: r.roomType, sameApprovers: sameApprovers(booking.room, r) || r.autoApprove })),
  };
}

/** Cancel a booking because its room is closed for repair, freeing the door display and emailing the booker. */
export async function cancelForRepair(bookingId: string, actor: Actor) {
  const booking: any = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { room: { include: roomInclude }, user: { select: { email: true } }, bookedFor: { select: { email: true } } },
  });
  if (!booking) return fail(404, "ไม่พบการจอง");
  if (!canManageRoom(actor, booking.room)) return fail(403, "ไม่มีสิทธิ์จัดการการจองนี้");
  if (!["PENDING", "APPROVED"].includes(booking.status)) return fail(409, "การจองนี้ถูกยกเลิกหรือปฏิเสธไปแล้ว");
  // Only bookings inside a repair closure of their room; the reason comes from that closure.
  const closure = await prisma.roomClosure.findFirst({
    where: { roomId: booking.roomId, startDate: { lte: bangkokDate(new Date(booking.endTime.getTime() - 1)) }, endDate: { gte: bangkokDate(booking.startTime) } },
  });
  if (!closure) return fail(409, "การจองนี้ไม่อยู่ในช่วงปิดซ่อม");
  const reason = closure.reason;
  await prisma.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED", graphEventId: null } });
  if (booking.graphEventId && booking.room.calendarEmail && isRoomCalendarConfigured()) {
    await deleteRoomEvent(booking.room.calendarEmail, booking.graphEventId).catch((e) => console.error("delete event failed", e));
  }
  const people = [...new Set([booking.user.email, booking.bookedFor?.email].filter(Boolean))] as string[];
  await sendBookingCancelledForRepair(people, booking.title, booking.room.name, booking.startTime, reason).catch((e) =>
    console.error("cancel email failed", e)
  );
  return { ok: true as const };
}
