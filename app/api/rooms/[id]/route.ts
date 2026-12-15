import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { classroomWindow } from "@/lib/academic-calendar";
import { loadSemesters } from "@/lib/academic-data";
import { checkApprovers } from "@/lib/room-approvers";
import { DUPLICATE_ROOM_CODE_ERROR, isDuplicateRoomCode, roomCodeMismatch, roomSchema } from "@/lib/room-schema";
import { firstError } from "@/lib/validation";

// GET a specific room
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const room = await prisma.room.findUnique({
      where: { id: id },
      include: {
        roomAdmin: {
          select: { id: true, name: true, email: true },
        },
        allowedDepartments: { select: { id: true, name: true } },
      },
    });

    if (!room) {
      return NextResponse.json(
        { error: "ไม่พบห้องนี้" },
        { status: 404 }
      );
    }

    // Classrooms: the dates still open for booking, so the form can block or limit the date picker.
    if (room.roomType === "CLASSROOM") {
      const now = new Date();
      const semesters = await loadSemesters(now, new Date(now.getTime() + 400 * 86_400_000));
      // Room admins, the room's approvers and system admins may book exam days (special cases).
      const user = (await getServerSession(authOptions))?.user as any;
      const approvers = await prisma.room.findUnique({ where: { id }, select: { approvers: { select: { id: true } } } });
      const examExempt =
        !!user && (user.role === "SYSTEM_ADMIN" || user.id === room.roomAdminId || !!approvers?.approvers.some((a) => a.id === user.id));
      return NextResponse.json({ ...room, classroomWindow: classroomWindow(semesters, now), examExempt });
    }
    return NextResponse.json(room);
  } catch (error) {
    console.error("Error fetching room:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" },
      { status: 500 }
    );
  }
}

