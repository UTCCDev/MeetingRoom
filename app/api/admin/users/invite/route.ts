import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadActor } from "@/lib/actor";
import { prisma } from "@/lib/prisma";
import { sendExternalInvite } from "@/lib/email";
import { isAccountUsable, isExternalRole } from "@/lib/validation";

// POST { userId }: sends the invitation email to an EXTERNAL user again.
export async function POST(request: NextRequest) {
  try {
    const actor = await loadActor((await getServerSession(authOptions)) as any);
    if (!actor) return NextResponse.json({ error: "ไม่ได้รับอนุญาต" }, { status: 401 });
    if (actor.role !== "SYSTEM_ADMIN") {
      return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้นที่ส่งคำเชิญได้" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user || !isExternalRole(user.role)) {
      return NextResponse.json({ error: "ไม่พบผู้ใช้ภายนอกนี้" }, { status: 404 });
    }
    if (!isAccountUsable(user)) {
      return NextResponse.json({ error: "บัญชีนี้ปิดอยู่หรือหมดอายุแล้ว" }, { status: 400 });
    }

    if (!(await sendExternalInvite(user.email, user.name, user.expiresAt!))) {
      return NextResponse.json({ error: "ส่งอีเมลไม่สำเร็จ กรุณาตรวจสอบการตั้งค่าอีเมลของระบบ" }, { status: 502 });
    }
    return NextResponse.json({ message: "ส่งคำเชิญแล้ว" });
  } catch (error) {
    console.error("Error sending invite:", error);
    return NextResponse.json({ error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" }, { status: 500 });
  }
}
