import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadActor } from "@/lib/actor";
import { moveBooking, moveCandidates } from "@/lib/room-closure";

type Ctx = { params: Promise<{ id: string }> };

// GET rooms this booking can be moved to.
export async function GET(_request: NextRequest, { params }: Ctx) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const r = await moveCandidates((await params).id, actor);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ candidates: r.candidates });
}

// POST { roomId } moves the booking; it goes back to PENDING when the new room has other approvers.
export async function POST(request: NextRequest, { params }: Ctx) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const r = await moveBooking((await params).id, String(body.roomId ?? ""), actor);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.booking);
}
