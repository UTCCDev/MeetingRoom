import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loadActor } from "@/lib/actor";
import { canManageRoom } from "@/lib/room-closure";

// DELETE ends a repair closure early (the room is bookable again for those days).
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; closureId: string }> }) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id, closureId } = await params;
  const room = await prisma.room.findUnique({ where: { id }, select: { roomAdminId: true, approvers: { select: { id: true } } } });
  if (!room) return NextResponse.json({ error: "ไม่พบห้องนี้" }, { status: 404 });
  if (!canManageRoom(actor, room)) return NextResponse.json({ error: "ไม่มีสิทธิ์จัดการห้องนี้" }, { status: 403 });
  await prisma.roomClosure.deleteMany({ where: { id: closureId, roomId: id } });
  return NextResponse.json({ ok: true });
}
