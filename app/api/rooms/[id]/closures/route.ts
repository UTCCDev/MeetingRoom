import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loadActor } from "@/lib/actor";
import { affectedBookings, canManageRoom, createClosure } from "@/lib/room-closure";

type Ctx = { params: Promise<{ id: string }> };

// GET the room's current and upcoming repair closures, each with the bookings still inside it.
export async function GET(_request: NextRequest, { params }: Ctx) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await params;
  const room = await prisma.room.findUnique({
    where: { id },
    select: { id: true, name: true, code: true, roomType: true, roomAdminId: true, approvers: { select: { id: true } } },
  });
  if (!room) return NextResponse.json({ error: "ไม่พบห้องนี้" }, { status: 404 });
  if (!canManageRoom(actor, room)) return NextResponse.json({ error: "ไม่มีสิทธิ์จัดการห้องนี้" }, { status: 403 });
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const closures = await prisma.roomClosure.findMany({
    where: { roomId: id, endDate: { gte: new Date(today.getTime() - 86_400_000) } },
    include: { createdBy: { select: { name: true } } },
    orderBy: { startDate: "asc" },
  });
  const withAffected = await Promise.all(closures.map(async (c) => ({ ...c, affected: await affectedBookings(id, c) })));
  return NextResponse.json({ room, closures: withAffected });
}

// POST { startDate, endDate, reason } → the closure plus bookings that must be moved or cancelled.
export async function POST(request: NextRequest, { params }: Ctx) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const r = await createClosure(id, { startDate: String(body.startDate ?? ""), endDate: String(body.endDate ?? ""), reason: String(body.reason ?? "") }, actor);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ closure: r.closure, affected: r.affected }, { status: 201 });
}
