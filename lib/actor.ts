import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Actor, Role } from "@/lib/validation";

/**
 * The signed-in user with approval flags read fresh from the DB, so flag and role
 * changes apply immediately. Null when signed out, deleted or disabled.
 */
export async function loadActor(session: { user?: { id?: string } | null } | null | undefined): Promise<Actor | null> {
  const id = session?.user?.id;
  if (!id) return null;
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.active === false) return null;
  return {
    id: user.id,
    role: user.role as Role,
    isPresidentApprover: user.isPresidentApprover,
    autoApproveBooking: user.autoApproveBooking,
    departmentId: user.departmentId,
  };
}

/** 401/403 response unless the signed-in user is an active SYSTEM_ADMIN; null when allowed. */
export async function requireSystemAdmin(): Promise<NextResponse | null> {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (actor.role !== "SYSTEM_ADMIN") return NextResponse.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  return null;
}
