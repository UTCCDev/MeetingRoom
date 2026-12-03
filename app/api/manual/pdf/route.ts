import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { readFile } from "fs/promises";
import path from "path";
import { authOptions } from "@/lib/auth";

// Pre-built PDFs (scripts/manual-screenshots/pdf.js), one per role, kept outside public/
// so a USER can't fetch the admin manual. Signed-out visitors get the USER manual.
const ROLE_FILES: Record<string, { file: string; label: string }> = {
  USER: { file: "manual-USER.pdf", label: "ผู้ใช้ทั่วไป" },
  ROOM_ADMIN: { file: "manual-ROOM_ADMIN.pdf", label: "ผู้ดูแลห้อง" },
  SYSTEM_ADMIN: { file: "manual-SYSTEM_ADMIN.pdf", label: "ผู้ดูแลระบบ" },
};

export async function GET() {
  const session = await getServerSession(authOptions);
  const role = (session?.user as any)?.role as string | undefined;
  const entry = ROLE_FILES[role ?? "USER"] ?? ROLE_FILES.USER;
  try {
    const bytes = await readFile(path.join(process.cwd(), "manual-pdf", entry.file));
    const name = `คู่มือการใช้งาน ระบบจองห้องประชุม (${entry.label}).pdf`;
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="manual.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "ยังไม่มีไฟล์คู่มือ PDF" }, { status: 404 });
  }
}