// PUT update room
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "ไม่ได้รับอนุญาต" },
        { status: 401 }
      );
    }

    const room = await prisma.room.findUnique({
      where: { id: id },
    });

    if (!room) {
      return NextResponse.json(
        { error: "ไม่พบห้องนี้" },
        { status: 404 }
      );
    }

    const userRole = (session.user as any).role;
    const userId = (session.user as any).id;

    // Check permission: only room admin or system admin can update
    if (
      userRole === "ROOM_ADMIN" &&
      room.roomAdminId !== userId
    ) {
      return NextResponse.json(
        { error: "คุณสามารถแก้ไขได้เฉพาะห้องของคุณเท่านั้น" },
        { status: 403 }
      );
    }

    if (userRole === "USER") {
      return NextResponse.json(
        { error: "คุณไม่มีสิทธิ์แก้ไขห้องนี้" },
        { status: 403 }
      );
    }

    const parsed = roomSchema
      .partial()
      .safeParse(await request.json().catch(() => ({})));

    if (!parsed.success) {
      return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 });
    }

    const { approverIds, calendarEmail, requiresPresidentApproval, autoApprove, roomType, roomNumber, code, name, description, capacity, pricePerHour, image, amenities, photos, status, bookable, registrarRoomCode, roomAdminId } = parsed.data;

    // The app writes events into this mailbox, so only system admins may point it elsewhere.
    if (
      requiresPresidentApproval !== undefined &&
      requiresPresidentApproval !== room.requiresPresidentApproval &&
      userRole !== "SYSTEM_ADMIN"
    ) {
      return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้นที่ตั้งค่าห้องที่ต้องให้อธิการฯ อนุมัติได้" }, { status: 403 });
    }

    if (calendarEmail !== undefined && calendarEmail !== room.calendarEmail && userRole !== "SYSTEM_ADMIN") {
      return NextResponse.json(
        { error: "เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนอีเมลปฏิทินห้องได้" },
        { status: 403 }
      );
    }

    const codeError = roomCodeMismatch(code, roomType ?? room.roomType);
    if (codeError) {
      return NextResponse.json({ error: codeError }, { status: 400 });
    }

    // Only system admins can hand a room to another admin.
    if (roomAdminId !== undefined && roomAdminId !== room.roomAdminId) {
      if (userRole !== "SYSTEM_ADMIN") {
        return NextResponse.json(
          { error: "เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนผู้ดูแลห้องได้" },
          { status: 403 }
        );
      }
      const newAdmin = await prisma.user.findUnique({ where: { id: roomAdminId } });
      if (!newAdmin || newAdmin.role === "USER") {
        return NextResponse.json({ error: "ไม่พบผู้ดูแลห้อง" }, { status: 404 });
      }
    }

    if (approverIds !== undefined) {
      const current = (await prisma.room.findUnique({ where: { id }, select: { approvers: { select: { id: true } } } }))?.approvers ?? [];
      const same = current.length === approverIds.length && current.every((a) => approverIds.includes(a.id));
      if (!same && userRole !== "SYSTEM_ADMIN") {
        return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนผู้อนุมัติได้" }, { status: 403 });
      }
      const approverError = await checkApprovers(approverIds);
      if (approverError) return approverError;
    }

    const updatedRoom = await prisma.room.update({
      where: { id: id },
      data: {
        ...(calendarEmail !== undefined && { calendarEmail }),
        ...(requiresPresidentApproval !== undefined && { requiresPresidentApproval }),
        ...(autoApprove !== undefined && { autoApprove }),
        ...(roomType && { roomType }),
        ...(roomNumber !== undefined && { roomNumber }),
        ...(code !== undefined && { code }),
        ...(name && { name }),
        ...(description !== undefined && { description }),
        ...(capacity && { capacity }),
        ...(pricePerHour !== undefined && { pricePerHour }),
        ...(image !== undefined && { image: image || null }),
        ...(amenities && { amenities }),
        ...(photos && { photos }),
        ...(status !== undefined && { status }),
        ...(bookable !== undefined && { bookable }),
        ...(registrarRoomCode !== undefined && { registrarRoomCode }),
        ...(roomAdminId && { roomAdminId }),
        ...(approverIds !== undefined && { approvers: { set: approverIds.map((id) => ({ id })) } }),
      },
      include: {
        roomAdmin: {
          select: { id: true, name: true, email: true },
        },
        approvers: { select: { id: true, name: true, email: true } },
      },
    });

    return NextResponse.json(updatedRoom);
  } catch (error) {
    if (isDuplicateRoomCode(error)) {
      return NextResponse.json({ error: DUPLICATE_ROOM_CODE_ERROR }, { status: 409 });
    }
    if ((error as any)?.code === "P2002") {
      return NextResponse.json({ error: "รหัสห้องทะเบียนนี้ถูกใช้กับห้องอื่นแล้ว" }, { status: 409 });
    }
    console.error("Error updating room:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" },
      { status: 500 }
    );
  }
}

// DELETE a room
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "ไม่ได้รับอนุญาต" },
        { status: 401 }
      );
    }

    const userRole = (session.user as any).role;

    // Only system admin can delete rooms
    if (userRole !== "SYSTEM_ADMIN") {
      return NextResponse.json(
        { error: "เฉพาะผู้ดูแลระบบเท่านั้นที่ลบห้องได้" },
        { status: 403 }
      );
    }

    const room = await prisma.room.findUnique({
      where: { id: id },
    });

    if (!room) {
      return NextResponse.json(
        { error: "ไม่พบห้องนี้" },
        { status: 404 }
      );
    }

    // If the room still has active bookings, deleting it would orphan
    // those bookings. Disable the room instead (soft delete).
    const activeBookingCount = await prisma.booking.count({
      where: {
        roomId: id,
        status: { in: ["PENDING", "APPROVED"] },
      },
    });

    if (activeBookingCount > 0) {
      await prisma.room.update({
        where: { id: id },
        data: { status: false },
      });

      return NextResponse.json({
        message: "ห้องนี้มีการจองค้างอยู่ จึงถูกปิดใช้งานแทนการลบ",
        softDeleted: true,
      });
    }

    await prisma.room.delete({
      where: { id: id },
    });

    return NextResponse.json({ message: "ลบห้องเรียบร้อยแล้ว" });
  } catch (error) {
    console.error("Error deleting room:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ กรุณาลองใหม่" },
      { status: 500 }
    );
  }
}
