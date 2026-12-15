import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadActor } from "@/lib/actor";
import { cancelForRepair } from "@/lib/room-closure";

// POST cancels a booking whose room is closed for repair and emails the booker.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await loadActor(await getServerSession(authOptions));
  if (!actor) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const r = await cancelForRepair((await params).id, actor);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
