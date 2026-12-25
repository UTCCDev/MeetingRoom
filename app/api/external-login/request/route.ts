import { NextRequest, NextResponse } from "next/server";
import { emailSchema, firstError } from "@/lib/validation";
import { requestLoginCode } from "@/lib/login-code";

// POST { email }: sends a sign-in code to an EXTERNAL user.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const email = emailSchema.safeParse(body?.email);
  if (!email.success) return NextResponse.json({ error: firstError(email.error) }, { status: 400 });

  // Not awaited: the answer and its timing must not reveal whether the account exists.
  requestLoginCode(email.data).catch((error) => console.error("Login code request failed:", error));

  return NextResponse.json({ message: "หากอีเมลนี้มีสิทธิ์ใช้งาน ระบบได้ส่งรหัสไปแล้ว" });
}
